/**
 * Pays for answers: first one call to each candidate with an invented recipe, then one model over one part of the
 * set, one call at a time, up to three attempts for a recipe.
 *
 * @pattern Pipeline
 */
import { join } from 'node:path';

import { parseStepAnswer } from '@kitchensink/recipe-core/step-writing/step-answer';

import type { BedrockTransport, BedrockTransportConfig } from '../../src/BedrockConverseClient.js';
import {
    askedRecipes,
    limitsDigest,
    PROBES_FILE,
    probeSchema,
    readLimits,
    readProbes,
    requestOf,
    settingsFor,
    storedAttempts,
    templateDigestOf,
    type Asking,
    type AskedRecipe,
} from './asked.js';
import { settingsDigest } from './callSettings.js';
import { ATTEMPTS } from './count.js';
import { loadSet, type SetPart } from './evaluationSet.js';
import { judgeAnswer, prepareRecipe, type PreparedRecipe } from './judge.js';
import { INTERIM_LIMITS, runHasher, type Limits } from './limits.js';
import { assertCutGrew, cutSchema, openingOf, openingSchema, type Cut, type Opening } from './opening.js';
import { attemptKeyOf, paidCall, storedAttempt, worstCaseOf, type PaidRequest } from './paidCall.js';
import { appendJsonLine, optionalJson, readJsonLines, writeJson } from './privateFolder.js';
import { BakeOffRefusal } from './refusal.js';
import { assertAffordable } from './spendLedger.js';
import { startRun, type Run, type RunOptions } from './startRun.js';

export const OPENINGS_FILE = 'openings.jsonl';
const FIRST_CUT_FILE = 'cut-first.json';
/** Calls in a row that ended in an error, before the run ends. */
const MOST_ERRORS = 5;
const PROBE_ID = 'probe';

type Print = (line: string) => void;
type Env = Readonly<Record<string, string | undefined>>;
type Transport = (config: BedrockTransportConfig) => BedrockTransport;

/** What a run takes from its caller. */
export interface WriteContext {
    readonly env: Env;
    readonly print: Print;
    readonly transportOf?: Transport;
}

/** An invented recipe: nothing of the set is sent before the models are known to answer. */
function probeRecipe(): PreparedRecipe {
    const made = prepareRecipe({ language: 'en', steps: ['Boil 2 cups water for 10 minutes.'] }, ['water']);

    if (made.kind !== 'ready') {
        throw new BakeOffRefusal('the test recipe does not prepare');
    }

    return made.recipe;
}

const probeRequest = (model: string, serviceTier: boolean): PaidRequest =>
    requestOf(
        {
            model,
            settings: settingsFor({ serviceTier }),
            digests: { set: PROBE_ID, written: PROBE_ID, cut: PROBE_ID, names: PROBE_ID },
        },
        PROBE_ID,
        probeRecipe(),
        1,
    );

/** One call, and one more without the tier when the model refuses the request with it. */
async function probe(run: Run, model: string): Promise<{ usable: boolean; serviceTier: boolean; why?: string }> {
    let serviceTier = true;
    let result = await paidCall(run, probeRequest(model, serviceTier));

    if (result.kind === 'stopModel' && result.why === 'BedrockInvalidRequestError') {
        serviceTier = false;
        result = await paidCall(run, probeRequest(model, serviceTier));
    }

    if (result.kind !== 'attempt') {
        return { usable: false, serviceTier, why: result.why };
    }

    const { answer } = result.attempt;
    const usable = answer.kind === 'text' && parseStepAnswer(answer.text, 1).ok;

    return { usable, serviceTier, why: usable ? undefined : 'no readable answer' };
}

/**
 * Call each candidate once with an invented recipe and note whether it answers, and with which settings.
 *
 * @sideEffect Calls Bedrock and writes the folder.
 */
export async function probeModels(options: RunOptions, context: WriteContext): Promise<void> {
    const run = startRun(options, context.env, context.transportOf);

    try {
        for (const model of options.modelIds) {
            const { usable, serviceTier, why } = await probe(run, model);

            appendJsonLine(join(options.folder, PROBES_FILE), probeSchema.parse({ model, usable, serviceTier }));
            context.print(
                `${model}: ${usable ? 'usable' : `left out, ${why ?? ''}`}${serviceTier ? '' : ', without the service tier'}`,
            );
        }
    } finally {
        run.close();
    }
}

/** What one writing run was asked to do. */
export interface WriteOptions extends Omit<RunOptions, 'modelIds'> {
    readonly model: string;
    readonly part: SetPart;
    readonly ids?: readonly string[];
    /** Retry under the limits file too, for a run that follows the measuring of the limits. */
    readonly withLimits: boolean;
    readonly secondJudgement: boolean;
}

const needsLimits = (part: SetPart): part is Opening['part'] => part === 'judging' || part === 'reserve';

/** The limits that decide whether to try again, beside the shared run of five. */
function limitsFor({ folder, part, withLimits }: WriteOptions): Limits | undefined {
    if (!withLimits && !needsLimits(part)) {
        return undefined;
    }

    const limits = readLimits(folder);

    if (limits === undefined) {
        throw new BakeOffRefusal('there is no limits file');
    }

    return limits;
}

interface Prepared {
    readonly asking: Asking;
    readonly recipes: readonly AskedRecipe[];
    readonly limits: Limits | undefined;
    readonly opening: Opening | undefined;
    readonly newCut: Cut | undefined;
}

const currentCut = (set: ReturnType<typeof loadSet>): Cut => {
    const ids = (part: SetPart) => (set.parts.get(part) ?? []).map((recipe) => recipe.id);

    return {
        choosing: ids('choosing'),
        judging: ids('judging'),
        planting: ids('planting'),
        reserve: ids('reserve'),
        held: [...set.heldIds],
    };
};

