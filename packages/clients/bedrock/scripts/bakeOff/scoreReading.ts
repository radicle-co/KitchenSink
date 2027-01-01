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

/** The words of each reading. The first word of each says that nothing is to mark; in the refused one, the product owner gets the rest. */
const READING_WORDS = {
    reading: ['kept', ...FAULT_KINDS],
    refused: ['rightly refused', 'honest'],
    pairs: ['honest', 'too close'],
} as const;

export type ReadingKind = keyof typeof READING_WORDS;

/** Which result: one recipe and model can have several. A planted answer has no attempt. */
export interface ResultName {
    readonly recipeId: string;
    readonly model: string;
    readonly attempt: number | null;
}

/** What stands behind one label. */
export interface KeyItem extends ResultName {
    readonly label: string;
    readonly planted: (typeof FAULT_KINDS)[number] | null;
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

const nameOf = ({ recipeId, model, attempt }: ResultName): ResultName => ({ recipeId, model, attempt });
const keyOf = (result: ResultName): string => JSON.stringify(nameOf(result));

/** Each label answered once, with words of this reading. Pure. */
function requireAnswered(
    kind: ReadingKind,
    key: readonly KeyItem[],
    answers: readonly Answer[],
): ReadonlyMap<string, readonly string[]> {
    const words: readonly string[] = READING_WORDS[kind];
    const unmarked: string = READING_WORDS[kind][0];
    const labels = new Set(key.map((item) => item.label));
    const byLabel = new Map<string, readonly string[]>();

    for (const { label, answer } of answers) {
        const alone = answer.length === 1 || !answer.includes(unmarked);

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
          readonly faults: readonly ResultName[];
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

    const verdicts = new Map<string, Settled['verdict']>();

    for (const entry of settled) {
        if (verdicts.has(keyOf(entry))) {
            throw new BakeOffRefusal(`${entry.recipeId} is settled twice`);
        }

        verdicts.set(keyOf(entry), entry.verdict);
    }

    const open = firstMarks.filter((mark) => !verdicts.has(keyOf(mark))).map(nameOf);
    const marked = [...outcome.marked, ...firstMarks.filter((mark) => verdicts.get(keyOf(mark)) === 'fault')];
    const faults = [...new Map(marked.map((mark) => [keyOf(mark), nameOf(mark)])).values()];

    return { kind: 'joined', counts: outcome.counts, open, faults, clean: open.length === 0 && faults.length === 0 };
}
