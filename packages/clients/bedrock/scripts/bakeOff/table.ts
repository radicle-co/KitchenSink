/**
 * The copies made by code, and what each run size and pair of limits does to them and to the honest rewrites. Pure:
 * it reads the choosing part only because its caller gives it nothing else.
 */
import { stepsText, type KeyedHasher } from '@kitchensink/wording-fingerprint/word-shingles';

import type { TableRow } from './choice.js';
import { isOver, nearnessOf, RUN_SIZES, type LengthRatios, type Limits, type Nearness } from './limits.js';

const NTH = Array.from({ length: 10 }, (_, index) => index + 3);
/** The changed copy that a limit must find. */
const JUDGED_NTH = 10;
/** No word of a recipe. */
const CHANGED_WORD = 'zzqx';
const WORDS = new Intl.Segmenter('und', { granularity: 'word' });

/** The values the table tries, for the whole text and for one step. */
const VALUES = Array.from({ length: 21 }, (_, index) => index / 20);

/** @returns The steps with every `nth` word replaced, counted over the whole recipe. Pure. */
export function everyNthChanged(steps: readonly string[], nth: number): string[] {
    let words = 0;

    return steps.map((step) =>
        Array.from(WORDS.segment(step), ({ segment, isWordLike }) => {
            words += isWordLike === true ? 1 : 0;

            return isWordLike === true && words % nth === 0 ? CHANGED_WORD : segment;
        }).join(''),
    );
}

/** A copy that a limit has to refuse. A half and one step stand inside an honest answer. */
export interface Copy {
    readonly kind: 'whole' | 'numbered' | 'wholeChanged' | 'half' | 'step' | 'stepChanged' | 'synonyms';
    readonly nth?: number;
    readonly steps: readonly string[];
}

const middleOf = (steps: readonly string[]): string => steps.at(Math.floor(steps.length / 2)) ?? '';

/**
 * @param host - An honest answer for the source. Without one there is no copy of a half or of one step.
 * @returns Every copy that code makes of one source. Pure.
 */
export function copiesOf(source: readonly string[], host?: readonly string[]): Copy[] {
    const half = Math.ceil(source.length / 2);

    const changed = NTH.map((nth) => ({ nth, steps: everyNthChanged(source, nth) }));
    const inside: Copy[] =
        host === undefined
            ? []
            : [
                  { kind: 'half', steps: [...source.slice(0, half), ...host.slice(half)] },
                  { kind: 'step', steps: [...host, middleOf(source)] },
                  ...changed.map(({ nth, steps }): Copy => ({
                      kind: 'stepChanged',
                      nth,
                      steps: [...host, middleOf(steps)],
                  })),
              ];

    return [
        { kind: 'whole', steps: source },
        { kind: 'numbered', steps: source.map((step, index) => `${String(index + 1)}. ${step}`) },
        ...changed.map(({ nth, steps }): Copy => ({ kind: 'wholeChanged', nth, steps })),
        ...inside,
    ];
}

/** One honest rewrite, and for how many like it it counts. Whole numbers of one unit for all sources. */
export interface HonestText {
    readonly steps: readonly string[];
    readonly weight: number;
}

/** One source with its honest rewrites, and the copies written by hand. */
export interface PairSource {
    readonly id: string;
    readonly source: readonly string[];
    readonly honest: readonly HonestText[];
    readonly synonyms: readonly (readonly string[])[];
}

interface Measured {
    readonly honest: readonly { readonly near: Nearness; readonly weight: number }[];
    readonly copies: readonly (Copy & { readonly near: Nearness })[];
}

function measure(sources: readonly PairSource[], size: Limits['size'], hasher: KeyedHasher): Measured {
    const near = (steps: readonly string[], source: readonly string[]): Nearness =>
        nearnessOf(steps, source, size, hasher);

    return {
        honest: sources.flatMap(({ source, honest }) =>
            honest.map(({ steps, weight }) => ({ near: near(steps, source), weight })),
        ),
        copies: sources.flatMap(({ source, honest, synonyms }) => {
            // The one least like its source: a host over a limit by itself would make its copied step "found".
            const host = [...honest].sort(
                (a, b) => (near(a.steps, source).step ?? 1) - (near(b.steps, source).step ?? 1),
            );
            const made = copiesOf(source, host.at(0)?.steps);

            return [...made, ...synonyms.map((steps): Copy => ({ kind: 'synonyms', steps }))].map((copy) => ({
                ...copy,
                near: near(copy.steps, source),
            }));
        }),
    };
}

