/**
 * The REVOCATION DRAIN (plan U3, R14) — the scheduled worker that re-verifies what a revoked band skipped.
 *
 * ⛔ Revocation itself only flips a band's state (`bandPolicy.ts` → `BandAuthorityStore`); it enqueues
 * NOTHING. The skips table is the backlog: each row stores the READY `VerifyIngredientLineMessage` the
 * producer built at skip time, so this drain sends verbatim and never rebuilds a message — the DRY line
 * ADR-0026 draws around message construction, held here too.
 *
 * ⛔ WHY BATCHES ARE SIZED AGAINST HEADROOM, not a fixed rate: a staple band's epoch can be thousands of
 * binds, and every drained message costs one gate reservation. A bulk enqueue would burn ADR-0024's
 * shared $100 pool in one tick and drain the rest to the DLQ — losing the re-verifications revocation
 * exists to perform. So each tick claims at most {@link DRAIN_HEADROOM_FRACTION} of the REMAINING period
 * headroom (leaving the rest for live traffic), and an exhausted ceiling yields a budget of zero: the
 * drain PAUSES and the backlog simply waits for the next period. Nothing is lost — undrained rows are
 * re-read every tick.
 *
 * ⚠️ THIS IS ALSO THE MAINTENANCE TICK. Its 15-minute schedule hosts sweeps that run after the drain (their order is in
 * the job retention paragraph of `specs/003B-public-rewrite/data-model.md`). A sweep that needs a schedule belongs here
 * rather than in a Lambda of its own, which would be a new NAT consumer (ADR-0004) and a new rule ADR-0060 and ADR-0061
 * would govern. The drain and the sweeps share one 60-second timeout, so each keeps to a budget of its own.
 *
 * ⚠️ Send-then-mark, per skip: a crash between the two redelivers (re-sends) that one message, and the
 * gate's content-keyed verdict store makes the duplicate a cheap no-op upsert — the safe direction. The
 * reverse order would mark a message drained that was never sent, silently losing a re-verification.
 */
import { SendMessageCommand, SQSClient } from '@aws-sdk/client-sqs';
import { BandAuthorityStore } from '@kitchensink/recipe-core/resolution/band-authority-store';
import { planReservation, type ModelRegistryEntry } from '@kitchensink/recipe-core/spend/spend-arithmetic';
import { PENDING_VERIFICATION_MAX_AGE_HOURS } from '@kitchensink/recipe-core/resolution/verification-gate-policy';
import { verifyIngredientLineMessageSchema } from '@kitchensink/recipe-core/resolution/verification-message';

import { requireEnv } from '../common/config.js';
import { getRecipePool } from '../common/db.js';
import { initObservability, withObservability } from '../common/observability.js';
import { logger } from '../common/logger.js';
import { isSpendGated } from '../common/verificationSpend.js';
import { emitMetric, type EmfMetric } from '../common/metrics.js';
import { expireParseJobs, oldestRunningParseJobAgeSeconds, type ExpiryQueryable } from '../parsing/parseJobExpiry.js';
import { runImportPurge, type ImportPurgePool } from '../import/importPurge.js';
import { deleteFinishedPublicVersionJobs } from '../import/jobRetention.js';
import { runPublicVersionSweep } from '../import/publicVersionSweep.js';
import { PARSE_METRIC_NAMESPACE } from '../parsing/crfInvoke.js';
import {
    createSsmSettingsLoader,
    createVerificationSettings,
    type VerificationSettingsResolver,
} from '../verification/settings.js';
import {
    VERIFICATION_INPUT_TOKEN_CEILING,
    VERIFICATION_MAX_OUTPUT_TOKENS,
} from '@kitchensink/recipe-core/resolution/verification-prompt';

/**
 * The gauge name `RecipeParseJobStallAlarm` watches.
 *
 * ⛔ MUST EQUAL the `metricName` of that alarm in `infra/lib/RecipeWorkersStack.ts`. The alarm extracts by
 * exact namespace, dimension and metric name, so a divergence fails nothing at deploy time — it leaves the
 * alarm watching a metric nobody publishes. `serviceInfraWiringInvariants` W3 asserts the pairing from the
 * alarm's side; the namespace is imported from its owner rather than restated.
 */
