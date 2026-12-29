/** Stub: the reader is not written yet. */

/** One time of a text, at its place. */
export interface DigitTime {
    readonly at: number;
    readonly length: number;
    readonly lowSeconds: number;
    readonly highSeconds: number;
}

/** The times of `text` that are written with h, min or s. */
export function digitTimesOf(text: string): readonly DigitTime[] {
    return text === '' ? [] : [];
}
