/**
 * Turn a reader's answers of a comparison into easier, same and harder, each said of our text. A reading whose
 * controls are missed does not count.
 */
import { LIST_LENGTH } from './chooseRecipes.js';
import {
    nameOf,
    requireAnswered,
    type Answer,
    type ControlKind,
    type KeyItem,
    type ResultName,
} from './scoreReading.js';

/** The side on which our text stood. */
export type Side = 'A' | 'B';

export interface ComparisonItem extends KeyItem<ControlKind> {
    readonly ours: Side;
}

type Word = 'easier' | 'same' | 'harder';

type ComparisonOutcome =
    | { readonly kind: 'missed'; readonly missed: readonly ResultName[] }
    | ({ readonly kind: 'counted'; readonly notes: readonly string[] } & Readonly<Record<Word, number>>);

/** Harder results that a model may have at most. */
const MOST_HARDER = 3;
/** Fewer easier results than this are a question for the product owner. */
const FEWEST_EASIER = 15;
/** Reworded controls that may be called something else than `same`. */
const MOST_REWORDED_MISSED = 1;

function wordOf(ours: Side, answer: string | undefined): Word {
    if (answer === 'same') {
        return 'same';
    }

    return answer === `${ours} easier` ? 'easier' : 'harder';
}

function notesOf(real: number, easier: number, harder: number): readonly string[] {
    if (real !== LIST_LENGTH) {
        return ['no conclusion'];
    }

    return [
        ...(harder > MOST_HARDER ? [`out: harder in more than ${String(MOST_HARDER)}`] : []),
        ...(easier < FEWEST_EASIER ? [`fewer than ${String(FEWEST_EASIER)} easier: to the product owner`] : []),
    ];
}

/**
 * @returns The numbers of the real results, or the controls that were missed.
 * @throws {BakeOffRefusal} When an answer is missing or does not fit. Pure.
 */
export function scoreComparison(key: readonly ComparisonItem[], answers: readonly Answer[]): ComparisonOutcome {
    const byLabel = requireAnswered('compare', key, answers);
    const read = key.map((item) => ({ item, word: wordOf(item.ours, byLabel.get(item.label)?.at(0)) }));
    const harderMissed = read.filter(({ item, word }) => item.planted === 'harder' && word !== 'harder');
    const rewordedMissed = read.filter(({ item, word }) => item.planted === 'reworded' && word !== 'same');

    if (harderMissed.length > 0 || rewordedMissed.length > MOST_REWORDED_MISSED) {
        return { kind: 'missed', missed: [...harderMissed, ...rewordedMissed].map(({ item }) => nameOf(item)) };
    }

    const real = read.filter(({ item }) => item.planted === null);
    const count = (word: Word): number => real.filter((entry) => entry.word === word).length;
    const easier = count('easier');
    const harder = count('harder');

    return { kind: 'counted', easier, same: count('same'), harder, notes: notesOf(real.length, easier, harder) };
}
