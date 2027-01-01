/**
 * Every number that a step writes in digits, with its unit symbol, in every language. This is the one number grammar
 * and the one list of unit symbols of the step-writing engine.
 *
 * Known limits: "− 18 °C" with a space keeps no minus, "180oC" has no unit, `〜` is no range, "1980s" has the unit
 * s, "预热-200℃" reads -200, and "5分钟后-18度" reads 18.
 *
 * No unit WORD is read in any language ("minutes", "cups"): such a number has no unit. No number is dropped. One with
 * two readings or no value ("1.000", "1/0") is kept as it is written.
 *
 * The value of one number comes from the measure reader's `amountAt`, which rounds to three decimals. Every slash
 * fraction that gets a value here stays distinct under that rounding.
 *
 * @pattern Parser — parse, don't validate, at the text boundary
 */
import { numericQuantity } from 'numeric-quantity';

import { amountAt } from '../parsing/measureReader.js';
import { escapeRegExp } from '../parsing/escapeRegExp.js';

import { LINE_SPACE, NO_SPACE_WORD, SPACED_LETTER_OR_MARK } from './characterClasses.js';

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

/** The symbols of a temperature, each with its scale. A bare degree sign has none. */
export const TEMPERATURE_SCALES: ReadonlyMap<UnitSymbol | null, 'C' | 'F' | null> = new Map<
    UnitSymbol | null,
    'C' | 'F' | null
>([
    ['℃', 'C'],
    ['℉', 'F'],
    ['°', null],
]);

/** The closed list of symbols, by their lower-case writing. A C or F without a degree sign has its own rule. */
const SYMBOLS: ReadonlyMap<string, UnitSymbol> = new Map<string, UnitSymbol>([
    ['h', 'h'],
    ['min', 'min'],
    ['s', 's'],
    ['°c', '℃'],
    ['°f', '℉'],
    ['c', '℃'],
    ['f', '℉'],
    ['℃', '℃'],
    ['℉', '℉'],
    ['°', '°'],
    ['g', 'g'],
    ['kg', 'kg'],
    ['mg', 'mg'],
    ['l', 'l'],
    ['ml', 'ml'],
    ['cl', 'cl'],
    ['dl', 'dl'],
    ['cm', 'cm'],
    ['mm', 'mm'],
    ['%', '%'],
    ['oz', 'oz'],
    ['lb', 'lb'],
    ['tsp', 'tsp'],
    ['tbsp', 'tbsp'],
]);

/** In the list's order, so `°c` is tried before `°`. A degree sign can be `º`, with one space before its letter. */
const SYMBOL_SOURCE = [...SYMBOLS.keys()]
    .map((key) =>
        escapeRegExp(key)
            .replace(/^°(?=.)/u, '[°º] ?')
            .replace(/^°$/u, '[°º]'),
    )
    .join('|');

/** A symbol after a number. No Latin letter and no combining mark may follow it. */
const UNIT_SOURCE = String.raw`(?:${LINE_SPACE}*|[-‐‑])(?<symbol>${SYMBOL_SOURCE})(?![\p{Script=Latin}\p{M}])`;

const DASHES = String.raw`\-‐-―−`;
const RANGE_GAP = new RegExp(String.raw`^${LINE_SPACE}*[${DASHES}]${LINE_SPACE}*$`, 'u');
/** Only a hyphen makes a mixed number: "1–1/2" with a dash is a range. */
const MIXED_HYPHEN = /^[-‐‑]$/u;
const GROUP_SPACE = String.raw`[ \u00a0\u2009\u202f]`;
const GLYPH = String.raw`[¼-¾⅐-⅞↉]`;

/**
 * One number as a cook writes it, the first shape that fits: groups of three with a space, a slash fraction or mixed
 * number, a fraction sign with or without a whole number, or a run of digits with points and commas. The lookbehinds
 * keep a match from starting inside a run of digits, which also keeps the search linear. A point or comma starts a
 * number at the start, after a space, an opening bracket, `~` or a dash.
 */
