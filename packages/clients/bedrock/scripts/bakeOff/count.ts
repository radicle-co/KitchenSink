/**
 * What one model did over one part of the set, from its judged answers. It pays nothing and chooses nothing.
 *
 * @pattern Aggregator
 */
import type { Judged } from './judge.js';

/** Attempts a cook can get: two run by themselves, the third needs a press. */
export const ATTEMPTS = 3;
const TIMED_ATTEMPTS = 2;
const TIME_LIMIT_MS = 30_000;
/** A group of fewer recipes says nothing. */
const FEWEST_RECIPES = 5;

/** One kept answer, judged. */
export interface Try {
    readonly judged: Judged;
    readonly milliseconds: number;
    readonly micros: number;
}

/** The attempts of one recipe, in order, up to the first that is shown. */
export interface RecipeRun {
    readonly recipeId: string;
    /** Its language and its tags: a recipe counts in each. */
    readonly groups: readonly string[];
    readonly tries: readonly Try[];
    /** The limits ask for an attempt that is not in the store: the recipe is not counted as refused. */
    readonly missing: boolean;
}

/** `open`: recipes are missing, so nothing can be said yet. */
type Floor = 'met' | 'failed' | 'open';

interface Group {
    readonly group: string;
    readonly asked: number;
    readonly shown: number;
    readonly conclusion: boolean;
}

type Tally = Readonly<Record<string, number>>;

export interface ModelCount {
    readonly asked: number;
    /** Recipes shown within one, two and three attempts. */
    readonly shownAfter: readonly number[];
    /** The 95% time within one, two and three attempts, in milliseconds. */
    readonly timeAfter: readonly (number | undefined)[];
    /** Refused answers by reason. */
    readonly refusals: Tally;
    readonly lost: Tally;
    readonly added: Tally;
    /** Answers refused for facts where nothing is missing and only names are added. */
    readonly nameTooOften: number;
    /** Answers that could be read. */
    readonly readable: number;
    readonly micros: number;
    readonly spreads: Readonly<Record<'whole' | 'step' | 'sentences' | 'characters', Spread | undefined>>;
    /** Answers with steps whose length has no ratio. */
    readonly withoutRatio: number;
    readonly missing: readonly string[];
    readonly groups: readonly Group[];
    readonly floors: { readonly shown: Floor; readonly time: Floor };
}

/** The smallest, the middle and the largest of the numbers there are. */
interface Spread {
    readonly least: number;
    readonly middle: number;
    readonly most: number;
}

const spreadOf = (values: readonly (number | undefined)[]): Spread | undefined => {
    const sorted = values.filter((value) => value !== undefined).sort((a, b) => a - b);
    const least = sorted.at(0);
    const middle = sorted.at(Math.floor(sorted.length / 2));
    const most = sorted.at(-1);

    return least === undefined || middle === undefined || most === undefined ? undefined : { least, middle, most };
};

/** @returns The smallest value that 95 in 100 are at or under. Pure. */
export function percentile95(values: readonly number[]): number | undefined {
    const sorted = [...values].sort((a, b) => a - b);

    return sorted.at(Math.ceil((sorted.length * 95) / 100) - 1);
}

/** @returns How often each word stands in the list. Pure. */
export const tallyOf = (words: readonly string[]): Tally => {
    const tally = new Map<string, number>();

    for (const word of words) {
        tally.set(word, (tally.get(word) ?? 0) + 1);
    }

    return Object.fromEntries(tally);
};

const shownWithin = ({ tries }: RecipeRun, attempts: number): boolean =>
    tries.slice(0, attempts).some(({ judged }) => judged.verdict === 'shown');

const timeWithin = ({ tries }: RecipeRun, attempts: number): number =>
    tries.slice(0, attempts).reduce((sum, { milliseconds }) => sum + milliseconds, 0);

const groupsOf = (runs: readonly RecipeRun[]): readonly Group[] =>
    [...new Set(runs.flatMap((run) => run.groups))]
        .sort((a, b) => a.localeCompare(b))
        .map((group) => {
            const members = runs.filter((run) => run.groups.includes(group));

            return {
                group,
                asked: members.length,
                shown: members.filter((run) => shownWithin(run, ATTEMPTS)).length,
                conclusion: members.length >= FEWEST_RECIPES,
            };
        });

/** The two floors, in whole numbers: 90 in 100 shown, and at most 5 in 100 over the time. Pure. */
function floorsOf(runs: readonly RecipeRun[]): ModelCount['floors'] {
    if (runs.length === 0 || runs.some((run) => run.missing)) {
        return { shown: 'open', time: 'open' };
    }

    const shown = runs.filter((run) => shownWithin(run, ATTEMPTS)).length;
    const slow = runs.filter((run) => timeWithin(run, TIMED_ATTEMPTS) > TIME_LIMIT_MS).length;

    return {
        shown: shown * 100 >= runs.length * 90 ? 'met' : 'failed',
        time: slow * 100 <= runs.length * 5 ? 'met' : 'failed',
    };
}

/** @returns A tally as one line of words and counts. Pure. */
export const listOf = (tally: Tally): string =>
    Object.entries(tally)
        .map(([word, count]) => `${word} ${String(count)}`)
        .join(', ') || 'none';

/** @returns The counts of one model. A recipe without a try was never asked. Pure. */
export function countModel(runs: readonly RecipeRun[]): ModelCount {
    const asked = runs.filter((run) => run.tries.length > 0);
    const attempts = Array.from({ length: ATTEMPTS }, (_, index) => index + 1);
    const judged = runs.flatMap((run) => run.tries.map((tried) => tried.judged));

    return {
        asked: asked.length,
        shownAfter: attempts.map((within) => asked.filter((run) => shownWithin(run, within)).length),
        timeAfter: attempts.map((within) => percentile95(asked.map((run) => timeWithin(run, within)))),
        refusals: tallyOf(judged.map(({ verdict }) => verdict).filter((verdict) => verdict !== 'shown')),
        lost: tallyOf(judged.flatMap(({ missing }) => missing)),
        added: tallyOf(judged.flatMap(({ added }) => added)),
        nameTooOften: judged.filter(
            ({ verdict, missing, added }) =>
                verdict === 'facts' && missing.length === 0 && added.every((kind) => kind === 'ingredient'),
        ).length,
        readable: judged.filter(({ verdict }) => verdict !== 'unreadable').length,
        micros: runs.reduce((sum, run) => sum + run.tries.reduce((part, { micros }) => part + micros, 0), 0),
        spreads: {
            whole: spreadOf(judged.map(({ whole }) => whole)),
            step: spreadOf(judged.map(({ step }) => step)),
            sentences: spreadOf(judged.map(({ sentences }) => sentences)),
            characters: spreadOf(judged.map(({ characters }) => characters)),
        },
        withoutRatio: judged.filter(
            ({ steps, sentences, characters }) =>
                steps.length > 0 && (sentences === undefined || characters === undefined),
        ).length,
        missing: runs.filter((run) => run.missing).map((run) => run.recipeId),
        groups: groupsOf(asked),
        floors: floorsOf(runs),
    };
}