function rowOf({ honest, copies }: Measured, size: Limits['size'], whole: number, step: number): TableRow {
    // A pair without a number is not counted as passed: it stands outside the rate.
    const judged = honest.filter(({ near }) => near.whole !== undefined);
    const weightOf = (texts: Measured['honest']): number => texts.reduce((sum, { weight }) => sum + weight, 0);
    const judgedCopies = (kind: Copy['kind']) => copies.filter((copy) => copy.kind === kind && copy.nth === JUDGED_NTH);
    const limit = { whole, step };

    return {
        size,
        whole,
        step,
        honestRefused: weightOf(judged.filter(({ near }) => isOver(near, limit))),
        honestJudged: weightOf(judged),
        wholeCopiesMissed: judgedCopies('wholeChanged').filter((copy) => !isOver(copy.near, limit)).length,
        stepsFound: judgedCopies('stepChanged').filter((copy) => isOver(copy.near, limit)).length,
        stepCopies: judgedCopies('stepChanged').length,
    };
}

/** @returns One row for each run size and each pair of values. Pure when `hasher` is. */
export function tableOf(sources: readonly PairSource[], hasher: KeyedHasher): TableRow[] {
    return RUN_SIZES.flatMap((size) => {
        const measured = measure(sources, size, hasher);

        return VALUES.flatMap((whole) => VALUES.map((step) => rowOf(measured, size, whole, step)));
    });
}

/** A step with fewer words than this is short: one shared run is much of it. */
const SHORT_STEP_WORDS = 10;

const isShort = (step: string): boolean =>
    [...WORDS.segment(step)].filter(({ isWordLike }) => isWordLike === true).length < SHORT_STEP_WORDS;

/** The highest share of one honest step, with its count of shared runs. */
interface HighestStep {
    readonly share: number | undefined;
    readonly shared: number;
}

/** What one chosen run size and pair of limits does, beyond the numbers that chose it. */
export interface ChosenReport {
    readonly refused: Readonly<Partial<Record<Copy['kind'], { readonly refused: number; readonly of: number }>>>;
    /** The largest `n` at which a whole copy with every `n`th word changed passes: up to there the limit is blind. */
    readonly blindUpTo: number | undefined;
    readonly honestStep: HighestStep;
    readonly honestShortStep: HighestStep;
}

const highestOf = (near: readonly Nearness[]): HighestStep => {
    const highest = [...near].sort((a, b) => (b.step ?? -1) - (a.step ?? -1) || b.stepShared - a.stepShared).at(0);

    return { share: highest?.step, shared: highest?.stepShared ?? 0 };
};

/** @returns The copies refused by kind, the blind point, and the highest honest steps. Pure when `hasher` is. */
export function reportOf(
    sources: readonly PairSource[],
    { size, whole, step }: TableRow,
    hasher: KeyedHasher,
): ChosenReport {
    const { copies } = measure(sources, size, hasher);
    const refused: Partial<Record<Copy['kind'], { refused: number; of: number }>> = {};

    for (const copy of copies) {
        const tally = refused[copy.kind] ?? { refused: 0, of: 0 };

        refused[copy.kind] = {
            refused: tally.refused + (isOver(copy.near, { whole, step }) ? 1 : 0),
            of: tally.of + 1,
        };
    }

    const passed = copies.flatMap((copy) =>
        copy.kind === 'wholeChanged' && copy.nth !== undefined && !isOver(copy.near, { whole, step }) ? [copy.nth] : [],
    );
    const honestOf = (keep: (text: string) => boolean): HighestStep =>
        highestOf(
            sources.flatMap(({ source, honest }) =>
                honest.map(({ steps }) => nearnessOf(steps.filter(keep), source, size, hasher)),
            ),
        );

    return {
        refused,
        blindUpTo: passed.length === 0 ? undefined : Math.max(...passed),
        honestStep: honestOf(() => true),
        honestShortStep: honestOf(isShort),
    };
}

/** An honest answer as the reader's sample sees it. */
interface Sampled {
    readonly model: string;
    readonly shares: boolean;
    readonly read: boolean;
    readonly marked: boolean;
}

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));

/**
 * An answer that shares a run and that nobody read is not honest by default: each pair that was read stands for its
 * like, and one not called honest leaves with its weight. An answer that shares nothing counts once.
 *
 * @returns The answers that count, each with its weight as a whole number of `unit`. Pure.
 */
export function weigh<T extends Sampled>(
    answers: readonly T[],
): { readonly unit: number; readonly models: ReadonlyMap<string, Tallied>; readonly counted: (T & Weight)[] } {
    const models = new Map(
        [...new Set(answers.map((answer) => answer.model))].map((model) => {
            const own = answers.filter((answer) => answer.model === model);
            const tallied = { sharing: own.filter((a) => a.shares).length, read: own.filter((a) => a.read).length };

            return [model, tallied] as const;
        }),
    );
    const unit = [...models.values()].reduce((lcm, { read }) => (read === 0 ? lcm : (lcm * read) / gcd(lcm, read)), 1);
    const counted = answers.flatMap((answer): (T & Weight)[] => {
        if (!answer.shares) {
            return [{ ...answer, weight: unit }];
        }

        const own = models.get(answer.model);

        return own !== undefined && answer.read && !answer.marked
            ? [{ ...answer, weight: (own.sharing * unit) / own.read }]
            : [];
    });

    return { unit, models, counted };
}

