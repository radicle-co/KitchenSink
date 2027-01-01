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
import { askingsOf, LIMITS_FILE, storedAttempts, type AskedRecipe, type Asking } from './asked.js';
import { listOf } from './count.js';
import { chooseLimits, type TableRow } from './choice.js';
import { partsOf } from './countAnswers.js';
import { everyLine, loadSet, recipesFor } from './evaluationSet.js';
import { judgeAnswer } from './judge.js';
import { lengthRatiosOf, nearnessOf, runHasher, type LengthRatios, type Limits } from './limits.js';
import { assertPrivateFolder, jsonLinesOf, requireJson, writeJson, writePrivate } from './privateFolder.js';
import { PAIRS_FILE, pairSchema } from './readingFiles.js';
import { lengthLimitsOf, padded, pickPairs, reportOf, tableOf, type ChosenReport, type PairSource } from './table.js';
import { BakeOffRefusal } from './refusal.js';

const HAND_FILE = 'hand.jsonl';
const HAND_MODEL = 'hand';
const MOST_PAIRS = 60;
/** The shortest run: a pair that shares none of three words says nothing about a limit. */
const PACK_SIZE = 3;
/** Independent recipes without a refusal, from which "1 in 100" is proved and no longer only held. */
const PROVING_RECIPES = 299;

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
    readonly refusedEarlier: Readonly<Record<string, number>>;
}

async function answersOf(
    store: AnswerStore,
    asking: Asking,
    { id, recipe }: Choosing['recipes'][number],
    refused: Record<string, number>,
): Promise<Honest[]> {
    const honest: Honest[] = [];
    const hasher = runHasher();
    // Wide open, so that only the engine's own checks refuse.
    const open: Limits = { measured: false, size: 5, whole: 1, step: 1 };

    for (const attempt of storedAttempts(store, asking, id, recipe)) {
        const { verdict, steps } = await judgeAnswer(recipe, attempt.answer, open, hasher);

        if (verdict === 'shown' || verdict === 'unmeasured') {
            honest.push({ recipeId: id, model: asking.model, attempt: attempt.attempt, steps });
        } else {
            refused[verdict] = (refused[verdict] ?? 0) + 1;
        }
    }

    return honest;
}