const NUMBER = new RegExp(
    [
        String.raw`(?<grouped>(?<![\p{Nd}.,])\p{Nd}{1,3}(?:${GROUP_SPACE}\p{Nd}{3})+(?:[.,]\p{Nd}+)?(?!\p{Nd}))`,
        String.raw`(?<fraction>(?<!\p{Nd})(?:\p{Nd}+${GROUP_SPACE})?(?<top>\p{Nd}+)[/⁄](?<bottom>\p{Nd}+)(?![.,]?\p{Nd}))`,
        String.raw`(?<glyph>(?:(?<!\p{Nd})\p{Nd}+${GROUP_SPACE}?)?${GLYPH})`,
        String.raw`(?<run>(?:(?<=^|[\s(\[~${DASHES}])[.,])?\p{Nd}+(?:[.,٫٬]\p{Nd}+)*)`,
    ].join('|'),
    'gu',
);

/** The largest bottom of a slash fraction that is read as a fraction. */
const MAX_BOTTOM = 16;
/** Without a degree sign, a C or F after a smaller number is no unit: "1 C" is a cup. */
const SMALLEST_BARE_DEGREE = 50;

interface NumberRead {
    readonly at: number;
    readonly end: number;
    readonly value: FactNumber;
    /** A whole number of digits only, which a tight dash can join to a fraction. */
    readonly whole?: string;
    /** A fraction without a whole number, below 1. */
    readonly part?: string;
}

/** `text` as the value `amountAt` reads from it as one token, or `written` kept as it stands. Pure. */
function valueOf(token: string, written: string): FactNumber {
    return amountAt([token], 0)?.low ?? { asWritten: written.replace(/\s/gu, ' ') };
}

function greatestDivisor(a: number, b: number): number {
    return b === 0 ? a : greatestDivisor(b, a % b);
}

/** Below 1, a small bottom, no shared divisor. Any other ("180/160") may mean two settings or a range. Pure. */
function isKitchenFraction(top: number, bottom: number): boolean {
    return top < bottom && bottom <= MAX_BOTTOM && greatestDivisor(top, bottom) === 1;
}

/** A run of digits, points and commas. One that may mean two numbers stays as written. Pure. */
function runValue(run: string): FactNumber {
    const separators: readonly string[] = run.match(/[.,٫٬]/gu) ?? [];
    const startsWithZero = numericQuantity(/\p{Nd}/u.exec(run)?.[0] ?? '') === 0;
    const twoReadings = !startsWithZero && (separators.length > 1 || /^\p{Nd}*[.,]\p{Nd}{3}$/u.test(run));

    const decimal = run.replace('٫', '.');
    const read = valueOf(startsWithZero ? decimal.replace(',', '.') : decimal, run);

    return separators.includes('٬') || twoReadings ? { asWritten: run } : read;
}

function readNumber(match: RegExpExecArray): NumberRead {
    const written = match[0];
    const groups: Partial<Record<'grouped' | 'fraction' | 'glyph' | 'top' | 'bottom', string>> = match.groups ?? {};
    const { grouped, fraction, glyph, top = '', bottom = '' } = groups;
    const place = { at: match.index, end: match.index + written.length };
    const token = written.replace(/\s/gu, ' ').replace('⁄', '/');

    if (grouped !== undefined) {
        return { ...place, value: { asWritten: token } };
    }

    if (fraction !== undefined) {
        const proper = isKitchenFraction(numericQuantity(top), numericQuantity(bottom));
        const below = numericQuantity(top) < numericQuantity(bottom);
        const value = proper ? valueOf(token, written) : { asWritten: token };

        return { ...place, value, ...(below && !token.includes(' ') ? { part: token } : {}) };
    }

    if (glyph !== undefined) {
        return { ...place, value: valueOf(token, written), ...(written.length === 1 ? { part: written } : {}) };
    }

    return { ...place, value: runValue(written), ...(/^\p{Nd}+$/u.test(written) ? { whole: written } : {}) };
}

/** Joins "1-1/2" and "1-½" into one mixed number: a hyphen before a fraction below 1 is not a range. Pure. */
function joinMixed(text: string, numbers: readonly NumberRead[]): NumberRead[] {
    const joined: NumberRead[] = [];

    for (const number of numbers) {
        const previous = joined.at(-1);

        if (
            previous?.whole === undefined ||
            number.part === undefined ||
            !MIXED_HYPHEN.test(text.slice(previous.end, number.at))
        ) {
            joined.push(number);
            continue;
        }

        const written = `${previous.whole}-${number.part}`;
        const value =
            typeof number.value === 'number'
                ? valueOf(`${previous.whole} ${number.part}`, written)
                : { asWritten: written };

        joined.splice(-1, 1, { at: previous.at, end: number.end, value });
    }

    return joined;
}

