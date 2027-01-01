/**
 * The gated spine's SPEND SHAPE (ADR-0024 layer 1) — what it reserves with, and what it says when the bill
 * beats the reservation.
 *
 * ⛔ This spine had no unit suite of its own: `gatedMeasurementCallSite.test.ts` pins one dimension and the
 * wiring tests reach it through the handler. What went unasserted was the one number layer 1 exists for —
 * the input-token bound the plan is priced from — which was `[...system].length + [...user].length + 400`:
 * code points (not a token bound for a byte-fallback tokenizer), a bare `400` with no provenance, and NO
 * count of the few-shot turns the foodness validator sends beside them. These tests derive the expected
 * bound from what the transport was actually handed, so the assertion cannot drift from the request.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

// ⛔ THE REAL SDK IS FAKED SO THE ISSUE PATH IS OBSERVABLE. `captureHandled` is inert until
// `initObservability` has run, so without this the assertion below would pass against a no-op — the exact
// shape of test theatre that let `captureHandled` ship with ZERO callers in the first place.
const { mockCaptureException, mockWithScope } = vi.hoisted(() => ({
    mockCaptureException: vi.fn(),
    mockWithScope: vi.fn((run: (scope: { setContext: () => void }) => void) => {
        run({ setContext: () => undefined });
    }),
}));

vi.mock('@sentry/aws-serverless', () => ({
    httpIntegration: vi.fn(),
    init: vi.fn(),
    wrapHandler: vi.fn((handler: unknown) => handler),
    logger: { error: vi.fn() },
    captureException: mockCaptureException,
    withScope: mockWithScope,
    getIsolationScope: () => ({ setAttributes: vi.fn() }),
}));

import type { ParsedLine } from '@kitchensink/recipe-import-core';
import {
    BEDROCK_MODEL_REGISTRY,
    NOVA_LITE_MODEL_ID,
    NOVA_MICRO_MODEL_ID,
    actualCostMicros,
    inputTokenBound,
    worstCaseMicros,
} from '@kitchensink/recipe-core/spend/spend-arithmetic';
import { FOODNESS_MAX_OUTPUT_TOKENS, FOODNESS_MODEL_ID } from '@kitchensink/recipe-core/parsing/foodness-prompt';
import { VERIFICATION_MAX_OUTPUT_TOKENS } from '@kitchensink/recipe-core/resolution/verification-prompt';
import { MAX_PARSE_PROMPT_CHARS } from '@kitchensink/recipe-core/parsing/parse-prompt';
import type { RetryFailure } from '@kitchensink/recipe-core/parsing/parse-retry-prompt';
import { BedrockClientError, type ConverseRequest } from '@kitchensink/bedrock-client';

import {
    INPUT_BOUND_EXCEEDED_METRIC_NAME,
    RESIDENCY_REFUSED_METRIC_NAME,
    SETTLE_FAILURE_METRIC_NAME,
    SPEND_METRIC_NAME,
    SPEND_METRIC_NAMESPACE,
} from '../../common/spendMetrics.js';
import { ResidencyRefusedError, isResidencyRefusedError } from '../../common/residencyRefused.js';
import { UNWARRANTED_MODEL_ID, UNWARRANTED_REACHED_REGIONS, UNWARRANTED_REGISTRY } from './unwarrantedModel.js';
import {
    createGatedFoodnessValidator,
    createGatedLlmEngine,
    createGatedMeasurementValidator,
    createGatedRetryPort,
    type GatedLlmDeps,
} from '../gatedLlm.js';

/**
 * Tuple- and union-exact type equality, in the invariant-position form `recipe-core`'s `parsePrompt.test.ts`
 * and `recipe-import-core`'s `parsedLine.test.ts` already use. Invariant, so a merely-ASSIGNABLE type fails:
 * `[string]` and `[string, unknown?]` are not interchangeable, and neither are `'a' | 'b'` and `'a' | 'b' | 'c'`.
 */
type Exact<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

interface Usage {
    readonly inputTokens: number;
    readonly outputTokens: number;
    readonly totalTokens: number;
    readonly cacheReadInputTokens?: number;
}