export const PARSE_JOB_STALL_METRIC_NAME = 'OldestRunningParseJobAgeSeconds';

/** The flat per-tick cap, binding when headroom is plentiful (and in ungated stages, where it is all there is). */
export const DRAIN_MAX_BATCH = 50;

/**
 * How much of the REMAINING period headroom one tick may claim. A fraction, not the whole, so the drain
 * can never starve live verification traffic of the pool they share.
 */
export const DRAIN_HEADROOM_FRACTION = 0.25;

/** Everything the drain talks to, injected. */
export interface BandDrainDeps {
    readonly stage: string;
    /** The region the GATE invokes from — this tick sizes a batch of ITS calls, so it judges ITS residency. */
    readonly deployRegion: string;
    readonly settings: VerificationSettingsResolver;
    readonly store: Pick<BandAuthorityStore, 'undrainedRevokedSkips' | 'markDrained'>;
    /** The period's `reserved_micros`, read from `verification_spend` (0 when the row is absent). */
    readonly reservedForPeriod: (period: string) => Promise<number>;
    /**
     * Aged verdict-less rows from the pending re-drive substrate (0037, plan U4c), oldest first, up to
     * `limit` — rows past the age bound whose verification key has no verdict and that were not re-driven
     * within the bound already.
     */
    readonly agedRedrives: (limit: number) => Promise<readonly { verificationKey: string; message: unknown }[]>;
    /** Stamp one row's `last_driven_at` after its re-send. */
    readonly markRedriven: (verificationKey: string) => Promise<void>;
    /** Send one stored message to the verification queue, verbatim. */
    readonly send: (message: unknown) => Promise<void>;
    readonly now: () => Date;
    /**
     * The model table to price and judge residency against — defaults to the shipped registry.
     * See `GatedLlmDeps.registry` for why this seam exists (fixture-driven residency proof).
     */
    readonly registry?: Readonly<Record<string, ModelRegistryEntry>>;
}

/**
 * Drain one budget-sized batch of a revoked band's skips back into the verification queue.
 *
 * @param deps - The drain's collaborators.
 * @returns How many were sent, and the budget the tick ran under.
 * @sideEffect Reads the spend counter and the band tables, sends SQS messages, marks skips drained.
 */
