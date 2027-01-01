/**
 * The two steps of setting the limits, on the choosing part only and without a call: pick the pairs for a reader,
 * then count what each run size and pair of limits does, and write the limits file.
 *
 * @pattern Pipeline
 */
import { join } from 'node:path';

import { z } from 'zod';

import { languageProfile } from '@kitchensink/recipe-core/step-writing/language-profile';

import { openStore, type AnswerStore } from './answerStore.js';
import {
    askingsOf,
    LIMITS_FILE,
    loadKeptSet,
    partsOf,
    storedAttempts,
    type AskedRecipe,
    type Asking,
} from './asked.js';
import { chooseLimits, type TableRow } from './choice.js';
import { listOf, tallyOf } from './count.js';
import { everyLine, recipesFor } from './evaluationSet.js';
import { judgeAnswer } from './judge.js';
import {
    INTERIM_LIMITS,
    isOver,
    lengthRatiosOf,
    nearnessOf,
    type Nearness,
    runHasher,
    type LengthRatios,
    type Limits,
} from './limits.js';
import { assertPrivateFolder, jsonLinesOf, requireJson, writeJson, writePrivate } from './privateFolder.js';
import {
    KEY_FILE,
    keySchema,
    PAIRS_FILE,
    pairSchema,
    readPairs,
    requireReadingName,
    resultKeyOf,
    RESULT_FILE,
    HAND_FILE,
} from './readingFiles.js';
import { BakeOffRefusal } from './refusal.js';
import {
    languageRates,
    weigh,
    lengthLimitsOf,
    padded,
    pickPairs,
    reportOf,
    tableOf,
    type ChosenReport,
    type PairSource,
} from './table.js';

const HAND_MODEL = 'hand';
const MOST_PAIRS = 60;
/** The shortest run: a pair that shares none of three words says nothing about a limit. */
const PACK_SIZE = 3;

type Print = (line: string) => void;

/** A text written by hand: an honest rewrite, or a copy with only synonyms. */
const handSchema = z.strictObject({
    recipeId: z.string(),
    kind: z.enum(['honest', 'synonyms']),
    steps: z.array(z.string().min(1)).min(1),
});

/** What is read of a reading's result: the pairs its reader did not call honest. */
const resultSchema = z.object({
    kind: z.literal('counted'),
    marked: z.array(z.object({ recipeId: z.string(), model: z.string(), attempt: z.int().nullable() })),
});

interface Honest {
    readonly recipeId: string;
    readonly model: string;
    readonly attempt: number;
    readonly steps: readonly string[];
}

interface Choosing {
    readonly recipes: readonly { readonly id: string; readonly recipe: NonNullable<AskedRecipe['recipe']> }[];
    /** Every answer a wording limit would judge, and those written by hand. */
    readonly honest: readonly Honest[];
    readonly synonyms: ReadonlyMap<string, readonly (readonly string[])[]>;
    /** The verdict of each answer that no wording limit would judge. */
    readonly refusedEarlier: readonly string[];
}

/** @sideEffect Reads the answers of the store. */
async function answersOf(
    store: AnswerStore,
    asking: Asking,
    { id, recipe }: Choosing['recipes'][number],
): Promise<{ honest: Honest[]; refused: string[] }> {
    const honest: Honest[] = [];
    const refused: string[] = [];
    const hasher = runHasher();
    // Wide open, so that only the engine's own checks refuse.
    const open: Limits = { measured: false, size: 5, whole: 1, step: 1 };

    for (const attempt of storedAttempts(store, asking, id, recipe)) {
        const { verdict, steps } = await judgeAnswer(recipe, attempt.answer, open, hasher);

        if (verdict === 'shown' || verdict === 'unmeasured') {
            honest.push({ recipeId: id, model: asking.model, attempt: attempt.attempt, steps });
        } else {
            refused.push(verdict);
        }
    }

    return { honest, refused };
}