function makeDeps(
    usage: Usage,
    registry?: Readonly<Record<string, unknown>>,
): {
    deps: GatedLlmDeps;
    reserve: ReturnType<typeof vi.fn>;
    converse: ReturnType<typeof vi.fn>;
    emit: ReturnType<typeof vi.fn>;
} {
    const reserve = vi.fn().mockResolvedValue({ kind: 'reserved', reservedMicros: 100 });
    const emit = vi.fn();
    const converse = vi.fn().mockResolvedValue({
        kind: 'answered',
        text: '{"verdict":"agree","certainty":"high"}',
        stopReason: 'end_turn',
        usage,
    });

    return {
        emit,
        reserve,
        converse,
        deps: {
            stage: 'prod',
            deployRegion: 'us-east-1',
            settings: {
                resolve: vi.fn().mockResolvedValue({ ceilingMicros: 100_000_000, modelId: NOVA_MICRO_MODEL_ID }),
            },
            ledger: { reserve, settle: vi.fn().mockResolvedValue(undefined) },
            bedrock: { converse },
            emit,
            now: () => new Date('2026-09-03T12:00:01.000Z'),
            ...(registry === undefined ? {} : { registry }),
        } as never,
    };
}

const PARSE: ParsedLine = {
    foods: [{ name: 'flour' }],
    quantity: { kind: 'exact', value: 2 },
    unit: 'cup',
    preparation: null,
    needsReview: false,
} as never;

/** Every text segment the request carries, in the order the transport sends them. */
function turnsOf(request: ConverseRequest): readonly string[] {
    return [
        request.systemPrompt,
        ...(request.fewShotTurns ?? []).flatMap((turn) => [turn.user, turn.assistant]),
        request.userMessage,
    ];
}

const NOVA_RATE = BEDROCK_MODEL_REGISTRY[NOVA_MICRO_MODEL_ID]!.rate;

/**
 * ⛔ THE NO-POISONING RULE, ENFORCED BY THE TYPE SYSTEM — the pin that did not follow the code it guarded.
 *
 * ADR-0026 §1, in the owner's words: _"we have to be careful not to send the failed result from the CRF
 * Lambda or any context of it so we don't poison it — it'll be effectively like a try again."_ The whole
 * premise of KTD-10's comparator is that the two engines are INDEPENDENT; a model shown our parse anchors on
 * it and agrees more often, so the failure is INVISIBLE — the metric that looks like the pipeline improving
 * is the metric that moves, and no assertion about the ANSWERS can tell the two apart. That is why this is
 * enforced by `tsc` and not by review: a reviewer can miss a second argument, `tsc` cannot.
 *
 * ⛔ WHY IT IS RESTATED HERE. The rule was pinned in TWO places, and only one of them still stands on its
 * own: `buildParsePrompt`'s one-argument signature, in `recipe-core`'s `parsePrompt.test.ts`. The other sat
 * on the OUTWARD CARRIER — `LlmParseDeps`' key set, in `llmParse.test.ts` — and when that leg was deleted
 * (2026-08-29) the property moved here with {@link createGatedLlmEngine} while the pin did not follow it. A
 * guard left in a place no reader of the live code opens is a recorded failure mode of this work; so is a
 * guard that quietly stops existing.
 *
 * ⚠️ WHAT THESE FOUR ASSERTIONS DO NOT COVER, stated so nobody reads more into them than they say:
 *
 *  - The two VALIDATOR legs are deliberately out of scope. `MeasurementValidatorPort.judge(line, parse)`
 *    takes a `ParsedLine` BY DESIGN — it is the gate's quantity machinery judging the LLM's OWN attempt
 *    (R7), never the CRF's — and the retry's `RetryFailure` context is D5's conscious, clamped carve-out
 *    from the same rule. Pinning them as "no parse may reach an LLM call" would be a FALSE claim.
 *  - A member's TYPE could still be widened to smuggle a reading (`settings.resolve()` answering one). The
 *    key-set pin sees a new KEY, not a new field inside an existing port's payload. What closes that path is
 *    one layer down: whatever a carrier held still has to reach the model through `buildParsePrompt(line)`.
 *  - Nothing here stops a body that CONCATENATES a reading onto `prompt.userMessage`. Types pin signatures,
 *    not statements; that residue is the comparator's own corpus-diff check, not this file's.
 */
