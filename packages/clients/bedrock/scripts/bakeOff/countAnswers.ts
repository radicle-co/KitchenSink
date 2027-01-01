/**
 * Counts what each model did, from the kept answers and the limits file, and writes the judged results that the
 * reading takes. It pays nothing and prints ids, counts and money only.
 */
import { join } from 'node:path';

import type { z } from 'zod';

import { openStore, type AnswerStore } from './answerStore.js';
import {
    askedRecipes,
    limitsDigest,
    readLimits,
    readProbes,
    settingsFor,
    storedAttempts,
    type AskedRecipe,
    type Asking,
} from './asked.js';
import { ATTEMPTS, countModel, type ModelCount, type RecipeRun, type Try } from './count.js';
import { loadSet, type EvaluationSet, type SetPart } from './evaluationSet.js';
import { judgeAnswer, type Judged } from './judge.js';
import { INTERIM_LIMITS, runHasher, type Limits } from './limits.js';
import { openingSchema } from './opening.js';
import { assertPrivateFolder, readJsonLines, writePrivate } from './privateFolder.js';
import { JUDGED_FILE, judgedSchema } from './readingFiles.js';
import { OPENINGS_FILE } from './writeAnswers.js';

type Print = (line: string) => void;
type JudgedRow = z.output<typeof judgedSchema>;

/** Parts that have answers to count. The reserve stays closed until a second judgement. */
const COUNTED: readonly SetPart[] = ['choosing', 'written', 'planting', 'judging', 'reserve'];

/** The higher of the two measures, each over its limit. Missing when there is no ratio to give. */
function nearness({ whole, step }: Judged, limits: Limits): number | undefined {
    const ratios = [
        { value: whole, limit: limits.whole },
        { value: step, limit: limits.step },
    ].flatMap(({ value, limit }) => {
        if (value === undefined || (limit === 0 && value > 0)) {
            return [];
        }

        return [limit === 0 ? 0 : value / limit];
    });

    return whole === undefined || ratios.length === 0 ? undefined : Math.max(...ratios);
}

const WHY: Readonly<Record<Exclude<Judged['verdict'], 'shown'>, 'facts' | 'stepCount' | 'wording' | 'unreadable'>> = {
    unreadable: 'unreadable',
    facts: 'facts',
    stepCount: 'stepCount',
    wording: 'wording',
    unmeasured: 'wording',
    // What the cook is told for a text outside the length limits.
    length: 'unreadable',
};

function rowOf(recipeId: string, model: string, attempt: number, judged: Judged, limits: Limits): JudgedRow {
    const line = {
        recipeId,
        model,
        attempt,
        steps: [...judged.steps],
        nearness: nearness(judged, limits),
    };

    return judgedSchema.parse(
        judged.verdict === 'shown'
            ? { ...line, verdict: 'passed' }
            : { ...line, verdict: 'refused', why: WHY[judged.verdict] },
    );
}

interface Counting {
    readonly store: AnswerStore;
    readonly asking: Asking;
    readonly limits: Limits;
    readonly hasher: ReturnType<typeof runHasher>;
}

/** The attempts of one recipe, up to the first that is shown, and the rows they give. */
async function runOf(
    { store, asking, limits, hasher }: Counting,
    { id, groups }: AskedRecipe,
    recipe: NonNullable<AskedRecipe['recipe']>,
): Promise<{ run: RecipeRun; rows: JudgedRow[] }> {
    const tries: Try[] = [];
    const rows: JudgedRow[] = [];
    const stored = storedAttempts(store, asking, id, recipe);
    let shown = false;

    for (const attempt of stored) {
        const judged = await judgeAnswer(recipe, attempt.answer, limits, hasher);

        tries.push({ judged, milliseconds: attempt.milliseconds, micros: attempt.micros });
        rows.push(rowOf(id, asking.model, attempt.attempt, judged, limits));

        if (judged.verdict === 'shown') {
            shown = true;
            break;
        }
    }

    return { run: { recipeId: id, groups, tries, missing: !shown && tries.length < ATTEMPTS }, rows };
}

const listOf = (tally: Readonly<Record<string, number>>): string =>
    Object.entries(tally)
        .map(([word, count]) => `${word} ${String(count)}`)
        .join(', ') || 'none';

const numberOf = (value: number | undefined): string => (value === undefined ? '-' : value.toFixed(2));

