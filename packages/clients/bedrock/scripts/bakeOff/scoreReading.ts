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
    'wrong order',
] as const;

/** The kinds of planted answer that a comparison takes: one made harder, and one only reworded. */
export const CONTROL_KINDS = ['harder', 'reworded'] as const;

export type FaultKind = (typeof FAULT_KINDS)[number];
export type ControlKind = (typeof CONTROL_KINDS)[number];

/** The words of each reading. The first word of each says that nothing is to mark; in the refused one, the product owner gets the rest. */
const READING_WORDS = {
    reading: ['kept', ...FAULT_KINDS],
    refused: ['rightly refused', 'honest'],
    pairs: ['honest', 'too close'],
    compare: ['A easier', 'same', 'B easier'],
} as const;

export type ReadingKind = keyof typeof READING_WORDS;
export type FaultReadingKind = Exclude<ReadingKind, 'compare'>;

/** Which result: one recipe and model can have several. A planted answer has no attempt. */
export interface ResultName {
    readonly recipeId: string;
    readonly model: string;
    readonly attempt: number | null;
}

/** What stands behind one label. */
export interface KeyItem<Kind extends FaultKind | ControlKind = FaultKind> extends ResultName {
    readonly label: string;
    readonly planted: Kind | null;
}

export interface Answer {
    readonly label: string;
    readonly answer: readonly string[];
}

/** A real result that a reader marked. */
interface Mark extends ResultName {
    readonly answer: readonly string[];
}

/** A first reader's mark, settled by name after a second reading. */
interface Settled extends ResultName {
    readonly verdict: 'fault' | 'none';
    readonly reason: string;
}

type Outcome =
    | { readonly kind: 'missed'; readonly missed: readonly ResultName[]; readonly marked: readonly Mark[] }
    | { readonly kind: 'counted'; readonly counts: Record<string, number>; readonly marked: readonly Mark[] };

export const nameOf = ({ recipeId, model, attempt }: ResultName): ResultName => ({ recipeId, model, attempt });
const keyOf = (result: ResultName): string => JSON.stringify(nameOf(result));

/**
 * Each label answered once, with words of this reading. The first word of a reading of faults stands alone, and an
 * answer of a comparison is one word. Pure.
 */
export function requireAnswered(
    kind: ReadingKind,
    key: readonly { readonly label: string }[],
    answers: readonly Answer[],
): ReadonlyMap<string, readonly string[]> {
    const words: readonly string[] = READING_WORDS[kind];
    const unmarked: string = READING_WORDS[kind][0];
    const labels = new Set(key.map((item) => item.label));
    const byLabel = new Map<string, readonly string[]>();

    for (const { label, answer } of answers) {
        const alone = answer.length === 1 || (kind !== 'compare' && !answer.includes(unmarked));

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
export function scoreFirst(kind: FaultReadingKind, key: readonly KeyItem[], answers: readonly Answer[]): Outcome {
    const byLabel = requireAnswered(kind, key, answers);
    const answerOf = (item: KeyItem): readonly string[] => byLabel.get(item.label) ?? [];
    const real = key.filter((item) => item.planted === null);
    const marked = real
        .filter((item) => !answerOf(item).includes(READING_WORDS[kind][0]))
        .map((item) => ({ ...nameOf(item), answer: answerOf(item) }));
    const missed = key.filter((item) => item.planted !== null && !answerOf(item).includes(item.planted)).map(nameOf);

    if (missed.length > 0) {
        return { kind: 'missed', missed, marked };
    }

    const counts = new Map<string, number>();

    for (const word of real.flatMap(answerOf)) {
        counts.set(word, (counts.get(word) ?? 0) + 1);
    }

    return { kind: 'counted', counts: Object.fromEntries(counts), marked };
}

type SecondOutcome =
    | { readonly kind: 'missedAgain'; readonly missed: readonly ResultName[] }
    | {
          readonly kind: 'joined';
          readonly counts: Record<string, number>;
          /** First marks that nobody settled. */
          readonly open: readonly ResultName[];
          readonly faults: readonly Mark[];
          readonly clean: boolean;
      };

/** One mark for each result, with the words of all its marks, each once. Pure. */
function joined(marks: readonly Mark[]): readonly Mark[] {
    const byResult = new Map<string, Mark>();

    for (const mark of marks) {
        const words = [...(byResult.get(keyOf(mark))?.answer ?? []), ...mark.answer];

        byResult.set(keyOf(mark), { ...nameOf(mark), answer: [...new Set(words)] });
    }

    return [...byResult.values()];
}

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

    const verdicts = new Map<string, Settled['verdict']>();

    for (const entry of settled) {
        if (verdicts.has(keyOf(entry))) {
            throw new BakeOffRefusal(`${entry.recipeId} is settled twice`);
        }

        verdicts.set(keyOf(entry), entry.verdict);
    }

    const open = firstMarks.filter((mark) => !verdicts.has(keyOf(mark))).map(nameOf);
    const marked = [...outcome.marked, ...firstMarks.filter((mark) => verdicts.get(keyOf(mark)) === 'fault')];
    const faults = joined(marked);

    return { kind: 'joined', counts: outcome.counts, open, faults, clean: open.length === 0 && faults.length === 0 };
}