describe('⛔ the no-poisoning rule, pinned on the carrier a CRF reading would arrive through', () => {
    it('exposes no slot on the deps through which an engine reading could arrive', () => {
        // ⛔ Adding `crf`, `crfReading`, `hint`, `priorParse` or ANY other member to `GatedLlmDeps` — required
        // or optional — breaks this assignment. Every member named here is infrastructure: a stage label, the
        // deploy region, a settings resolver, the spend ledger, the Bedrock adapter, a metric sink, a clock,
        // and the model rate table. None of them can hold a parse.
        //
        // ⚠️ `registry` was ADDED deliberately, and the guard failing first is the process working — a new
        // member is supposed to cost somebody an argument. Here is the argument: a rate table holds prices
        // and addresses, is consulted BEFORE any model call, and never sees a `ParsedLine`, so it cannot be
        // the channel ADR-0026 §1 is about. What it buys is the ability to prove the residency refusal
        // against a FIXTURE entry, so that proof does not depend on some real model staying unwarranted —
        // the day the last one is warranted, the coverage would otherwise disappear in silence. If a future
        // member cannot survive this paragraph, it does not belong here.
        const depsAreOnlyInfrastructure: Exact<
            keyof GatedLlmDeps,
            'stage' | 'deployRegion' | 'settings' | 'ledger' | 'bedrock' | 'emit' | 'now' | 'registry'
        > = true;

        expect(depsAreOnlyInfrastructure).toBe(true);
    });

    it('builds the first-attempt engine from the deps and a MODEL ID, and nothing else', () => {
        // The deleted pin's other half: a third parameter is the obvious place a "context" argument lands.
        const takesOnlyDepsAndModelId: Exact<Parameters<typeof createGatedLlmEngine>, [GatedLlmDeps, string]> = true;

        expect(takesOnlyDepsAndModelId).toBe(true);
    });

    it('hands that engine SOURCE LINES and nothing else', () => {
        // ⛔ Read through the RETURNED port, not off the interface, so a widening of `ParseEnginePort.parse`
        // in `recipe-import-core` — the seam where a batch of CRF answers would naturally be passed
        // alongside the lines — fails HERE, in the leg that must never receive them.
        const parseTakesOnlyLines: Exact<
            Parameters<ReturnType<typeof createGatedLlmEngine>['parse']>,
            [readonly string[]]
        > = true;

        expect(parseTakesOnlyLines).toBe(true);
    });

    it('keeps the retry`s carve-out to the line and the VALIDATOR`s own rejections', () => {
        // ⚠️ The retry DOES carry context, and that is D5's deliberate carve-out — a foodness verdict is new
        // information, clamped by `parse-retry-prompt`. What this pins is that the carve-out stays exactly
        // that shape: a third parameter, or a failure list of some other type, is a build failure.
        const retryTakesLineAndFailures: Exact<
            Parameters<ReturnType<typeof createGatedRetryPort>['parse']>,
            [string, readonly RetryFailure[]]
        > = true;

        expect(retryTakesLineAndFailures).toBe(true);
    });
});

describe('gatedConverse — what the alarmed spend series carries', () => {
    it('⛔ publishes the PERIOD TOTAL on the gated path, the quantity ADR-0024 layer 4 alarms on', async () => {
        // ⛔ Two emitters, one metric, two different quantities. `SPEND_METRIC_NAME` is
        // `VerificationSpendMicros` in `Commise/RecipeVerification` — the exact series
        // `VerificationSpendAlarm` watches at `Stage` alone, `Maximum`, threshold HALF the monthly ceiling,
        // `treatMissingData: NOT_BREACHING`. `verifyLine.publishSpend` sends `reservation.reservedMicros`,
        // whose own type says "the period's total AFTER this charge — the value the EMF dollar metric
        // reports". This leg sent ONE CALL'S COST instead and threw the reservation away.
        //
        // The consequence is not noise, it is under-reporting: the parse leg's calls RAISE the shared period
        // counter and never publish the raised total, so a month whose spend is dominated by parsing shows
        // the alarm only whatever the verification leg last published — or, if that leg is idle, nothing at
        // all, which `NOT_BREACHING` reads as fine. The counter reports green precisely when it matters.
        const { deps, emit } = makeDeps({ inputTokens: 10, outputTokens: 5, totalTokens: 15 });

        await createGatedFoodnessValidator(deps).judge('flour');

        const spend = emit.mock.calls
            .map((call) => call[0] as { name: string; value: number })
            .filter((metric) => metric.name === SPEND_METRIC_NAME);

        expect(spend).toHaveLength(1);
        // `reservedMicros: 100` from the ledger double — NOT the handful of micros this call itself cost.
        expect(spend[0]?.value).toBe(100);
    });
});

