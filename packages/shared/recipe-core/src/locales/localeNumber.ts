/**
 * @module @kitchensink/recipe-core/locales/locale-number: how one region writes a plain number (R2-KTD11). A structured
 * number field shows and reads its text in the format tag's own form, and the stored value stays locale-neutral. The
 * decimal and group symbols and the group sizes come from the engine's own `Intl.NumberFormat(...).format` output, never
 * a table, so they change with CLDR and nowhere else. Free text ("1,5 cups", fractions, ranges) is not read here: that is the
 * measure reader's (ADR-0071), which holds no locale.
 *
 * @pattern Parser: parse, don't validate, at the field boundary. The answer is a number or `refused`, never `NaN`.
 * @pattern Memoization: the engine's symbols and formatters are kept per tag, so a render builds each once.
 */
/** What a text states: a number, or nothing the region reads. */
export type LocaleNumberReading = { readonly kind: 'number'; readonly value: number } | { readonly kind: 'refused' };

const REFUSED: LocaleNumberReading = { kind: 'refused' };

/** Every space a cook may type or a region may print as its group mark, read as one. */
const SPACE = /[\u0020\u00A0\u202F]/gu;
const ASCII_DIGIT = /^\d$/u;
const DIGITS = /^\d+$/u;
const APOSTROPHE = /['\u2019]/gu;

interface Symbols {
    readonly decimal: string;
    /** The group mark, with any space-like mark written as U+0020 and any apostrophe as U+2019. */
    readonly group: string;
    /** The size of the group beside the decimal mark, and of the groups before it. */
    readonly primary: number;
    readonly secondary: number;
    /** What a plain number's text may hold: ASCII digits are checked apart; these are the marks and the space. */
    readonly allowed: ReadonlySet<string>;
}

const normalizeMark = (mark: string): string => mark.replace(SPACE, ' ').replace(APOSTROPHE, '\u2019');

const SYMBOLS = new Map<string, Symbols>();

/**
 * The region's marks and group sizes, read from the engine once per tag. The editor reads them for every bound on every
 * render and keystroke, and each read would build an `Intl.NumberFormat` on Hermes.
 *
 * @sideEffect Records the engine's answer for the next caller (the module's per-tag cache).
 */
function symbolsOf(tag: string): Symbols {
    const known = SYMBOLS.get(tag);

    if (known !== undefined) {
        return known;
    }

    const made = readSymbols(tag);
    SYMBOLS.set(tag, made);

    return made;
}

/** The marks between the digit runs of a formatted number: `"1,234.5"` gives `[",", "."]`. */
const marksBetweenDigits = (formatted: string): readonly string[] => {
    const marks = formatted.split(/\d+/u);

    return marks.slice(1, -1);
};

/**
 * The region's marks and group sizes, read from the engine with `format` alone. Hermes on iOS has no
 * `NumberFormat.prototype.formatToParts`, which crashed the first device run, so a formatted sample is read apart by its
 * digit runs instead.
 */
function readSymbols(tag: string): Symbols {
    const numbers = new Intl.NumberFormat(tag, { useGrouping: true, maximumFractionDigits: 1 });
    const decimal = marksBetweenDigits(numbers.format(1.5))[0] ?? '.';
    const grouped = numbers.format(123456789);
    const group = normalizeMark(marksBetweenDigits(grouped)[0] ?? ',');
    const sizes = grouped.split(/\D+/u).map((chunk) => chunk.length);
    const primary = sizes[sizes.length - 1] ?? 3;

    return {
        decimal,
        group,
        primary,
        secondary: sizes[sizes.length - 2] ?? primary,
        allowed: new Set(['.', ',', ' ', group]),
    };
}

/**
 * Whether a text is made of what a plain number is typed with: ASCII digits, `.`, `,`, spaces and the region's own group
 * mark. Anything else (a fraction, `½`, a non-ASCII digit, a range) is free text for the measure reader. Same input, same output; reads the per-tag cache.
 *
 * @param text - The field's text.
 * @param tag - The format tag.
 */
export function isPlainNumberText(text: string, tag: string): boolean {
    const { allowed } = symbolsOf(tag);

    for (const char of normalizeMark(text.trim())) {
        if (!ASCII_DIGIT.test(char) && !allowed.has(char)) {
            return false;
        }
    }

    return true;
}

/** Whether `chunks` (the integer part split on the group mark) are grouped as the region groups. */
function groupedAsRegion(chunks: readonly string[], symbols: Symbols): boolean {
    const [first = '', ...rest] = chunks;
    const last = rest.at(-1) ?? '';
    const middle = rest.slice(0, -1);
    const firstMax = rest.length === 1 ? Math.max(symbols.primary, symbols.secondary) : symbols.secondary;

    return (
        first.length >= 1 &&
        first.length <= firstMax &&
        last.length === symbols.primary &&
        middle.every((chunk) => chunk.length === symbols.secondary)
    );
}

/**
 * Read a plain number as `tag`'s region writes it. K1: a mark followed by one or two final digits is the decimal mark in
 * every region, so "1,5" and "1.5" both read 1.5 and no edit is multiplied by 10 or 1000. A mark followed by exactly
 * three final digits takes the region's own reading ("1.234" is 1234 under `en-DE`, 1.234 under `en-US`). A text with
 * both marks is read only when they are the region's own group and decimal marks, in that order, and grouped as the
 * region groups. Everything else, including text that is not a plain number, is refused. Same input, same output; reads the per-tag cache.
 *
 * @param text - The field's text.
 * @param tag - The format tag.
 */
export function parseLocaleNumber(text: string, tag: string): LocaleNumberReading {
    const reading = readNumber(text, tag);

    // A text of 309 or more digits is no number a field can hold: Number() answers Infinity, so it is refused.

    return reading.kind === 'number' && !Number.isFinite(reading.value) ? REFUSED : reading;
}

/** {@link parseLocaleNumber} before the finite check. Same input, same output; reads the per-tag cache. */
function readNumber(text: string, tag: string): LocaleNumberReading {
    const trimmed = normalizeMark(text.trim());

    if (!isPlainNumberText(trimmed, tag) || !/\d/u.test(trimmed)) {
        return REFUSED;
    }

    const symbols = symbolsOf(tag);
    const marks = trimmed.replace(/\d/gu, '').split('');

    if (marks.length === 0) {
        return { kind: 'number', value: Number(trimmed) };
    }

    const lastMark = marks.at(-1) ?? '';
    const lastAt = trimmed.lastIndexOf(lastMark);
    const before = trimmed.slice(0, lastAt);
    const after = trimmed.slice(lastAt + 1);
    // K1: one mark with one or two digits after it is a decimal even where it is the group mark; three take the region.
    const lone = marks.length === 1;
    const readsAsGroup = lastMark === symbols.group && !(lone && after.length <= 2);

    if (!readsAsGroup) {
        const integer = before.split(symbols.group);
        const integerRead =
            before === '' ||
            (integer.every((chunk) => DIGITS.test(chunk)) &&
                (integer.length === 1 || groupedAsRegion(integer, symbols)));

        // A grouped integer ends with the region's own decimal mark ("1 234.5" is no en-ZA number).
        const groupedOk = integer.length === 1 || lastMark === symbols.decimal;

        return (lastMark === '.' || lastMark === ',') && DIGITS.test(after) && integerRead && groupedOk
            ? { kind: 'number', value: Number(`${integer.join('') || '0'}.${after}`) }
            : REFUSED;
    }

    // Only the group mark is left: an integer, grouped as the region groups.
    const chunks = trimmed.split(symbols.group);

    return chunks.every((chunk) => DIGITS.test(chunk)) && groupedAsRegion(chunks, symbols)
        ? { kind: 'number', value: Number(chunks.join('')) }
        : REFUSED;
}

const FORMATTERS = new Map<string, Intl.NumberFormat>();

/**
 * One formatter per tag and grouping, kept for the same reason as {@link symbolsOf}.
 *
 * @sideEffect Records the formatter for the next caller (the module's per-tag cache).
 */
function formatterOf(tag: string, grouped: boolean): Intl.NumberFormat {
    const key = `${tag}|${String(grouped)}`;
    const known = FORMATTERS.get(key);

    if (known !== undefined) {
        return known;
    }

    const made = new Intl.NumberFormat(tag, { useGrouping: grouped, maximumFractionDigits: 10 });
    FORMATTERS.set(key, made);

    return made;
}

/**
 * Show a stored number in `tag`'s own form, with grouping, for text that is only read ("1,500"). Never for a field the
 * cook edits: use {@link formatEditableNumber}. Same input, same output; reads the per-tag cache.
 *
 * @param value - The stored number.
 * @param tag - The format tag.
 */
export function formatLocaleNumber(value: number, tag: string): string {
    return formatterOf(tag, true).format(value);
}

/**
 * Show a stored number for a field the cook edits: the region's decimal mark and no group mark, enough fraction digits
 * that {@link parseLocaleNumber} reads it back as the same number. A grouped "1,500" would lose a digit to one
 * backspace and read "1,50", which K1 takes as 1.5. Same input, same output; reads the per-tag cache.
 *
 * @param value - The stored number.
 * @param tag - The format tag.
 */
export function formatEditableNumber(value: number, tag: string): string {
    return formatterOf(tag, false).format(value);
}