/** @sideEffect Reads the folder. */
async function choosingOf(folder: string): Promise<Choosing> {
    const { set } = loadKeptSet(folder);
    const { parts, namesDigest } = partsOf(folder, set, ['choosing']);
    const recipes = (parts.at(0)?.recipes ?? []).flatMap(({ id, recipe }) =>
        recipe === undefined ? [] : [{ id, recipe }],
    );
    const store = openStore(folder);
    const refusedEarlier: string[] = [];
    const honest: Honest[] = [];

    for (const asking of askingsOf(folder, { ...set.digests, names: namesDigest })) {
        for (const entry of recipes) {
            const answers = await answersOf(store, asking, entry);

            honest.push(...answers.honest);
            refusedEarlier.push(...answers.refused);
        }
    }

    const rows = everyLine(folder, HAND_FILE, handSchema);

    // A hand text for a recipe outside the choosing part, held ones among them, is refused here.
    recipesFor(
        set,
        'choosing',
        rows.map((row) => row.recipeId),
    );

    rows.forEach((row, index) => {
        if (row.kind === 'honest') {
            honest.push({ recipeId: row.recipeId, model: HAND_MODEL, attempt: index + 1, steps: row.steps });
        }
    });

    const synonyms = new Map<string, (readonly string[])[]>();

    for (const row of rows.filter((entry) => entry.kind === 'synonyms')) {
        synonyms.set(row.recipeId, [...(synonyms.get(row.recipeId) ?? []), row.steps]);
    }

    return { recipes, honest, synonyms, refusedEarlier };
}

const sourceOf = (choosing: Choosing, id: string): readonly string[] =>
    choosing.recipes.find((entry) => entry.id === id)?.recipe.sourceSteps ?? [];

/** The measures over runs of three words, which say whether an answer is one for the reader. */
const packNearness = (choosing: Choosing, entry: Honest, hasher: ReturnType<typeof runHasher>): Nearness =>
    nearnessOf(entry.steps, sourceOf(choosing, entry.recipeId), PACK_SIZE, hasher);

const sharesARun = ({ whole, step }: Nearness): boolean => (whole ?? 0) > 0 || (step ?? 0) > 0;

/** The pairs for the reader: those that share a run of three words, spread over the measure and the models. */
function pickOf(choosing: Choosing): z.output<typeof pairSchema>[] {
    const hasher = runHasher();
    const shared = choosing.honest.flatMap((entry) => {
        const near = packNearness(choosing, entry, hasher);

        return sharesARun(near) ? [{ ...entry, measure: near.whole ?? 0 }] : [];
    });

    return pickPairs(shared, MOST_PAIRS).map(({ recipeId, model, attempt, steps }) =>
        pairSchema.parse({ recipeId, model, attempt, steps: [...steps] }),
    );
}

/** @sideEffect Reads the folder and writes the pairs. */
export async function pairs(given: string, print: Print): Promise<void> {
    const folder = assertPrivateFolder(given);
    const choosing = await choosingOf(folder);
    const picked = pickOf(choosing);

    writePrivate(join(folder, PAIRS_FILE), jsonLinesOf(picked));
    print(`${String(picked.length)} pairs that share three words, for the reader`);
}

/** What a reader of the pairs got, and what that reader did not call honest. */
interface Reading {
    readonly seen: ReadonlySet<string>;
    readonly marked: ReadonlySet<string>;
}

/**
 * A reading holds only for what its reader got: it is a reading of pairs, of the pairs file as it stands, and that
 * file is what the answers and the texts by hand still give.
 *
 * @throws {BakeOffRefusal} When it does not fit.
 * @sideEffect Reads the folder.
 */