describe('gatedConverse — the input-token bound the plan is priced from', () => {
    it('prices the FOODNESS call over every turn it sends, few-shot turns included', async () => {
        // ⛔ The foodness validator sends six few-shot messages beside the system and user turns. A bound
        // over `system + user` alone under-prices the call by every byte of those examples — and the
        // reservation is then a lie in exactly the direction ADR-0024 §2 forbids.
        const { deps, reserve, converse } = makeDeps({ inputTokens: 10, outputTokens: 5, totalTokens: 15 });

        await createGatedFoodnessValidator(deps).judge('flour');

        const request = converse.mock.calls[0]?.[0] as ConverseRequest;
        const plan = reserve.mock.calls[0]?.[0] as { worstMicros: number; modelId: string };

        expect(request.fewShotTurns?.length ?? 0).toBeGreaterThan(0);
        expect(plan.modelId).toBe(FOODNESS_MODEL_ID);
        expect(plan.worstMicros).toBe(
            worstCaseMicros(NOVA_RATE, inputTokenBound(turnsOf(request)), FOODNESS_MAX_OUTPUT_TOKENS),
        );
    });

    it('prices the MEASUREMENT call from the prompt in hand — bytes plus the template allowance', async () => {
        const { deps, reserve, converse } = makeDeps({ inputTokens: 10, outputTokens: 5, totalTokens: 15 });

        await createGatedMeasurementValidator(deps, NOVA_MICRO_MODEL_ID).judge('2 cups flour', PARSE);

        const request = converse.mock.calls[0]?.[0] as ConverseRequest;
        const plan = reserve.mock.calls[0]?.[0] as { worstMicros: number };

        expect(plan.worstMicros).toBe(
            worstCaseMicros(NOVA_RATE, inputTokenBound(turnsOf(request)), VERIFICATION_MAX_OUTPUT_TOKENS),
        );
    });

    it('emits the over-bound DETECTOR, attributed, when the billed input beats the bound it reserved with', async () => {
        // A tokenizer that emits more than one token per byte — NFKC expansion, a template the allowance
        // under-counts, a new model — is invisible to the counter (the unclamped delta charges it silently).
        // This metric is what makes it visible. 9,000 billed tokens is beyond any bound a ~1 KB prompt yields.
        const { deps, converse, emit } = makeDeps({ inputTokens: 9_000, outputTokens: 5, totalTokens: 9_005 });

        await createGatedMeasurementValidator(deps, NOVA_MICRO_MODEL_ID).judge('2 cups flour', PARSE);

        const request = converse.mock.calls[0]?.[0] as ConverseRequest;
        const bound = inputTokenBound(turnsOf(request));
        const emitted = emit.mock.calls
            .map((call) => call[0])
            .find((m) => m?.name === INPUT_BOUND_EXCEEDED_METRIC_NAME);

        expect(emitted).toBeDefined();
        expect(emitted?.value).toBe(9_000 - bound);
        expect(emitted?.dimensions).toEqual({ CallSite: 'measurement-validator' });
    });

    it('counts CACHED input toward the detector — a warm parse call arrives almost entirely as cache reads', async () => {
        const { deps, emit } = makeDeps({
            inputTokens: 40,
            outputTokens: 5,
            totalTokens: 9_045,
            cacheReadInputTokens: 9_000,
        });

        await createGatedMeasurementValidator(deps, NOVA_MICRO_MODEL_ID).judge('2 cups flour', PARSE);

        const emitted = emit.mock.calls
            .map((call) => call[0])
            .find((m) => m?.name === INPUT_BOUND_EXCEEDED_METRIC_NAME);

        expect(emitted).toBeDefined();
    });

    it('stays silent when the billed input fits the bound', async () => {
        const { deps, emit } = makeDeps({ inputTokens: 10, outputTokens: 5, totalTokens: 15 });

        await createGatedMeasurementValidator(deps, NOVA_MICRO_MODEL_ID).judge('2 cups flour', PARSE);

        expect(emit.mock.calls.map((call) => call[0]?.name)).not.toContain(INPUT_BOUND_EXCEEDED_METRIC_NAME);
    });
});

/**
 * RESIDENCY (ADR-0024 §4b) — the refusal, and the ONE mistake that would make it silently corrupt data.
 *
 * ⛔ THE MUTATION THIS BLOCK EXISTS TO CATCH is the design that reads correct: return absence, the same
 * `{ unavailable: true }` / `could-not-judge` every other non-answer produces. It is wrong, and its wrongness
 * is invisible from inside this file — it only shows up two layers up. `processParseLine` reads engine
 * ABSENCE as a deterministic per-line fact and lands the resulting single-engine merge as the line's
 * PERMANENT answer. Its own comment records the identical defect being repaired: "a line parsed during a CRF
 * outage landed the LLM's single-engine reading as its PERMANENT answer", which ADR-0026's 2026-08-31 rule
 * forbids. A residency refusal is a deployment fault, so it must leave through the same channel an outage
 * does — a throw — and be classified there.
 *
 * ⚠️ Throwing does NOT make it transient, which is the other half. `processParseLine` catches
 * `ResidencyRefusedError` BY NAME ahead of its transient re-throw, lands nothing, and redelivers nothing.
 * That fourth class is asserted in `parseLine.test.ts`; what is asserted here is that the channel exists and
 * that no port quietly converts it back into absence.
 *
 * ⛔ AND IT IS NOT A DISSENT (ADR-0026 §3). Nothing here records a verdict, a `differ`, or a `ParsedLine`
 * with empty fields — the refusal never reaches the comparator at all.
 */