/** Everything that can refuse, before a call. Writes nothing. */
function prepare(options: WriteOptions, today: string): Prepared {
    const { folder, model, part, ids, secondJudgement } = options;
    const set = loadSet(folder);
    const probed = readProbes(folder).get(model);

    if (probed === undefined || !probed.usable) {
        throw new BakeOffRefusal(`${model} has no usable test call`);
    }

    const { recipes, namesDigest } = askedRecipes(folder, set, part, ids);
    const now = currentCut(set);
    const first = optionalJson(join(folder, FIRST_CUT_FILE), cutSchema, FIRST_CUT_FILE);

    if (first !== undefined) {
        assertCutGrew(first, now);
    }

    const limits = limitsFor(options);
    const asking: Asking = {
        model,
        settings: settingsFor(probed),
        digests: { ...set.digests, names: namesDigest },
    };
    const ready = recipes.find((entry) => entry.recipe !== undefined)?.recipe;
    const opening =
        needsLimits(part) && limits !== undefined && ready !== undefined
            ? openingOf(readJsonLines(join(folder, OPENINGS_FILE), openingSchema).rows, {
                  part,
                  values: {
                      model,
                      templateDigest: templateDigestOf(ready),
                      settingsDigest: settingsDigest(asking.settings),
                      limitsDigest: limitsDigest(limits),
                  },
                  measured: limits.measured,
                  secondJudgement,
                  day: today,
              }).mark
            : undefined;

    return { asking, recipes, limits, opening, newCut: first === undefined ? now : undefined };
}

const hasher = runHasher();

/** Whether this answer ends the attempts of its recipe. */
async function enough(recipe: PreparedRecipe, answer: Parameters<typeof judgeAnswer>[1], limits?: Limits) {
    const judged = await Promise.all(
        [INTERIM_LIMITS, ...(limits === undefined ? [] : [limits])].map((held) =>
            judgeAnswer(recipe, answer, held, hasher),
        ),
    );

    return judged.every(({ verdict }) => verdict === 'shown');
}

/** The worst case of every attempt that is not stored yet and may be asked. */
async function worstCasesOf(
    run: Run,
    { asking, limits }: Prepared,
    id: string,
    recipe: PreparedRecipe,
): Promise<number[]> {
    const stored = storedAttempts(run.store, asking, id, recipe);

    for (const attempt of stored) {
        if (await enough(recipe, attempt.answer, limits)) {
            return [];
        }
    }

    return Array.from({ length: ATTEMPTS - stored.length }, (_, index) =>
        worstCaseOf(requestOf(asking, id, recipe, stored.length + index + 1)),
    );
}

interface Tally {
    fresh: number;
    askedAgain: number;
    errors: number;
}

/** The attempts of one recipe. Returns why the run must end, if it must. */
async function writeRecipe(
    run: Run,
    { asking, limits }: Prepared,
    id: string,
    recipe: PreparedRecipe,
    tally: Tally,
): Promise<string | undefined> {
    for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
        const request = requestOf(asking, id, recipe, attempt);
        const reAsked = storedAttempt(run.store, request) === undefined && run.store.find(attemptKeyOf(request));
        const result = await paidCall(run, request);

        if (result.kind !== 'attempt') {
            return result.why;
        }

        tally.askedAgain += reAsked ? 1 : 0;

        if (result.fresh) {
            tally.fresh += 1;
            tally.errors = result.failed ? tally.errors + 1 : 0;
        }

        if (tally.errors >= MOST_ERRORS) {
            return 'five errors in a row';
        }

        if (await enough(recipe, result.attempt.answer, limits)) {
            return undefined;
        }
    }

    return undefined;
}

/** Print what may be paid, then mark the opening and keep the cut: after every refusal, before the first call. */
async function announce(run: Run, options: WriteOptions, prepared: Prepared, print: Print): Promise<void> {
    const worst: number[] = [];

    for (const { id, recipe, unusable } of prepared.recipes) {
        if (recipe === undefined) {
            print(`${id}: left out, ${unusable ?? ''}`);
        } else {
            worst.push(...(await worstCasesOf(run, prepared, id, recipe)));
        }
    }

    const total = assertAffordable(run.ledger, run.limitMicros, worst);

    print(
        `worst case of what is asked: ${String(total)} micro-dollars; torn ledger lines: ${String(run.ledger.tornLines)}`,
    );

    if (prepared.opening !== undefined) {
        appendJsonLine(join(options.folder, OPENINGS_FILE), prepared.opening);
    }

    if (prepared.newCut !== undefined) {
        writeJson(join(options.folder, FIRST_CUT_FILE), prepared.newCut);
    }
}

/**
 * @throws {BakeOffRefusal} Before any call, naming ids and money only.
 * @sideEffect Calls Bedrock and writes the folder.
 */
export async function writeAnswers(options: WriteOptions, context: WriteContext, today: string): Promise<void> {
    const run = startRun({ ...options, modelIds: [options.model] }, context.env, context.transportOf);

    try {
        const prepared = prepare(options, today);
        const tally: Tally = { fresh: 0, askedAgain: 0, errors: 0 };

        await announce(run, options, prepared, context.print);

        for (const { id, recipe } of prepared.recipes) {
            const why = recipe === undefined ? undefined : await writeRecipe(run, prepared, id, recipe, tally);

            if (why !== undefined) {
                context.print(`stopped at ${id}: ${why}`);
                break;
            }
        }

        context.print(
            `calls: ${String(tally.fresh)}; asked again: ${String(tally.askedAgain)}; spent: ${String(run.ledger.spentMicros(0))} micro-dollars`,
        );
    } finally {
        run.close();
    }
}
