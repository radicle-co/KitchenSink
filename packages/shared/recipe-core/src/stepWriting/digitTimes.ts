/**
 * The times of a step that are written in digits with h, min or s, in every language. A time in words is not read.
 * Numbers and symbols come from `digitMeasuresOf`; this module only joins them.
 *
 * Known limits: "1h30-2h" and "1:30 h" are not read as one time.
 *
 * @pattern Parser
 */
import { LINE_SPACE } from './characterClasses.js';
import { digitMeasuresOf, type DigitMeasure, type UnitSymbol } from './digitMeasures.js';

/** One time of a text, at its place. */
export interface DigitTime {
    readonly at: number;
    readonly length: number;
    readonly lowSeconds: number;
    readonly highSeconds: number;
}

const SECONDS: ReadonlyMap<UnitSymbol | null, number> = new Map<UnitSymbol | null, number>([
    ['h', 3_600],
    ['min', 60],
    ['s', 1],
]);

/** What may stand between the parts of one time. */
const ONE_LINE_GAP = new RegExp(`^${LINE_SPACE}*$`, 'u');

/** A measure as a time, with the size of its unit. A number kept as written is never a time. Pure. */
function timeOf({ at, length, low, high, unit }: DigitMeasure): (DigitTime & { scale: number }) | undefined {
    const scale = SECONDS.get(unit);

    if (scale === undefined || typeof low !== 'number' || typeof high !== 'number') {
        return undefined;
    }

    // Rounded, because 4.1 × 60 is not 246 in binary.
    const seconds = (value: number): number => Math.round(value * scale * 1_000) / 1_000;

    return { at, length, scale, lowSeconds: seconds(low), highSeconds: seconds(high) };
}

/**
 * The times of `text`. Measures that stand side by side in falling order are one time ("1 h 30 min"), lows together
 * and highs together.
 *
 * @param text - Any text, in any language.
 * @returns The times in reading order.
 */
export function digitTimesOf(text: string): readonly DigitTime[] {
    const times: (DigitTime & { scale: number })[] = [];

    for (const measure of digitMeasuresOf(text)) {
        const time = timeOf(measure);

        if (time === undefined) {
            continue;
        }

        const previous = times.at(-1);
        const joins =
            previous !== undefined &&
            time.scale < previous.scale &&
            ONE_LINE_GAP.test(text.slice(previous.at + previous.length, time.at));

        if (joins) {
            times.splice(-1, 1, {
                at: previous.at,
                length: time.at + time.length - previous.at,
                scale: time.scale,
                lowSeconds: previous.lowSeconds + time.lowSeconds,
                highSeconds: previous.highSeconds + time.highSeconds,
            });
        } else {
            times.push(time);
        }
    }

    return times.map(({ at, length, lowSeconds, highSeconds }) => ({ at, length, lowSeconds, highSeconds }));
}