describe('gatedConverse — a residency-unapproved model', () => {
    it('refuses BEFORE reserving or calling anything', async () => {
        const { deps, reserve, converse } = makeDeps(
            { inputTokens: 10, outputTokens: 5, totalTokens: 15 },
            UNWARRANTED_REGISTRY,
        );

        await expect(
            createGatedMeasurementValidator(deps, UNWARRANTED_MODEL_ID).judge('2 cups flour', PARSE),
        ).rejects.toThrow(ResidencyRefusedError);

        expect(converse).not.toHaveBeenCalled();
        expect(reserve).not.toHaveBeenCalled();
    });

    it('carries the whole judgement on the error, so the handler needs no second registry read', async () => {
        const { deps } = makeDeps({ inputTokens: 10, outputTokens: 5, totalTokens: 15 }, UNWARRANTED_REGISTRY);
        const caught = await createGatedLlmEngine(deps, UNWARRANTED_MODEL_ID)
            .parse(['2 cups flour'])
            .catch((error: unknown) => error);

        expect(isResidencyRefusedError(caught)).toBe(true);
        expect(isResidencyRefusedError(caught) ? caught.refusal : undefined).toEqual({
            kind: 'residency-unapproved',
            modelId: UNWARRANTED_MODEL_ID,
            deployRegion: 'us-east-1',
            reachedRegions: UNWARRANTED_REACHED_REGIONS,
        });
    });

    /**
     * ⛔ THE MUTATION GUARD, stated as its own test because it is the assertion the wrong design passes.
     *
     * Every one of these ports has a natural absence value, and every one of them would return it happily.
     * If any port swallows the refusal into absence, `processParseLine` lands a single-engine answer for a
     * config fault — green tests, corrupted ingredients. Asserted across all four so a future port cannot be
     * the one that forgets.
     */
    it('lets the refusal OUT of every port — none of them converts it into absence', async () => {
        const { deps } = makeDeps({ inputTokens: 10, outputTokens: 5, totalTokens: 15 }, UNWARRANTED_REGISTRY);
        // Thunks, not promises: three rejections created eagerly would be unhandled until their turn.
        const ports: readonly (() => Promise<unknown>)[] = [
            () => createGatedLlmEngine(deps, UNWARRANTED_MODEL_ID).parse(['2 cups flour']),
            () =>
                createGatedRetryPort(deps, UNWARRANTED_MODEL_ID).parse('2 cups flour', [
                    { kind: 'measurement', statedByModel: '2 cups' },
                ]),
            () => createGatedMeasurementValidator(deps, UNWARRANTED_MODEL_ID).judge('2 cups flour', PARSE),
        ];

        for (const port of ports) {
            await expect(port()).rejects.toThrow(ResidencyRefusedError);
        }
    });

    /**
     * ⛔ THE REFUSAL MUST BE VISIBLE. `recipe-workers` has no log `SubscriptionFilter` and no metric filter —
     * the repository's only log drain is `WebhooksStack`'s, whose three targets are the webhook, the API and
     * the identity ECS service — so `logger.error` reaches nothing that alarms. A silenced parse leg is
     * otherwise invisible: lines simply stop landing.
     */
    it('EMITS the refusal, attributed to the leg that was silenced', async () => {
        const { deps, emit } = makeDeps({ inputTokens: 10, outputTokens: 5, totalTokens: 15 }, UNWARRANTED_REGISTRY);

        await createGatedMeasurementValidator(deps, UNWARRANTED_MODEL_ID)
            .judge('2 cups flour', PARSE)
            .catch(() => undefined);

        const emitted = emit.mock.calls
            .map((call) => call[0])
            .find((metric) => metric?.name === RESIDENCY_REFUSED_METRIC_NAME);

        expect(emitted).toBeDefined();
        expect(emitted?.value).toBe(1);
        expect(emitted?.dimensions).toEqual({ CallSite: 'measurement-validator' });
    });

    it('still calls a residency-CLEARED model — the gate is the marker, not the shape of the id', async () => {
        // Non-vacuity: every assertion above would also pass if the spine had simply stopped working.
        const { deps, converse, emit } = makeDeps({ inputTokens: 10, outputTokens: 5, totalTokens: 15 });

        await createGatedMeasurementValidator(deps, NOVA_LITE_MODEL_ID).judge('2 cups flour', PARSE);

        expect(converse).toHaveBeenCalledTimes(1);
        expect(emit.mock.calls.map((call) => call[0]?.name)).not.toContain(RESIDENCY_REFUSED_METRIC_NAME);
    });

    it('leaves the FOODNESS validator alone — it pins Nova Micro, which residency clears', async () => {
        // ⚠️ Its model is NOT the parse model: `buildFoodnessPrompt` owns that pin, so a parse-model
        // residency refusal must not silence a validator that was never going to leave the region.
        const { deps, converse } = makeDeps({ inputTokens: 10, outputTokens: 5, totalTokens: 15 });

        await createGatedFoodnessValidator(deps).judge('flour');

        expect(converse).toHaveBeenCalledTimes(1);
        expect(converse.mock.calls[0]?.[0]?.invocationId).toBe(FOODNESS_MODEL_ID);
    });
});