export async function drainRevokedBands(deps: BandDrainDeps): Promise<{ sent: number; budget: number }> {
    const settings = await deps.settings.resolve();
    const plan = planReservation({
        // Optional model table — production omits it and gets the shipped registry. See `GatedLlmDeps.registry`.
        ...(deps.registry === undefined ? {} : { registry: deps.registry }),
        modelId: settings.modelId,
        ceilingMicros: settings.ceilingMicros,
        // ⛔ THE CEILING, not a per-call bound: this tick has no prompt in hand — it is sizing a BATCH from
        // the period's remaining headroom — so it must assume the widest prompt the builder would accept.
        maxInputTokens: VERIFICATION_INPUT_TOKEN_CEILING,
        maxOutputTokens: VERIFICATION_MAX_OUTPUT_TOKENS,
        nowUtc: deps.now(),
        deployRegion: deps.deployRegion,
    });

    if (plan.kind === 'unpriced') {
        // With no rate there is no worst case, so the batch cannot be sized. The gate would refuse these
        // messages anyway — sending them would only convert a paused backlog into DLQ depth.
        logger.warn('band drain skipped: the verification model is not priced', { modelId: plan.modelId });

        return { sent: 0, budget: 0 };
    }

    if (plan.kind === 'residency-unapproved') {
        // ⛔ PAUSE, for a STRICTLY STRONGER reason than the unpriced branch above. That one pauses because
        // the batch cannot be SIZED. This one pauses because the gate now RETURNS WITHOUT A VERDICT for a
        // residency-refused model, so every message this tick sent would be acknowledged and discarded — the
        // re-verification backlog revocation exists to perform would be silently thrown away, with not even
        // the DLQ depth the unpriced branch's comment settles for. Undrained rows are re-read every tick, so
        // pausing costs nothing and the backlog waits for the model to be fixed.
        //
        // ⚠️ `error`, not `warn`: unlike an unpriced model this cannot resolve itself on the next tick.
        logger.error('band drain skipped: the verification model is not cleared for residency', {
            modelId: plan.modelId,
            deployRegion: plan.deployRegion,
            reachedRegions: plan.reachedRegions,
        });

        return { sent: 0, budget: 0 };
    }

    let budget = DRAIN_MAX_BATCH;

    if (isSpendGated(deps.stage)) {
        const reserved = await deps.reservedForPeriod(plan.period);
        const headroomMicros = settings.ceilingMicros - reserved;
        budget = Math.min(DRAIN_MAX_BATCH, Math.floor((headroomMicros * DRAIN_HEADROOM_FRACTION) / plan.worstMicros));

        if (budget <= 0) {
            logger.info('band drain paused: no spend headroom this period', { period: plan.period });

            return { sent: 0, budget: 0 };
        }
    }

    const skips = await deps.store.undrainedRevokedSkips(budget);
    let sent = 0;

    for (const skip of skips) {
        // ⛔ REFUSED BEFORE SENT, never after: the stored message is replayed from a row written by an earlier
        // release, so a contract that has moved on since would otherwise put a message the consumer must
        // reject onto the queue — where it costs 20 receives and a DLQ slot to discover. A refused skip is
        // MARKED DRAINED rather than left: re-sending it every 15 minutes forever is the retry GR-018 §18-b
        // refuses, and the row remains as the record of what was dropped.
        if (!verifyIngredientLineMessageSchema.safeParse(skip.message).success) {
            logger.error('band drain refused a stored skip: it no longer matches the verification contract', {
                skipId: skip.id,
            });
            await deps.store.markDrained([skip.id]);
            continue;
        }

        // Per-skip try/catch, never per-batch: one throttled send must not strand the rest, and a failed
        // skip stays undrained for the next tick — the row-as-truth design is what makes that safe.
        try {
            await deps.send(skip.message);
            await deps.store.markDrained([skip.id]);
            sent += 1;
        } catch (error) {
            logger.error('band drain could not re-send a skipped verification', {
                skipId: skip.id,
                error: error instanceof Error ? error.message : String(error),
            });
        }
    }

    // KTD-A (plan U4c): the OTHER backlog — withholding lines whose verdicts never landed. Same budget,
    // strictly after the revoked skips (a revocation is a measured judgement that binds were wrong; an aged
    // pending line is merely unchecked), and a tick whose skips consumed the budget re-drives nothing.
    const remaining = budget - skips.length;
    let redriven = 0;

    if (remaining > 0) {
        const redrives = await deps.agedRedrives(remaining);

        for (const redrive of redrives) {
            // Same rule as the skips above: refuse before the queue, mark so it cannot loop.
            if (!verifyIngredientLineMessageSchema.safeParse(redrive.message).success) {
                logger.error('band drain refused a stored re-drive: it no longer matches the contract', {
                    verificationKey: redrive.verificationKey,
                });
                await deps.markRedriven(redrive.verificationKey);
                continue;
            }

            try {
                await deps.send(redrive.message);
                await deps.markRedriven(redrive.verificationKey);
                sent += 1;
                redriven += 1;
            } catch (error) {
                logger.error('band drain could not re-drive a pending verification', {
                    verificationKey: redrive.verificationKey,
                    error: error instanceof Error ? error.message : String(error),
                });
            }
        }
    }

    if (skips.length > 0 || redriven > 0) {
        logger.info('band drain swept', { claimed: skips.length, sent, redriven, budget });
    }

    return { sent, budget };
}

/** The minimal query surface the re-drive reads need — `pg.Pool` satisfies it structurally. */
export interface RedriveQueryable {
    query(text: string, params: unknown[]): Promise<{ rows: unknown[] }>;
}

/**
 * The pending re-drive substrate's read half (0037, plan U4c), exported so the integration tier can
 * exercise the REAL SQL — the interval cast and the verdict join are claims about the database.
 *
 * @param pool - The recipe database pool, or any queryable double.
 * @returns The two reads the drain consumes. @sideEffect The returned methods read/write the substrate.
 */
