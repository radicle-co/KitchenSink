/**
 * The wording fingerprint of a text: the keyed hashes of its runs of words, as a set, and the two measures over such
 * sets. The words are those of `comparisonWords` and are not cut a second time. The runs and the message that is hashed
 * are permanent with the first stored fingerprint (ADR-0115).
 *
 * The hash is injected, so this module holds no key. No measure has a threshold: each consumer owns its own.
 *
 * @pattern Value Object
 * @pattern Ports and Adapters
 */
import { comparisonForm, comparisonWords } from './format1/comparisonWords.js';

/** The format that the words, the runs and the hash of this module belong to. */
const FORMAT_VERSION = 1;

/** A keyed hash together with the version of its key. */
export interface KeyedHasher {
    readonly keyVersion: number;
    readonly hash: (message: string) => bigint;
}

/**
 * The fingerprint of one text. Never the text itself.
 *
 * `shortText` means "known to be short": the text had fewer words than the size. It is not part of the format and is
 * not stored. A reader of a stored record sets it to `false`, and `false` proves no length: a stored set does not say
 * that its source was that short.
 */
export interface Fingerprint {
    readonly formatVersion: number;
    readonly keyVersion: number;
    readonly size: number;
    readonly shortText: boolean;
    readonly hashes: ReadonlySet<bigint>;
}

/** Two fingerprints of another format, key version or run size: their hashes share no meaning. */
export class FingerprintMismatchError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'FingerprintMismatchError';
        Object.setPrototypeOf(this, FingerprintMismatchError.prototype);
    }
}

/** Type guard for {@link FingerprintMismatchError}. */
export function isFingerprintMismatchError(error: unknown): error is FingerprintMismatchError {
    return error instanceof FingerprintMismatchError;
}

/**
 * The one text of a recipe's steps: the steps in order, joined by one line feed. As permanent as the words.
 *
 * @param steps - The step texts, in order.
 * @returns The text to fingerprint.
 */
export function stepsText(steps: readonly string[]): string {
    return steps.join('\n');
}

/**
 * The fingerprint of a text. A run is `size` words that follow each other; a text with fewer words gives one run of all
 * of them, and a text with no word gives none.
 *
 * @param text - Any string.
 * @param size - Words in a run, a whole number from 1.
 * @param hasher - The keyed hash and its key version.
 * @returns The fingerprint.
 * @throws {RangeError} when `size` is not a whole number from 1.
 */
export function fingerprint(text: string, size: number, { keyVersion, hash }: KeyedHasher): Fingerprint {
    if (!Number.isInteger(size) || size < 1) {
        throw new RangeError('The run size must be a whole number from 1.');
    }

    const words = comparisonWords(text);
    const runCount = words.length === 0 ? 0 : Math.max(words.length - size + 1, 1);
    const runs = Array.from({ length: runCount }, (_, start) => words.slice(start, start + size).join(' '));

    return {
        formatVersion: FORMAT_VERSION,
        keyVersion,
        size,
        shortText: words.length < size,
        hashes: new Set(runs.map((run) => hash(run))),
    };
}

/**
 * The hash of a whole title: all its words as one message. Every title without a word gives the hash of the empty
 * message, so two such hashes are equal although the titles differ. The hash cannot show this: a consumer that compares
 * titles first checks that its own title has a word, and else calls them not equal.
 *
 * @param title - Any string.
 * @param hasher - The keyed hash.
 * @returns The hash.
 */
export function titleHash(title: string, { hash }: KeyedHasher): bigint {
    return hash(comparisonForm(title));
}

/**
 * The number of runs that two fingerprints share, or no number when a side is known to be short or is empty.
 *
 * @throws {FingerprintMismatchError} first, when the two cannot be compared at all.
 */
function sharedRuns(a: Fingerprint, b: Fingerprint): number | undefined {
    if (a.formatVersion !== b.formatVersion || a.keyVersion !== b.keyVersion || a.size !== b.size) {
        throw new FingerprintMismatchError('The fingerprints differ in format, key version or run size.');
    }

    if (a.shortText || b.shortText || a.hashes.size === 0 || b.hashes.size === 0) {
        return undefined;
    }

    return [...a.hashes].filter((value) => b.hashes.has(value)).length;
}

/**
 * How alike two whole texts are: the shared runs over all runs of both.
 *
 * @param a - One fingerprint.
 * @param b - The other one.
 * @returns From 0 (no run is shared) to 1, or `undefined` when a side is known to be short or is empty.
 * @throws {FingerprintMismatchError} when the two differ in format, key version or run size.
 */
export function jaccard(a: Fingerprint, b: Fingerprint): number | undefined {
    const shared = sharedRuns(a, b);

    return shared === undefined ? undefined : shared / (a.hashes.size + b.hashes.size - shared);
}

/**
 * How much of `part` stands in `whole`: the shared runs over the runs of `part`.
 *
 * @param part - The fingerprint of the text that may be copied.
 * @param whole - The fingerprint of the text that it may be copied from.
 * @returns From 0 (no run is shared) to 1, or `undefined` when a side is known to be short or is empty.
 * @throws {FingerprintMismatchError} when the two differ in format, key version or run size.
 */
export function containment(part: Fingerprint, whole: Fingerprint): number | undefined {
    const shared = sharedRuns(part, whole);

    return shared === undefined ? undefined : shared / part.hashes.size;
}