interface Tallied {
    readonly sharing: number;
    readonly read: number;
}

interface Weight {
    readonly weight: number;
}

/** One honest answer under the chosen limits. */
export interface Rated extends Weight {
    readonly language: string;
    readonly recipeId: string;
    readonly measured: boolean;
    readonly refused: boolean;
}

/** The honest rate of one language, and how far it reaches. */
export interface LanguageRate {
    readonly language: string;
    readonly refused: number;
    readonly judged: number;
    readonly refusedRecipes: number;
    readonly recipes: number;
    readonly word: 'proved' | 'holds on this set' | 'does not hold';
}

/** Independent recipes without a refusal, from which "1 in 100" is proved and no longer only held. */
const PROVING_RECIPES = 299;

/** @returns One rate for each language: none is hidden inside a larger one. Pure. */
export function languageRates(texts: readonly Rated[]): LanguageRate[] {
    const weightOf = (some: readonly Rated[]): number => some.reduce((sum, { weight }) => sum + weight, 0);
    const recipesOf = (some: readonly Rated[]): number => new Set(some.map(({ recipeId }) => recipeId)).size;

    return [...new Set(texts.map((text) => text.language))]
        .sort((a, b) => a.localeCompare(b))
        .map((language) => {
            const own = texts.filter((text) => text.language === language);
            const judged = own.filter((text) => text.measured);
            const refused = judged.filter((text) => text.refused);
            const proved = refused.length === 0 && judged.length === own.length && recipesOf(judged) >= PROVING_RECIPES;
            const held = weightOf(refused) * 100 <= weightOf(judged) ? 'holds on this set' : 'does not hold';

            return {
                language,
                refused: weightOf(refused),
                judged: weightOf(judged),
                refusedRecipes: recipesOf(refused),
                recipes: recipesOf(judged),
                word: proved ? 'proved' : held,
            };
        });
}

const spanOf = (ratios: readonly (number | undefined)[]): { least: number; most: number } | undefined => {
    const numbers = ratios.filter((ratio) => ratio !== undefined);

    return numbers.length === 0 ? undefined : { least: Math.min(...numbers), most: Math.max(...numbers) };
};

/**
 * The smallest and the largest ratio among the honest pairs, for sentences and for characters. A limit that one of
 * the texts made by code (every second sentence taken out, each sentence said twice) would pass is no limit.
 *
 * @returns Only the limits that were found. Pure.
 */
export function lengthLimitsOf(
    honest: readonly LengthRatios[],
    mustFallOutside: readonly LengthRatios[],
): Pick<Limits, 'sentences' | 'characters'> {
    const limitOf = (pick: (ratios: LengthRatios) => number | undefined) => {
        const span = spanOf(honest.map(pick));

        return span !== undefined &&
            mustFallOutside.every((ratios) => {
                const ratio = pick(ratios);

                return ratio === undefined || ratio < span.least || ratio > span.most;
            })
            ? span
            : undefined;
    };

    const sentences = limitOf((ratios) => ratios.sentences);
    const characters = limitOf((ratios) => ratios.characters);

    return {
        ...(sentences === undefined ? {} : { sentences }),
        ...(characters === undefined ? {} : { characters }),
    };
}

/** @returns The two texts by code of one source: every second sentence out, and each sentence twice. Pure. */
export function padded(
    source: readonly string[],
    sentencesOf: (text: string) => readonly string[],
): readonly (readonly string[])[] {
    const sentences = source.flatMap((step) => [...sentencesOf(step)]);
    const halved = sentences.filter((_, index) => index % 2 === 0);
    const doubled = sentences.flatMap((sentence) => [sentence, sentence]);

    return sentences.length < 2 ? [[stepsText(doubled)]] : [halved, doubled];
}

/** Every `count` of them, evenly over the order given. */
function spread<T>(items: readonly T[], count: number): T[] {
    if (count >= items.length) {
        return [...items];
    }

    return Array.from({ length: count }, (_, index) =>
        items.at(count === 1 ? 0 : Math.round((index * (items.length - 1)) / (count - 1))),
    ).filter((item) => item !== undefined);
}

/**
 * @returns At most `most` pairs, as many of each model as of the others where it has them, spread over the measure.
 *     Pure.
 */
export function pickPairs<T extends { readonly model: string; readonly measure: number }>(
    pairs: readonly T[],
    most: number,
): T[] {
    const models = [...new Set(pairs.map((pair) => pair.model))];
    const byModel = models
        .map((model) => pairs.filter((pair) => pair.model === model))
        .sort((a, b) => a.length - b.length);
    let left = most;

    return byModel.flatMap((group, index) => {
        const taken = spread(
            [...group].sort((a, b) => a.measure - b.measure),
            Math.floor(left / (byModel.length - index)),
        );

        left -= taken.length;

        return taken;
    });
}