export function createRedriveReads(pool: RedriveQueryable): {
    agedRedrives: (limit: number) => Promise<readonly { verificationKey: string; message: unknown }[]>;
    markRedriven: (verificationKey: string) => Promise<void>;
} {
    return {
        async agedRedrives(limit: number): Promise<readonly { verificationKey: string; message: unknown }[]> {
            // ⛔ The no-verdict check is a same-key LEFT JOIN against the verdict store's own primary key —
            // no derivation anywhere, so it cannot drift from what the worker writes. The age bound is the
            // SHARED constant the read side renders pending against, and the last-driven window equals it
            // so each stranded line is re-asked at most once per bound.
            const result = await pool.query(
                `SELECT r.verification_key, r.message
                   FROM recipe_ingredient_verification_redrive r
                   LEFT JOIN recipe_ingredient_verifications v ON v.verification_key = r.verification_key
                  WHERE v.verification_key IS NULL
                    AND r.created_at < now() - ($2 || ' hours')::interval
                    AND (r.last_driven_at IS NULL OR r.last_driven_at < now() - ($2 || ' hours')::interval)
                  ORDER BY r.created_at ASC
                  LIMIT $1`,
                [limit, String(PENDING_VERIFICATION_MAX_AGE_HOURS)],
            );

            return (result.rows as { verification_key: string; message: unknown }[]).map((row) => ({
                verificationKey: row.verification_key,
                message: row.message,
            }));
        },
        async markRedriven(verificationKey: string): Promise<void> {
            await pool.query(
                'UPDATE recipe_ingredient_verification_redrive SET last_driven_at = now() WHERE verification_key = $1',
                [verificationKey],
            );
        },
    };
}

/** How long a cached SSM read stays fresh — mirrors `verifyLine.ts`. */
const SETTINGS_TTL_MS = 60_000;

const sqs = new SQSClient({});

/** Cached across warm invocations. */
let cachedDeps: BandDrainDeps | undefined;

/** Wire the real collaborators. @sideEffect Constructs SDK clients and the database pool on first call. */
function productionDeps(stage: string, region: string, queueUrl: string): BandDrainDeps {
    if (cachedDeps !== undefined) {
        return cachedDeps;
    }

    const pool = getRecipePool();
    const store = new BandAuthorityStore(async (text, params) => {
        const result = await pool.query(text, [...params]);

        return result.rows as readonly Record<string, unknown>[];
    });

    cachedDeps = {
        stage,
        // The drain and the gate run in the same region, so this is the gate's residency question too.
        deployRegion: region,
        settings: createVerificationSettings({
            load: createSsmSettingsLoader({ stage, region }),
            ttlMs: SETTINGS_TTL_MS,
            now: () => Date.now(),
        }),
        store,
        async reservedForPeriod(period: string): Promise<number> {
            const result = await pool.query('SELECT reserved_micros FROM verification_spend WHERE period = $1', [
                period,
            ]);
            const row = result.rows[0] as { reserved_micros: string | number } | undefined;

            return row === undefined ? 0 : Number(row.reserved_micros);
        },
        ...createRedriveReads(pool),
        async send(message: unknown): Promise<void> {
            // ⛔ NO `MessageGroupId`, and that is a DECISION rather than an omission (U8, owner ruling
            // 2026-09-16). SQS fair queues label a message's tenant with a group id, and U8 gives the PARSE
            // queue one because a bulk import is a parse job — 200 messages from one cook at once. The
            // VERIFICATION queue this drain feeds is deliberately left unlabelled: its message carries no
            // submitter, and `verificationMessage.ts` records the owner's standing ruling that `ownerId`
            // was removed and must not be re-added, on the ground that a DLQ is a copy of personal data
            // outside every erasure path. Adding a tenant here would mean putting one back.
            //
            // ⚠️ Un-grouped is not un-fair by default: AWS treats every message WITHOUT a group as its own
            // distinct tenant. What is genuinely given up is stated rather than hidden — if a bulk import
            // ever does flood the verification queue, one submitter can still starve others there.
            await sqs.send(new SendMessageCommand({ QueueUrl: queueUrl, MessageBody: JSON.stringify(message) }));
        },
        now: () => new Date(),
    };

    return cachedDeps;
}

