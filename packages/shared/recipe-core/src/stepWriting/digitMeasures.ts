/**
 * Stub: the reader is not written yet.
 */
/** A number's value, or its own writing when it has two readings or no value. */
export type FactNumber = number | { readonly asWritten: string };

/** One spelling for each unit symbol. */
export type UnitSymbol =
    | 'h'
    | 'min'
    | 's'
    | '℃'
    | '℉'
    | '°'
    | 'g'
    | 'kg'
    | 'mg'
    | 'l'
    | 'ml'
    | 'cl'
    | 'dl'
    | 'cm'
    | 'mm'
    | '%'
    | 'oz'
    | 'lb'
    | 'tsp'
    | 'tbsp';

/** One number or one dash range, at its place in the text. A single number has `low` equal to `high`. */
export interface DigitMeasure {
    readonly at: number;
    readonly length: number;
    readonly low: FactNumber;
    readonly high: FactNumber;
    readonly unit: UnitSymbol | null;
}

/** Every number of `text` that is written in digits, in reading order. */
export function digitMeasuresOf(text: string): readonly DigitMeasure[] {
    return text === '' ? [] : [];
}