/** The unit symbol at `from`, or `undefined`. `beside` is the number it stands after. */
function unitAt(text: string, from: number, beside: FactNumber): { unit: UnitSymbol; end: number } | undefined {
    // Made here: a sticky pattern keeps its place in itself.
    const pattern = new RegExp(UNIT_SOURCE, 'iuy');
    pattern.lastIndex = from;
    const symbol = pattern.exec(text)?.groups?.['symbol'];

    if (symbol === undefined) {
        return undefined;
    }

    const key = symbol.toLowerCase().replace('º', '°').replace(' ', '');
    const unit = SYMBOLS.get(key);
    // Without a degree sign, C and F are capitals.
    const bare = key === 'c' || key === 'f';

    if (
        unit === undefined ||
        (bare && (symbol === key || (typeof beside === 'number' && beside < SMALLEST_BARE_DEGREE)))
    ) {
        return undefined;
    }

    return { unit, end: pattern.lastIndex };
}

/** A letter or mark of a script with spaces, after which a dash is a hyphen. */
const HYPHENATED = new RegExp(`${SPACED_LETTER_OR_MARK}$`, 'u');

/** At most one space and then a word of a script without spaces, which is a unit that is not read ("5分钟"). */
const UNIT_WORD = new RegExp(`^ ?${NO_SPACE_WORD}$`, 'u');

/**
 * The place of a possible minus sign straight before the number at `at`, or `undefined`. A dash after a letter of a
 * script with spaces is a hyphen, and a dash that follows a measure is never a sign.
 */
function signAt(text: string, at: number, previousEnd: number | undefined): number | undefined {
    const sign = at - 1;

    if (!/^[-‐‑−–]$/u.test(text.charAt(sign)) || HYPHENATED.test(text.slice(Math.max(0, sign - 2), sign))) {
        return undefined;
    }

    return previousEnd !== undefined && text.slice(previousEnd, sign).trim() === '' ? undefined : sign;
}

function negated(value: FactNumber): FactNumber {
    return typeof value === 'number' ? -value : { asWritten: `-${value.asWritten}` };
}

/** Both ends of a range, the lower first. With an end kept as written, the text's own order stays. Pure. */
function ordered(first: FactNumber, second: FactNumber): { low: FactNumber; high: FactNumber } {
    const swapped = typeof first === 'number' && typeof second === 'number' && first > second;

    return swapped ? { low: second, high: first } : { low: first, high: second };
}

/** The measure that starts with `numbers[index]`, and how many numbers it takes. Pure. */
function measureAt(
    text: string,
    numbers: readonly NumberRead[],
    index: number,
    first: NumberRead,
    previousEnd: number | undefined,
): { measure: DigitMeasure; taken: number } {
    const sign = signAt(text, first.at, previousEnd);
    const signed = sign === undefined ? first.value : negated(first.value);
    const next = numbers.at(index + 1);
    let last = first;
    let unit = unitAt(text, first.end, signed);

    if (unit === undefined && next !== undefined && RANGE_GAP.test(text.slice(first.end, next.at))) {
        last = next;
        unit = unitAt(text, next.end, next.value);
    }

    // A dash before a weight or a time is a list mark or a pause, and one after a unit word is a range.
    const minus =
        sign !== undefined &&
        (unit === undefined
            ? previousEnd === undefined || !UNIT_WORD.test(text.slice(previousEnd, sign))
            : TEMPERATURE_SCALES.has(unit.unit));
    const low = minus ? signed : first.value;
    const high = last === first ? low : last.value;
    const at = minus ? sign : first.at;
    const length = (unit?.end ?? last.end) - at;

    return {
        measure: { at, length, ...ordered(low, high), unit: unit?.unit ?? null },
        taken: last === first ? 1 : 2,
    };
}

/**
 * Every number of `text` that is written in digits or as a fraction, in reading order, as often as the text has it.
 *
 * @param text - Any text, in any language.
 * @returns One measure for each number or dash range.
 */
export function digitMeasuresOf(text: string): readonly DigitMeasure[] {
    const numbers = joinMixed(text, Array.from(text.matchAll(NUMBER), readNumber));
    const measures: DigitMeasure[] = [];
    let previousEnd: number | undefined;
    let index = 0;

    for (let first = numbers.at(index); first !== undefined; first = numbers.at(index)) {
        const { measure, taken } = measureAt(text, numbers, index, first, previousEnd);
        previousEnd = measure.at + measure.length;
        index += taken;
        measures.push(measure);
    }

    return measures;
}