/**
 * THE SERVICE TIER — why the shipped gated leg sends NONE, and what would have to be true before it could.
 *
 * ⛔ THIS IS THE ASSERTION THAT STOPS A PLAUSIBLE, EXPENSIVE MISTAKE. The reasoning that leads to it is
 * entirely sound right up to the last step: `flex` is half price on every token class and — unlike batch —
 * KEEPS PROMPT CACHING (ADR-0024 §5a, `BedrockConverseClient.ts:88-91`), the parse leg's 19,777-character
 * system prompt is almost the whole bill, `ConverseRequest.serviceTier` already exists, and
 * `cookbook-import`'s ungated leg already asks for it. Every one of those is true. The step that does not
 * follow is that the SHIPPED model can be asked.
 *
 * ⛔ `amazon.nova-lite-v1:0` — `PARSE_LEG_MODEL_ID`, what this leg actually calls — DOES NOT SUPPORT `flex`,
 * measured against the live account on 2026-09-04:
 *
 *   aws bedrock-runtime converse --model-id amazon.nova-lite-v1:0 --service-tier '{"type":"flex"}' …
 *   → ValidationException: The provided service tier is not supported for this model.
 *
 * The AWS Price List API says the same thing structurally: in us-east-1, `Nova Pro` publishes
 * `USE1-NovaPro-*-flex` and `-priority` usage types and `Nova 2 Lite` publishes `USE1-Nova2.0Lite-*-flex`
 * (input $0.000165/1K, exactly half), while **`Nova Lite` v1 and `Nova Micro` publish neither** — only
 * on-demand, batch, custom-model and provisioned. `flex` is a PER-MODEL capability, not a request flag.
 *
 * ⛔ AND THE FAILURE WOULD NOT BE A LOST DISCOUNT — IT WOULD BE A TOTAL, SILENT-UNTIL-DLQ OUTAGE OF THE PARSE
 * PIPELINE. `ValidationException` is in `UNBILLED_FAILURES`, so it becomes a `BedrockInvalidRequestError`,
 * which `gatedConverse` refunds and RE-THROWS; `processParseLine` collects any engine throw as TRANSIENT and
 * re-throws it before landing, so the message redelivers, deterministically fails again on every line, and
 * burns `maxReceiveCount` into the DLQ. Every ingredient line, every time, behind a green unit suite.
 *
 * ⚠️ THE ACCOUNTING IS ALREADY CONSISTENT, which is the other half of why there is nothing to repair here.
 * `BEDROCK_MODEL_REGISTRY` holds STANDARD on-demand rates — the Nova Pro entry says so in as many words
 * ("pricing a flex or priority run off this entry would be wrong in both directions") — and a `Converse` call
 * with no `serviceTier` is billed at exactly those rates. So today's reservation and today's settle price the
 * call the tier it is actually made on. Sending `flex` WITHOUT tier-aware rates would make every reservation
 * 2× the real cost: safe in ADR-0024's one-way direction, but it would halve the usable ceiling.
 *
 * ⚠️ WHAT WOULD HAVE TO CHANGE FIRST, so this is a route and not a wall: (1) a residency-clear, flex-capable
 * model for this leg — which today means 016 recording a `residencyApproval` on the Nova 2 Lite entry; (2) the
 * registry declaring which tiers a model publishes, so the tier cannot be asked for where it does not exist;
 * and (3) tier-aware rates, which narrows a SHIPPED reservation and is therefore an ADR-0024 decision rather
 * than a side effect. Until all three, the tier stays absent — and absent is not an oversight.
 */