function printCount(count: ModelCount, print: Print): void {
    print(`shown within 1, 2, 3 attempts of ${String(count.asked)}: ${count.shownAfter.map(String).join(', ')}`);
    print(`95% time within 1, 2, 3 attempts, ms: ${count.timeAfter.map((time) => String(time ?? '-')).join(', ')}`);
    print(`refused answers: ${listOf(count.refusals)}`);
    print(`facts lost: ${listOf(count.lost)}; added: ${listOf(count.added)}`);
    print(`cost, micro-dollars: ${String(count.micros)}`);

    for (const [name, spread] of Object.entries(count.spreads)) {
        print(`${name} least, middle, most: ${[spread?.least, spread?.middle, spread?.most].map(numberOf).join(', ')}`);
    }

    for (const { group, asked, shown, conclusion } of count.groups) {
        const share = conclusion ? '' : ', no conclusion';

        print(`${group}: ${String(shown)} of ${String(asked)} shown${share}`);
    }

    if (count.missing.length > 0) {
        print(`missing an attempt: ${count.missing.join(' ')}`);
    }

    print(`floor 90 in 100: ${count.floors.shown}; floor 30 seconds for 95 in 100: ${count.floors.time}`);
}

async function countPart(
    counting: Counting,
    recipes: readonly AskedRecipe[],
    print: Print,
): Promise<{ runs: RecipeRun[]; rows: JudgedRow[] }> {
    const runs: RecipeRun[] = [];
    const rows: JudgedRow[] = [];

    for (const entry of recipes) {
        if (entry.recipe === undefined) {
            print(`${entry.id}: left out, ${entry.unusable ?? ''}`);
        } else {
            const counted = await runOf(counting, entry, entry.recipe);

            runs.push(counted.run);
            rows.push(...counted.rows);
        }
    }

    return { runs, rows };
}

const notIndependent = (folder: string, part: SetPart): boolean =>
    readJsonLines(join(folder, OPENINGS_FILE), openingSchema).rows.some(
        (mark) => mark.part === part && !mark.independent,
    );

/** @returns The models that have a usable test call. @sideEffect Reads the folder. */
export function usableModels(folder: string): { model: string; settings: Asking['settings'] }[] {
    return [...readProbes(folder).values()]
        .filter((probe) => probe.usable)
        .map((probe) => ({ model: probe.model, settings: settingsFor(probe) }));
}

interface PartAsked {
    readonly part: SetPart;
    readonly recipes: readonly AskedRecipe[];
}

/** The parts of the set, each with its recipes and names. */
export function partsOf(folder: string, set: EvaluationSet, parts: readonly SetPart[] = COUNTED) {
    const read = parts.map((part) => ({ part, ...askedRecipes(folder, set, part) }));

    return {
        parts: read.map(({ part, recipes }): PartAsked => ({ part, recipes })),
        namesDigest: read.at(0)?.namesDigest ?? '',
        repaired: read.reduce((sum, { repaired }) => sum + repaired, 0),
    };
}

/**
 * @throws {BakeOffRefusal} When a file does not read.
 * @sideEffect Reads the folder and writes the judged results.
 */
export async function countAnswers(given: string, print: Print): Promise<void> {
    const folder = assertPrivateFolder(given);
    const set = loadSet(folder);
    const limits = readLimits(folder) ?? INTERIM_LIMITS;
    const store = openStore(folder);
    const hasher = runHasher();
    const { parts, namesDigest, repaired } = partsOf(folder, set);
    const rows: JudgedRow[] = [];

    print(`limits ${limitsDigest(limits)}${limits.measured ? '' : ', not measured'}`);
    print(`ingredient names repaired by hand: ${String(repaired)}`);

    for (const { model, settings } of usableModels(folder)) {
        const asking = { model, settings, digests: { ...set.digests, names: namesDigest } };

        for (const { part, recipes } of parts) {
            const counted = await countPart({ store, asking, limits, hasher }, recipes, print);

            if (counted.rows.length > 0) {
                print(`${model}, ${part}${notIndependent(folder, part) ? ', not independent' : ''}`);
                printCount(countModel(counted.runs), print);
                rows.push(...counted.rows);
            }
        }
    }

    writePrivate(join(folder, JUDGED_FILE), rows.map((row) => `${JSON.stringify(row)}\n`).join(''));
}