/**
 * ⛔ THE STALL GAUGE — publish how long the oldest still-running parse job has been running.
 *
 * `PARSE_JOB_TTL_HOURS` is 24. A job whose lines never land stays `running` for that whole day and is then
 * silently discarded; the cook sees an import that never completes — no error, no failed state, nothing to
 * click. The stall has no EVENT to log, because it IS the absence of one, so the only way to see it is to
 * read the backlog on a tick. It rides this drain's 15-minute schedule for the same reason the TTL sweep
 * does: a Lambda of its own would be a new ADR-0004 NAT consumer and a new migration-barrier entry for one
 * indexed SELECT.
 *
 * ⛔ IT PUBLISHES EVERY TICK, ZERO INCLUDED. A gauge that only spoke up when something was wrong would
 * leave `RecipeParseJobStallAlarm` unable to tell "nothing is stalled" from "the emitter is gone" — and
 * treating a MISSING series as a fault is precisely what that alarm does, so a gappy series would page on
 * every idle window.
 *
 * ⛔ IT SWALLOWS ITS OWN FAILURE. This is observation riding on somebody else's invocation: a database blip
 * while reading a gauge must never fail the drain that just sent real work, and must never cost that work a
 * redelivery. The failure is logged and the tick publishes nothing.
 *
 * ⚠️ THAT SWALLOW IS WHY THE ALARM IS 2-OF-3, and the two decisions have to be read together. Under
 * `BREACHING` an absent window counts AS a breach, so at 1-of-1 — which is what that alarm was — a single
 * swallowed read WAS the page, not a lost datapoint. Two of three 15-minute windows must now be absent or
 * over threshold, which is what makes this swallow cost a datapoint rather than a false alarm, while a
 * SUSTAINED read failure still shows up within 45 minutes. Do not narrow that alarm back to a single
 * datapoint without removing this swallow first.
 *
 * @param deps - The recipe pool, this deploy's stage, and the metric sink.
 * @sideEffect Reads `recipe_parse_jobs` and writes one EMF line.
 */
export async function publishParseStallGauge(deps: {
    readonly pool: ExpiryQueryable;
    readonly stage: string;
    readonly emit: (metric: EmfMetric) => void;
}): Promise<void> {
    try {
        const ageSeconds = await oldestRunningParseJobAgeSeconds(deps.pool);

        deps.emit({
            namespace: PARSE_METRIC_NAMESPACE,
            name: PARSE_JOB_STALL_METRIC_NAME,
            unit: 'Seconds',
            stage: deps.stage,
            value: ageSeconds,
        });
    } catch (error) {
        logger.warn('parse-job stall gauge could not be read this tick', {
            error: error instanceof Error ? error.message : String(error),
        });
    }
}

/**
 * The sweeps the drain's tick also hosts. Their order is in the job retention paragraph of
 * `specs/003B-public-rewrite/data-model.md`.
 *
 * Plan U9: the TTL sweep rides this tick (see `parseJobExpiry.ts` for why it is not its own Lambda). Pure SQL, no spend,
 * so it runs outside the drain's headroom budget. The gauge reads AFTER the sweep, deliberately: the sweep has just retired
 * every job past its TTL, so the gauge reads the backlog still owed an answer, not a pile about to be cleared. The purge
 * (ADR-0072 §9) is NOT swallowed: its data is user content past its retention bound, so a failure fails the tick loudly. It
 * publishes the oldest import's age and its count (`runImportPurge`).
 *
 * Each sweep runs whether or not the one before it failed (review of #191): they share the tick, not its fate, so a TTL
 * sweep that throws must not also keep user content past its retention bound.
 *
 * @param deps - The recipe pool, this deploy's stage, and the metric sink.
 * @sideEffect Updates and deletes parse-job rows, ends expired public version jobs, deletes ended ones and idle bulk
 *   imports, and writes EMF and log lines.
 */