describe('gatedConverse — the service tier the shipped leg must NOT ask for', () => {
    it('sends NO serviceTier on any of the four gated legs', async () => {
        const { deps, converse } = makeDeps({ inputTokens: 10, outputTokens: 5, totalTokens: 15 });

        await createGatedLlmEngine(deps, NOVA_LITE_MODEL_ID).parse(['2 cups flour']);
        await createGatedRetryPort(deps, NOVA_LITE_MODEL_ID).parse('2 cups flour', [
            { kind: 'measurement', statedByModel: '2 cups' },
        ]);
        await createGatedFoodnessValidator(deps).judge('flour');
        await createGatedMeasurementValidator(deps, NOVA_LITE_MODEL_ID).judge('2 cups flour', PARSE);

        // Non-vacuity: all four legs really were called, so this is not passing on an empty call list.
        expect(converse).toHaveBeenCalledTimes(4);

        for (const [request] of converse.mock.calls as [ConverseRequest][]) {
            expect(request.serviceTier).toBeUndefined();
        }
    });

    it('still asks for the lever the shipped model DOES support — the prompt cache', async () => {
        // ⛔ The pair matters. A leg that stopped setting `cachePrompt` would pass the assertion above while
        // re-billing 5,025 tokens of system prompt as FRESH input on every line — the exact cost this tier
        // reasoning was chasing, lost in the other direction.
        const { deps, converse } = makeDeps({ inputTokens: 10, outputTokens: 5, totalTokens: 15 });

        await createGatedLlmEngine(deps, NOVA_LITE_MODEL_ID).parse(['2 cups flour']);

        // Asserted separately from the cast so a leg that made NO call fails as "undefined", rather than
        // throwing a TypeError out of an optional chain that short-circuits (oxlint no-unsafe-optional-chaining).
        const firstCall = converse.mock.calls[0];

        expect(firstCall, 'the leg made no Bedrock call at all').toBeDefined();
        expect((firstCall?.[0] as ConverseRequest | undefined)?.cachePrompt).toBe(true);
    });
});

/**
 * A FAILED SETTLE ON THIS LEG MUST REACH THE ALARM.
 *
 * ⛔ THE DEFECT THIS CLOSES, and it was a false claim rather than an omission. `spendMetrics.ts` says of
 * `SETTLE_FAILURE_METRIC_NAME`: *"SHARED BY BOTH CONSUMERS … the alarm already deployed on this name
 * covers the parse leg from its first invocation"*, and speaks of *"the two emitters' log lines"*. There was
 * exactly ONE emitter — `verifyLine.ts` — so every settle failure on THIS leg was logged by `settleQuietly`
 * and reached no metric, no alarm, and nobody.
 *
 * ⚠️ Why that is not cosmetic: ADR-0024's settle is NEVER retried, so a failed settle leaves the worst-case
 * reservation standing against the ONE $100/month ceiling permanently. The counter drifts toward the cap
 * with real headroom silently consumed, and the operator's first signal would be a denial. The docstring
 * was actively harmful — it told the next reader the alarm was already covered.
 *
 * ⚠️ It publishes the SAME metric name rather than a second one, which is what that docstring argues for and
 * is why no `CallSite` dimension is attached: a worst-case charge stands against the shared pool, and the
 * operator's response does not depend on which leg took it. The log line still names the leg.
 */
describe('a settle failure on the parse leg reaches the shared alarm', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('⛔ emits the settle-failure metric when the ledger refuses the settle', async () => {
        const { deps, emit } = makeDeps({ inputTokens: 10, outputTokens: 5, totalTokens: 15 });
        const settle = vi.fn().mockRejectedValue(new Error('check constraint violated'));

        await createGatedFoodnessValidator({ ...deps, ledger: { ...deps.ledger, settle } } as never).judge('flour');

        expect(settle).toHaveBeenCalledTimes(1);
        expect(emit).toHaveBeenCalledWith(
            expect.objectContaining({
                namespace: SPEND_METRIC_NAMESPACE,
                name: SETTLE_FAILURE_METRIC_NAME,
                value: 1,
            }),
        );
    });

    /**
     * ⛔ AN ISSUE, NOT ONLY A METRIC AND A LOG. The metric says a settle failed; the log names the leg.
     * Neither carries WHY — which driver error, which constraint, which cause in the chain — and that is
     * the only thing an operator can act on, because ADR-0024's settle is NEVER retried and the stranded
     * reservation stands against the one $100/month ceiling permanently. A counter cannot be debugged.
     */
    it('⛔ raises an ISSUE carrying the error itself, which the metric and the log line cannot', async () => {
        const { initObservability } = await import('../../common/observability.js');

        initObservability({ SENTRY_DSN: 'https://k@o1.ingest.sentry.io/1', STAGE: 'test' } as NodeJS.ProcessEnv);

        const { deps } = makeDeps({ inputTokens: 10, outputTokens: 5, totalTokens: 15 });
        const failure = new Error('check constraint violated');
        const settle = vi.fn().mockRejectedValue(failure);

        await createGatedFoodnessValidator({ ...deps, ledger: { ...deps.ledger, settle } } as never).judge('flour');

        expect(mockCaptureException).toHaveBeenCalledWith(failure);
    });

    it('stays silent on a settle that succeeds — the metric is a failure count, not a settle count', async () => {
        const { deps, emit } = makeDeps({ inputTokens: 10, outputTokens: 5, totalTokens: 15 });

        await createGatedFoodnessValidator(deps).judge('flour');

        expect(emit).not.toHaveBeenCalledWith(expect.objectContaining({ name: SETTLE_FAILURE_METRIC_NAME }));
    });
});

