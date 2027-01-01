/**
 * Pays for answers: first one call to each candidate with an invented recipe, then one model over one part of the
 * set, one call at a time, up to three attempts for a recipe.
 *
 * @pattern Pipeline
 */
import { join } from 'node:path';

import { parseStepAnswer } from '@kitchensink/recipe-core/step-writing/step-answer';
import type { KeyedHasher } from '@kitchensink/wording-fingerprint/word-shingles';

import type { BedrockTransport, BedrockTransportConfig } from '../../src/BedrockConverseClient.js';
import { tellUnread, type Attempt } from './answerStore.js';
import {
    askedRecipes,
    CUT_FILE,
    loadKeptSet,
    OPENINGS_FILE,
    openingValuesOf,
    PROBES_FILE,
    probeSchema,
    readLimits,
    readProbes,
    requestOf,
    settingsFor,
    storedAttempts,
    type Asking,
    type AskedRecipe,
} from './asked.js';
import { ATTEMPTS } from './count.js';
import type { SetPart } from './evaluationSet.js';
import { judgeAnswer, prepareRecipe, type PreparedRecipe } from './judge.js';
import { INTERIM_LIMITS, runHasher, type Limits } from './limits.js';
import { openingOf, openingSchema, type Cut, type Opening } from './opening.js';
import { endedInError, isAskedAgain, paidCall, worstCaseOf, type PaidRequest } from './paidCall.js';
import { appendJsonLine, readJsonLines, writeJson } from './privateFolder.js';
import { BakeOffRefusal } from './refusal.js';
import { assertAffordable } from './spendLedger.js';
import { startRun, type Run, type RunOptions } from './startRun.js';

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

const probeRequest = (model: string, serviceTier: boolean, attempt: number): PaidRequest =>
    requestOf(
        {
            model,
            settings: settingsFor({ serviceTier }),
            digests: { set: PROBE_ID, written: PROBE_ID, cut: PROBE_ID, names: PROBE_ID },
        },
        PROBE_ID,
        probeRecipe(),
        attempt,
    );

/** What the test calls to one model showed. Without a definite outcome nothing is written. */
type ProbeOutcome =
    | { readonly kind: 'definite'; readonly usable: boolean; readonly serviceTier: boolean; readonly why: string }
    | { readonly kind: 'unknown' | 'stop'; readonly why: string };

/**
 * One call, one more without the tier when the model refuses the request with it, and again after a timeout.
 *
 * @sideEffect Calls Bedrock and writes the ledger and the store.
 */
async function probe(run: Run, model: string): Promise<ProbeOutcome> {
    let serviceTier = true;
    let attempt = 1;

    while (attempt <= ATTEMPTS) {
        const result = await paidCall(run, probeRequest(model, serviceTier, attempt));

        if (result.kind === 'stopRun') {
            return { kind: 'stop', why: result.why };
        }

        if (result.kind === 'stopModel') {
            if (!serviceTier || result.why !== 'BedrockInvalidRequestError') {
                return { kind: 'definite', usable: false, serviceTier, why: result.why };
            }

            serviceTier = false;
        } else if (endedInError(result.attempt)) {
            attempt += 1;
        } else {
            const { answer } = result.attempt;
            const usable = answer.kind === 'text' && parseStepAnswer(answer.text, 1).ok;

            return { kind: 'definite', usable, serviceTier, why: 'no readable answer' };
        }
    }

    return { kind: 'unknown', why: 'no call was answered' };
}

const probedLine = (outcome: ProbeOutcome): string => {
    if (outcome.kind !== 'definite') {
        return `not tested, ${outcome.why}`;
    }

    const tier = outcome.serviceTier ? '' : ', without the service tier';

    const told = outcome.usable ? 'usable' : 'left out, ' + outcome.why;

    return `${told}${tier}`;
};

/**
 * Call each candidate with an invented recipe and note whether it answers, and with which settings.
 *
 * @sideEffect Calls Bedrock and writes the folder.
 */
export async function probeModels(options: RunOptions, context: WriteContext): Promise<void> {
    const run = startRun(options, context.env, context.transportOf);

    try {
        for (const model of options.modelIds) {
            const outcome = await probe(run, model);

            if (outcome.kind === 'definite') {
                const { usable, serviceTier } = outcome;

                appendJsonLine(join(options.folder, PROBES_FILE), probeSchema.parse({ model, usable, serviceTier }));
            }

            context.print(`${model}: ${probedLine(outcome)}`);

            if (outcome.kind === 'stop') {
                break;
            }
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

/**
 * The limits that decide whether to try again, beside the shared run of five.
 *
 * @sideEffect Reads the folder.
 */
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
    readonly cut: Cut;
    readonly hasher: KeyedHasher;
}

/**
 * Everything that can refuse, before a call. Writes nothing.
 *
 * @sideEffect Reads the folder.
 */
function prepare(options: WriteOptions, today: string): Prepared {
    const { folder, model, part, ids, secondJudgement } = options;
    const { set, cut } = loadKeptSet(folder);
    const probed = readProbes(folder).get(model);

    if (probed === undefined || !probed.usable) {
        throw new BakeOffRefusal(`${model} has no usable test call`);
    }

    const { recipes, namesDigest } = askedRecipes(folder, set, part, ids);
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
                  values: openingValuesOf(asking, ready, limits),
                  measured: limits.measured,
                  secondJudgement,
                  day: today,
              }).mark
            : undefined;

    return { asking, recipes, limits, opening, cut, hasher: runHasher() };
}

