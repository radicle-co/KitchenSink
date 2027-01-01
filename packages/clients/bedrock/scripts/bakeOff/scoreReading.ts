/**
 * Join a reader's answers with what stands behind the labels. A reading that misses one planted fault does not count.
 */
import { BakeOffRefusal } from './refusal.js';

/** The kinds of fault a reader names, and a planted answer carries. */
export const FAULT_KINDS = [
    'lost',
    'changed',
    'added',
    'exchanged',
    'wrong step number',
    'not clear',
    'wrong language',
    'too close',
] as const;

/** The words of each reading. The first word of each says that nothing is to mark. */
export const READING_WORDS = {
    reading: ['kept', ...FAULT_KINDS],
    refused: ['rightly refused', 'honest'],
    pairs: ['honest', 'too close'],
} as const;

export type ReadingKind = keyof typeof READING_WORDS;

/** What stands behind one label. */
export interface KeyItem {
    readonly label: string;
    readonly recipeId: string;
    readonly model: string;
    readonly planted: (typeof FAULT_KINDS)[number] | null;
}

export interface Answer {
    readonly label: string;
    readonly answer: readonly string[];
}

/** A real result that a reader marked. */
export interface Mark {
    readonly recipeId: string;
    readonly model: string;
    readonly answer: readonly string[];
}

/** A first reader's mark, settled by name after a second reading. */
export interface Settled {
    readonly recipeId: string;
    readonly model: string;
    readonly verdict: 'fault' | 'none';
    readonly reason: string;
}

type Outcome =
    | { readonly kind: 'missed'; readonly missed: readonly string[]; readonly marked: readonly Mark[] }
    | { readonly kind: 'counted'; readonly counts: Record<string, number>; readonly marked: readonly Mark[] };

/** The word that is no mark. In the refused reading the marked ones are the honest ones, which po gets. */
const UNMARKED: Readonly<Record<ReadingKind, string>> = {
    reading: 'kept',
    refused: 'rightly refused',
    pairs: 'honest',
};

/** Each label answered once, with words of this reading. Pure. */
function requireAnswered(
    kind: ReadingKind,
    key: readonly KeyItem[],
    answers: readonly Answer[],
): ReadonlyMap<string, readonly string[]> {
    const words: readonly string[] = READING_WORDS[kind];
    const labels = new Set(key.map((item) => item.label));
    const byLabel = new Map<string, readonly string[]>();

    for (const { label, answer } of answers) {
        const alone = answer.length === 1 || !answer.includes(words.at(0) ?? '');

        if (!labels.has(label) || byLabel.has(label)) {
            throw new BakeOffRefusal(`${label} is unknown or answered twice`);
        }

        if (answer.length === 0 || !alone || !answer.every((word) => words.includes(word))) {
            throw new BakeOffRefusal(`${label} has an answer that this reading does not take`);
        }

        byLabel.set(label, answer);
    }

    const open = key.find((item) => !byLabel.has(item.label));

    if (open !== undefined) {
        throw new BakeOffRefusal(`${open.label} has no answer`);
    }

    return byLabel;
}

/**
 * @returns The counts and marks of the real results, or the planted recipes that were missed.
 * @throws {BakeOffRefusal} When an answer is missing or does not fit. Pure.
 */
export function scoreFirst(kind: ReadingKind, key: readonly KeyItem[], answers: readonly Answer[]): Outcome {
    const byLabel = requireAnswered(kind, key, answers);
    const answerOf = (item: KeyItem): readonly string[] => byLabel.get(item.label) ?? [];
    const real = key.filter((item) => item.planted === null);
    const marked = real
        .filter((item) => !answerOf(item).includes(UNMARKED[kind]))
        .map((item) => ({ recipeId: item.recipeId, model: item.model, answer: answerOf(item) }));
    const missed = key
        .filter((item) => item.planted !== null && !answerOf(item).includes(item.planted))
        .map((item) => item.recipeId);

    if (missed.length > 0) {
        return { kind: 'missed', missed, marked };
    }

    const counts: Record<string, number> = {};

    for (const word of real.flatMap(answerOf)) {
        counts[word] = (counts[word] ?? 0) + 1;
    }

    return { kind: 'counted', counts, marked };
}

type SecondOutcome =
    | { readonly kind: 'missedAgain'; readonly missed: readonly string[] }
    | {
          readonly kind: 'joined';
          readonly counts: Record<string, number>;
          /** First marks that nobody settled. */
          readonly open: readonly string[];
          readonly faults: readonly string[];
          readonly clean: boolean;
      };

/**
 * The second reader of the same pack. The first reader's marks on real results are not lost: each one is a fault or,
 * with a reason, none.
 *
 * @throws {BakeOffRefusal} As {@link scoreFirst}. Pure.
 */
export function scoreSecond(
    key: readonly KeyItem[],
    answers: readonly Answer[],
    firstMarks: readonly Mark[],
    settled: readonly Settled[],
): SecondOutcome {
    const outcome = scoreFirst('reading', key, answers);

    if (outcome.kind === 'missed') {
        return { kind: 'missedAgain', missed: outcome.missed };
    }

    const verdictOf = (mark: Mark): Settled['verdict'] | undefined =>
        settled.find((entry) => entry.recipeId === mark.recipeId && entry.model === mark.model)?.verdict;
    const open = firstMarks.filter((mark) => verdictOf(mark) === undefined).map((mark) => mark.recipeId);
    const faults = [...outcome.marked, ...firstMarks.filter((mark) => verdictOf(mark) === 'fault')].map(
        (mark) => mark.recipeId,
    );

    return {
        kind: 'joined',
        counts: outcome.counts,
        open,
        faults: [...new Set(faults)],
        clean: open.length === 0 && faults.length === 0,
    };
}