export async function runMaintenanceSweeps(deps: {
    readonly pool: ImportPurgePool;
    readonly stage: string;
    readonly emit: (metric: EmfMetric) => void;
}): Promise<void> {
    await runEveryStep(
        [
            () => expireParseJobs(deps.pool),
            () => publishParseStallGauge(deps),
            () => runPublicVersionSweep(deps),
            () => deleteFinishedPublicVersionJobs(deps.pool),
            () => runImportPurge(deps),
        ],
        'more than one maintenance sweep failed',
    );
}

/**
 * One scheduled tick: the drain, then the sweeps, and the sweeps run WHETHER OR NOT the drain succeeded. They share the
 * tick, not its fate: a drain that throws on every tick (a headroom read, an SQS send) must not also keep user content past
 * its retention bound. A failure in either still fails the tick, so it reaches Sentry; when both fail, both are reported.
 *
 * @param drain - The revocation drain.
 * @param sweeps - The maintenance sweeps.
 * @sideEffect Whatever `drain` and `sweeps` do.
 */
export async function runDrainTick(drain: () => Promise<unknown>, sweeps: () => Promise<void>): Promise<void> {
    await runEveryStep([drain, sweeps], 'the band drain and its maintenance sweeps both failed');
}

/**
 * The message every failure of a several-failure tick is logged under. ⛔ Fixed text: Sentry groups an error log by its
 * message, so the cause goes in the attributes, never in here (ADR-0062).
 */
const TICK_STEP_FAILED = 'a band drain tick step failed';

/**
 * Run the steps in order, each to its end, whether or not an earlier one failed, then fail with what failed: the one error
 * itself, or an `AggregateError` of all of them. When there are several, each is first logged as an error of its own, so
 * Sentry sees every cause with its own stack and not only the aggregate.
 *
 * @param steps - The steps, in order.
 * @param aggregateMessage - The `AggregateError`'s message. ⛔ Fixed text, for the same reason as {@link TICK_STEP_FAILED}.
 * @sideEffect Whatever the steps do, and an error log line per failure when more than one fails.
 */
async function runEveryStep(steps: readonly (() => Promise<unknown>)[], aggregateMessage: string): Promise<void> {
    const failures: unknown[] = [];

    for (const step of steps) {
        failures.push(...(await failuresOf(step)));
    }

    if (failures.length > 1) {
        for (const [index, failure] of failures.entries()) {
            logger.error(TICK_STEP_FAILED, {
                failure: index + 1,
                of: failures.length,
                error: failure instanceof Error ? (failure.stack ?? failure.message) : String(failure),
            });
        }

        throw new AggregateError(failures, aggregateMessage);
    }

    if (failures.length === 1) {
        throw failures[0];
    }
}

/**
 * Run one step and hand back its failure as a value, so {@link runEveryStep} can run the next step and still fail with it.
 *
 * @param step - The step.
 * @returns `[]` when it succeeded, or `[error]`.
 * @sideEffect Whatever `step` does.
 */
async function failuresOf(step: () => Promise<unknown>): Promise<unknown[]> {
    try {
        await step();

        return [];
    } catch (error) {
        return [error];
    }
}

/**
 * Scheduled entry point.
 *
 * @sideEffect Everything {@link drainRevokedBands} does.
 */
const rawHandler = async (): Promise<void> => {
    const stage = requireEnv('STAGE');
    const region = requireEnv('AWS_REGION');
    const queueUrl = requireEnv('INGREDIENT_VERIFICATION_QUEUE_URL');

    await runDrainTick(
        () => drainRevokedBands(productionDeps(stage, region, queueUrl)),
        () => runMaintenanceSweeps({ pool: getRecipePool(), stage, emit: emitMetric }),
    );
};

/**
 * ⛔ WRAPPED, so a thrown error becomes a Sentry ISSUE rather than only a log line (plan U16).
 *
 * The log drain (U15) already carries this function's stdout to Sentry, and a forwarded log line is a log
 * line: it does not group, it carries no stack trace Sentry can symbolicate, and nothing alerts on it.
 * Errors and logs are different products, and only one of them pages anybody.
 *
 * ⚠️ Inert without a DSN — `withObservability` hands back the handler it was given — so local runs, the
 * unit suite and any stage whose parameter is unwritten behave exactly as before.
 */
initObservability();

export const handler = withObservability(rawHandler);