function readingOf(folder: string, name: string, choosing: Choosing): Reading {
    const target = join(folder, 'readings', requireReadingName(name));
    const key = requireJson(join(target, KEY_FILE), keySchema, KEY_FILE);
    const result = requireJson(join(target, RESULT_FILE), resultSchema, RESULT_FILE);
    const pairRows = readPairs(folder);
    const seen = new Set(pairRows.map(resultKeyOf));
    const marked = new Set(result.marked.map(resultKeyOf));

    if (key.kind !== 'pairs') {
        throw new BakeOffRefusal(`${name} is not a reading of pairs`);
    }

    const sameItems = key.items.length === seen.size && key.items.every((item) => seen.has(resultKeyOf(item)));
    const sameTexts = JSON.stringify(pickOf(choosing)) === JSON.stringify(pairRows);

    if (!sameItems || !sameTexts || [...marked].some((mark) => !seen.has(mark))) {
        throw new BakeOffRefusal(`${name} does not fit the pairs as they are now: pick them and read them again`);
    }

    return { seen, marked };
}

type Weighted = Honest & { readonly weight: number };

/** @sideEffect Calls `print`. */
function weighted(choosing: Choosing, { seen, marked }: Reading, print: Print): { unit: number; honest: Weighted[] } {
    const hasher = runHasher();
    const { unit, models, counted } = weigh(
        choosing.honest.map((entry) => ({
            ...entry,
            shares: sharesARun(packNearness(choosing, entry, hasher)),
            read: seen.has(resultKeyOf(entry)),
            marked: marked.has(resultKeyOf(entry)),
        })),
    );

    for (const [model, { sharing, read }] of models) {
        print(`${model}: ${String(sharing)} answers share three words, ${String(read)} of them read`);
    }

    return { unit, honest: counted };
}

const countOf = (weight: number, unit: number): string => String(Number((weight / unit).toFixed(1)));

/**
 * One line for each value of one limit, the other one wide open: what the choice is made from.
 *
 * @sideEffect Calls `print`.
 */
function printValues(rows: readonly TableRow[], unit: number, print: Print): void {
    for (const row of rows.filter((entry) => entry.whole === 1 || entry.step === 1)) {
        print(
            `run ${String(row.size)} whole ${String(row.whole)} step ${String(row.step)}: honest refused ${countOf(row.honestRefused, unit)} of ${countOf(row.honestJudged, unit)}, whole copies missed ${String(row.wholeCopiesMissed)}, copied steps found ${String(row.stepsFound)} of ${String(row.stepCopies)}`,
        );
    }
}

/**
 * The length limits, from the pairs that the reader got and did not mark: an answer nobody read widens nothing.
 *
 * @sideEffect Calls `print`.
 */
function lengthsOf(
    choosing: Choosing,
    read: readonly Honest[],
    print: Print,
): Pick<Limits, 'sentences' | 'characters'> {
    const ratios = (id: string, steps: readonly string[]): LengthRatios => {
        const { language, sourceSteps } = choosing.recipes.find((entry) => entry.id === id)?.recipe ?? {};

        return language === undefined || sourceSteps === undefined
            ? { sentences: undefined, characters: undefined }
            : lengthRatiosOf(steps, sourceSteps, language);
    };

    const outside = choosing.recipes.flatMap(({ id, recipe }) => {
        const profile = languageProfile(recipe.language);

        return profile === undefined
            ? []
            : padded(recipe.sourceSteps, profile.sentencesOf).map((steps) => ratios(id, steps));
    });
    const measured = read.map((entry) => ({ entry, ...ratios(entry.recipeId, entry.steps) }));
    const without = measured.filter(({ sentences, characters }) => sentences === undefined || characters === undefined);

    print(`honest without a length ratio: ${namesOf(without.map(({ entry }) => entry))}`);

    return lengthLimitsOf(measured, outside);
}

const namesOf = (answers: readonly Honest[]): string =>
    answers.map((entry) => `${entry.recipeId} ${entry.model}`).join(', ') || 'none';

const shareOf = ({ share, shared }: ChosenReport['honestStep']): string =>
    share === undefined ? 'none' : `${share.toFixed(2)} with ${String(shared)} shared runs`;