async function choosingOf(folder: string): Promise<Choosing> {
    const set = loadSet(folder);
    const { parts, namesDigest } = partsOf(folder, set, ['choosing']);
    const recipes = (parts.at(0)?.recipes ?? []).flatMap(({ id, recipe }) =>
        recipe === undefined ? [] : [{ id, recipe }],
    );
    const store = openStore(folder);
    const refusedEarlier: Record<string, number> = {};
    const honest: Honest[] = [];

    for (const asking of askingsOf(folder, { ...set.digests, names: namesDigest })) {
        for (const entry of recipes) {
            honest.push(...(await answersOf(store, asking, entry, refusedEarlier)));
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

/**
 * The pairs for the reader: those that share a run of three words, spread over the measure and the models.
 *
 * @sideEffect Reads the folder and writes the pairs.
 */
export async function pairs(given: string, print: Print): Promise<void> {
    const folder = assertPrivateFolder(given);
    const choosing = await choosingOf(folder);
    const hasher = runHasher();
    const shared = choosing.honest.flatMap((entry) => {
        const { whole, step } = nearnessOf(entry.steps, sourceOf(choosing, entry.recipeId), PACK_SIZE, hasher);

        return (whole ?? 0) > 0 || (step ?? 0) > 0 ? [{ ...entry, measure: whole ?? 0 }] : [];
    });
    const picked = pickPairs(shared, MOST_PAIRS).map(({ recipeId, model, attempt, steps }) =>
        pairSchema.parse({ recipeId, model, attempt, steps: [...steps] }),
    );

    writePrivate(join(folder, PAIRS_FILE), jsonLinesOf(picked));
    print(`${String(picked.length)} pairs of ${String(shared.length)} that share three words`);
}

const keyOf = ({ recipeId, model, attempt }: { recipeId: string; model: string; attempt: number | null }): string =>
    JSON.stringify([recipeId, model, attempt]);

/** One line for each value of one limit, the other one wide open: what the choice is made from. */
function printValues(rows: readonly TableRow[], print: Print): void {
    for (const row of rows.filter((entry) => entry.whole === 1 || entry.step === 1)) {
        print(
            `run ${String(row.size)} whole ${String(row.whole)} step ${String(row.step)}: honest refused ${String(row.honestRefused)} of ${String(row.honestJudged)}, whole copies missed ${String(row.wholeCopiesMissed)}, copied steps found ${String(row.stepsFound)} of ${String(row.stepCopies)}`,
        );
    }
}

function lengthsOf(
    choosing: Choosing,
    honest: readonly Honest[],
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

    const measured = honest.map((entry) => ({ entry, ...ratios(entry.recipeId, entry.steps) }));
    const without = measured.filter(({ sentences, characters }) => sentences === undefined || characters === undefined);

    print(`honest without a length ratio: ${namesOf(without.map(({ entry }) => entry))}`);

    return lengthLimitsOf(measured, outside);
}

const namesOf = (answers: readonly Honest[]): string =>
    answers.map((entry) => `${entry.recipeId} ${entry.model}`).join(', ') || 'none';

/**
 * A reading holds only for the texts its reader saw: a text by hand that moved or changed since, or a mark on none of
 * them, is refused.
 */
function requireAsRead(folder: string, honest: readonly Honest[], marked: ReadonlySet<string>): void {
    const seen = everyLine(folder, PAIRS_FILE, pairSchema);
    const now = new Map(honest.map((entry) => [keyOf(entry), JSON.stringify(entry.steps)]));
    const changed = seen.filter((row) => now.get(keyOf(row)) !== JSON.stringify(row.steps));
    const shown = new Set(seen.map(keyOf));
    const unseen = [...marked].filter((key) => !shown.has(key));

    if (changed.length > 0 || unseen.length > 0) {
        const ids = [...changed.map((row) => row.recipeId), ...unseen].join(' ');

        throw new BakeOffRefusal(`the reading does not fit the texts: ${ids}`);
    }
}

const shareOf = ({ share, shared }: ChosenReport['honestStep']): string =>
    share === undefined ? 'none' : `${share.toFixed(2)} with ${String(shared)} shared runs`;

function printReport({ refused, blindFrom, honestStep, honestShortStep }: ChosenReport, print: Print): void {
    for (const [kind, tally] of Object.entries(refused)) {
        print(`copies refused, ${kind}: ${String(tally.refused)} of ${String(tally.of)}`);
    }

    const blind = blindFrom === undefined ? 'no n' : `n = ${String(blindFrom)}`;

    print(`a whole copy with every n-th word changed passes from ${blind}`);
    print(`highest honest step: ${shareOf(honestStep)}; under ten words: ${shareOf(honestShortStep)}`);
}

/** The honest pairs the chosen limits refuse, by id, and the rate by recipe. */
function printHonest(choosing: Choosing, honest: readonly Honest[], chosen: TableRow, print: Print): void {
    const hasher = runHasher();
    const measured = honest.map((entry) => ({
        entry,
        near: nearnessOf(entry.steps, sourceOf(choosing, entry.recipeId), chosen.size, hasher),
    }));
    const without = measured.filter(({ near }) => near.whole === undefined).map(({ entry }) => entry);
    const refused = measured
        .filter(({ near }) => (near.whole ?? 0) > chosen.whole || (near.step ?? 0) > chosen.step)
        .map(({ entry }) => entry);
    const recipes = new Set(honest.map((entry) => entry.recipeId)).size;
    const refusedRecipes = new Set(refused.map((entry) => entry.recipeId)).size;

    print(`honest without a wording measure: ${namesOf(without)}`);
    print(`refused honest: ${namesOf(refused)}`);
    print(`recipes with a refused honest answer: ${String(refusedRecipes)} of ${String(recipes)}`);
    print(refused.length + without.length === 0 && recipes >= PROVING_RECIPES ? 'proved' : 'holds on this set');
}

/**
 * @param reading - The name of the reading of the pairs: what its reader did not call honest leaves the count.
 * @sideEffect Reads and writes the folder.
 */
export async function table(given: string, reading: string, print: Print): Promise<void> {
    const folder = assertPrivateFolder(given);
    const result = requireJson(join(folder, 'readings', reading, 'result.json'), resultSchema, 'result.json');
    const choosing = await choosingOf(folder);
    const notHonest = new Set(result.marked.map(keyOf));
    requireAsRead(folder, choosing.honest, notHonest);

    const honest = choosing.honest.filter((entry) => !notHonest.has(keyOf(entry)));
    const sources: PairSource[] = choosing.recipes.map(({ id, recipe }) => ({
        id,
        source: recipe.sourceSteps,
        honest: honest.filter((entry) => entry.recipeId === id).map((entry) => entry.steps),
        synonyms: choosing.synonyms.get(id) ?? [],
    }));
    const rows = tableOf(sources, runHasher());
    const chosen = chooseLimits(rows);

    print(`answers refused before the wording: ${listOf(choosing.refusedEarlier)}`);
    print(`left out, not honest: ${String(choosing.honest.length - honest.length)}`);
    printValues(rows, print);

    if (chosen === undefined) {
        print('Nothing holds: no limits are written. Tell the product owner.');

        return;
    }

    const limits = {
        measured: true,
        size: chosen.size,
        whole: chosen.whole,
        step: chosen.step,
        ...lengthsOf(choosing, honest, print),
    };

    writeJson(join(folder, LIMITS_FILE), limits);
    print(`chosen: ${JSON.stringify(limits)}`);
    printReport(reportOf(sources, chosen, runHasher()), print);
    printHonest(choosing, honest, chosen, print);
}