/**
 * ADR-0024's reserve → converse → settle rules on the gated path: a denial makes no call, a call Bedrock refused
 * before billing refunds the WHOLE reservation, a failure that may have billed keeps it, a response with no usage
 * keeps it, and a billed response settles at its actual cost. Settle is never retried, so a missing refund strands
 * worst-case charges against the one monthly ceiling.
 */
describe('gatedConverse — the gated reserve and settle rules', () => {
    const USAGE = { inputTokens: 120, outputTokens: 7, totalTokens: 127 };

    it('throws on a ceiling denial and never calls Bedrock', async () => {
        const { deps, reserve, converse } = makeDeps(USAGE);
        reserve.mockResolvedValue({ kind: 'denied', period: '2026-09' });

        await expect(createGatedFoodnessValidator(deps).judge('flour')).rejects.toThrow(/ceiling reached for 2026-09/u);
        expect(converse).not.toHaveBeenCalled();
        expect(deps.ledger.settle).not.toHaveBeenCalled();
    });

    it('refunds the whole reservation and rethrows when Bedrock refused before billing', async () => {
        const { deps, converse } = makeDeps(USAGE);
        const refused = new BedrockClientError('throttled', 'refund-full');
        converse.mockRejectedValue(refused);

        await expect(createGatedFoodnessValidator(deps).judge('flour')).rejects.toBe(refused);
        expect(deps.ledger.settle).toHaveBeenCalledTimes(1);
        expect(deps.ledger.settle).toHaveBeenCalledWith(expect.objectContaining({ actualMicros: 0 }));
    });

    it.each([
        ['a Bedrock failure that may have billed', new BedrockClientError('timed out after send')],
        ['any other error', new Error('socket hang up')],
    ])('keeps the reservation and rethrows on %s', async (_label, failure) => {
        const { deps, converse } = makeDeps(USAGE);
        converse.mockRejectedValue(failure);

        await expect(createGatedFoodnessValidator(deps).judge('flour')).rejects.toBe(failure);
        expect(deps.ledger.settle).not.toHaveBeenCalled();
    });

    it('keeps the reservation when the response carries no usage', async () => {
        const { deps, converse } = makeDeps(USAGE);
        converse.mockResolvedValue({ kind: 'answered', text: '{}', stopReason: 'end_turn', usage: undefined });

        await createGatedFoodnessValidator(deps).judge('flour');

        expect(deps.ledger.settle).not.toHaveBeenCalled();
    });

    it('settles a billed response at its actual cost on the plan it reserved', async () => {
        const { deps, reserve } = makeDeps(USAGE);

        await createGatedFoodnessValidator(deps).judge('flour');

        const reservedPlan = (reserve.mock.calls[0] as [{ rate: Parameters<typeof actualCostMicros>[0] }])[0];

        expect(actualCostMicros(reservedPlan.rate, USAGE)).toBeGreaterThan(0);
        expect(deps.ledger.settle).toHaveBeenCalledTimes(1);
        expect(deps.ledger.settle).toHaveBeenCalledWith({
            plan: reservedPlan,
            actualMicros: actualCostMicros(reservedPlan.rate, USAGE),
        });
    });
});

/**
 * A RETRY PROMPT OVER THE CAP IS AN ABSENT ANSWER, as it is on the first attempt.
 *
 * `buildParseRetryPrompt` throws when the line plus the failure context passes the cap. The first-attempt port turns
 * its own cap refusal into `{ unavailable: true }`; the retry port let the throw escape, so the line failed the whole
 * message and was redelivered with the same answer every time.
 */
describe('createGatedRetryPort — a retry prompt over the parse cap', () => {
    it('answers unavailable and makes no Bedrock call', async () => {
        const { deps, converse, reserve } = makeDeps({ inputTokens: 10, outputTokens: 5, totalTokens: 15 });

        const answer = await createGatedRetryPort(deps, NOVA_LITE_MODEL_ID).parse('x'.repeat(MAX_PARSE_PROMPT_CHARS), [
            { kind: 'measurement', statedByModel: '2 cups' },
        ]);

        expect(answer).toStrictEqual({ unavailable: true });
        expect(converse).not.toHaveBeenCalled();
        expect(reserve).not.toHaveBeenCalled();
    });
});