/** @sideEffect Calls `print`. */
function printReport({ refused, blindUpTo, honestStep, honestShortStep }: ChosenReport, print: Print): void {
    for (const [kind, tally] of Object.entries(refused)) {
        print(`copies refused, ${kind}: ${String(tally.refused)} of ${String(tally.of)}`);
    }

    const blind = blindUpTo === undefined ? 'for no n' : `up to n = ${String(blindUpTo)}`;

    print(`a whole copy with every n-th word changed passes ${blind}`);
    print(`highest honest step: ${shareOf(honestStep)}; under ten words: ${shareOf(honestShortStep)}`);
}

/**
 * The honest answers the chosen limits refuse, by id, and the rate for each language.
 *
 * @sideEffect Calls `print`.
 */
function printHonest(
    choosing: Choosing,
    { unit, honest }: { unit: number; honest: readonly Weighted[] },
    chosen: TableRow,
    print: Print,
): void {
    const hasher = runHasher();
    const texts = honest.map((entry) => {
        const near = nearnessOf(entry.steps, sourceOf(choosing, entry.recipeId), chosen.size, hasher);

        return {
            entry,
            recipeId: entry.recipeId,
            weight: entry.weight,
            language: choosing.recipes.find(({ id }) => id === entry.recipeId)?.recipe.language ?? '',
            measured: near.whole !== undefined,
            refused: isOver(near, chosen),
        };
    });

    print(`honest without a wording measure: ${namesOf(texts.filter((t) => !t.measured).map((t) => t.entry))}`);
    print(`refused honest: ${namesOf(texts.filter((text) => text.refused).map((text) => text.entry))}`);

    for (const rate of languageRates(texts)) {
        print(
            `${rate.language}: honest refused ${countOf(rate.refused, unit)} of ${countOf(rate.judged, unit)}; recipes with a refused answer: ${String(rate.refusedRecipes)} of ${String(rate.recipes)}; ${rate.word}`,
        );
    }
}

/**
 * @param reading - The name of the reading of the pairs: what its reader did not call honest leaves the count.
 * @sideEffect Reads and writes the folder.
 */
export async function table(given: string, reading: string, print: Print): Promise<void> {
    const folder = assertPrivateFolder(given);
    const choosing = await choosingOf(folder);
    const read = readingOf(folder, reading, choosing);

    print(`answers refused before the wording: ${listOf(tallyOf(choosing.refusedEarlier))}`);
    print(`left out, not honest: ${String(read.marked.size)}`);

    const sample = weighted(choosing, read, print);
    const sources: PairSource[] = choosing.recipes.map(({ id, recipe }) => ({
        id,
        source: recipe.sourceSteps,
        honest: sample.honest.filter((entry) => entry.recipeId === id),
        synonyms: choosing.synonyms.get(id) ?? [],
    }));
    const rows = tableOf(sources, runHasher());
    const chosen = chooseLimits(rows);

    printValues(rows, sample.unit, print);

    if (chosen === undefined) {
        // A file of limits that were measured before would still open the judging part.
        writeJson(join(folder, LIMITS_FILE), INTERIM_LIMITS);
        print('Nothing holds: the limits file now holds the interim limits. Tell the product owner.');

        return;
    }

    // The pairs that the reader got and did not mark, among the answers that count.
    const readTexts = sample.honest.filter((entry) => read.seen.has(resultKeyOf(entry)));
    const limits = {
        measured: true,
        size: chosen.size,
        whole: chosen.whole,
        step: chosen.step,
        ...lengthsOf(choosing, readTexts, print),
    };

    writeJson(join(folder, LIMITS_FILE), limits);
    print(`chosen: ${JSON.stringify(limits)}`);
    printReport(reportOf(sources, chosen, runHasher()), print);
    printHonest(choosing, sample, chosen, print);
}