/** Whether this answer ends the attempts of its recipe: shown under the limits given, or else the interim ones. */
async function enough({ limits, hasher }: Prepared, recipe: PreparedRecipe, answer: Attempt['answer']) {
    return (await judgeAnswer(recipe, answer, limits ?? INTERIM_LIMITS, hasher)).verdict === 'shown';
}

/**
 * The worst case of every attempt that is not stored yet and may be asked.
 *
 * @sideEffect Reads the answers of the store.
 */
async function worstCasesOf(run: Run, prepared: Prepared, id: string, recipe: PreparedRecipe): Promise<number[]> {
    const { asking } = prepared;
    const stored = storedAttempts(run.store, asking, id, recipe);

    for (const attempt of stored) {
        if (await enough(prepared, recipe, attempt.answer)) {
            return [];
        }
    }

    return Array.from({ length: ATTEMPTS - stored.length }, (_, index) =>
        worstCaseOf(requestOf(asking, id, recipe, stored.length + index + 1)),
    );
}

/** What the attempts of one recipe came to. */
interface Written {
    /** Why the run must end, when it must. */
    readonly why?: string;
    readonly fresh: number;
    readonly askedAgain: number;
    readonly errorsInARow: number;
}

/**
 * The attempts of one recipe, after the errors that ended the calls before it.
 *
 * @sideEffect Calls Bedrock and writes the ledger and the store.
 */
async function writeRecipe(
    run: Run,
    prepared: Prepared,
    id: string,
    recipe: PreparedRecipe,
    errorsBefore: number,
): Promise<Written> {
    const { asking } = prepared;
    let fresh = 0;
    let askedAgain = 0;
    let errorsInARow = errorsBefore;
    const written = (why?: string): Written => ({ why, fresh, askedAgain, errorsInARow });

    for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
        const request = requestOf(asking, id, recipe, attempt);
        const reAsked = isAskedAgain(run.store, request);
        const result = await paidCall(run, request);

        if (result.kind !== 'attempt') {
            return written(result.why);
        }

        askedAgain += reAsked ? 1 : 0;

        if (result.fresh) {
            fresh += 1;
            errorsInARow = result.failed ? errorsInARow + 1 : 0;
        }

        if (errorsInARow >= MOST_ERRORS) {
            return written('five errors in a row');
        }

        if (await enough(prepared, recipe, result.attempt.answer)) {
            return written();
        }
    }

    return written();
}

/**
 * Print what may be paid, then mark the opening and keep the cut: after every refusal, before the first call.
 *
 * @sideEffect Prints, and writes the folder.
 */
async function announce(run: Run, options: WriteOptions, prepared: Prepared, print: Print): Promise<void> {
    const worst: number[] = [];

    for (const { id, recipe, unusable } of prepared.recipes) {
        if (recipe === undefined) {
            print(`${id}: left out, ${unusable ?? ''}`);
        } else {
            worst.push(...(await worstCasesOf(run, prepared, id, recipe)));
        }
    }

    tellUnread(run.store, print);

    const total = assertAffordable(run.ledger, run.limitMicros, worst);

    print(
        `worst case of what is asked: ${String(total)} micro-dollars; torn ledger lines: ${String(run.ledger.tornLines)}`,
    );

    if (prepared.opening !== undefined) {
        appendJsonLine(join(options.folder, OPENINGS_FILE), prepared.opening);
    }

    writeJson(join(options.folder, CUT_FILE), prepared.cut);
}

/**
 * @throws {BakeOffRefusal} Before any call, naming ids and money only.
 * @sideEffect Calls Bedrock and writes the folder.
 */
export async function writeAnswers(options: WriteOptions, context: WriteContext, today: string): Promise<void> {
    const run = startRun({ ...options, modelIds: [options.model] }, context.env, context.transportOf);

    try {
        const prepared = prepare(options, today);
        await announce(run, options, prepared, context.print);

        let fresh = 0;
        let askedAgain = 0;
        let errorsInARow = 0;

        for (const { id, recipe } of prepared.recipes) {
            if (recipe === undefined) {
                continue;
            }

            const written = await writeRecipe(run, prepared, id, recipe, errorsInARow);

            fresh += written.fresh;
            askedAgain += written.askedAgain;
            errorsInARow = written.errorsInARow;

            if (written.why !== undefined) {
                context.print(`stopped at ${id}: ${written.why}`);
                break;
            }
        }

        context.print(
            `calls: ${String(fresh)}; asked again: ${String(askedAgain)}; spent: ${String(run.ledger.spentMicros(0))} micro-dollars`,
        );
    } finally {
        run.close();
    }
}
