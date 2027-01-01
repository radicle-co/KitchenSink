/**
 * The facts sheet: what each step of a recipe says in digits, and which ingredient names it holds. Code reads it, so a
 * written step can be held against its source. Each amount, temperature and time keeps the
 * piece of the step's reading copy it came from.
 *
 * An amount is tied to a name only when the name stands straight after it, "of" and "the" apart, and no name before it
 * has it for its own. An untied amount is no fault: the sheet refuses nothing.
 *
 * @pattern Value Object
 */
import { LINE_SPACE, NO_SPACE_WORD } from './characterClasses.js';
import {
    digitMeasuresOf,
    TEMPERATURE_SCALES,
    type DigitMeasure,
    type FactNumber,
    type UnitSymbol,
} from './digitMeasures.js';
import type { DigitTime } from './digitTimes.js';
import { nameFinder, type NameFound } from './namesInText.js';
import type { OutputLanguage } from './outputLanguage.js';
import { readingCopyOf } from './readingCopy.js';

export interface AmountFact {
    readonly low: FactNumber;
    readonly high: FactNumber;
    readonly unit: UnitSymbol | null;
    /** Null when the amount ties to no name. */
    readonly ingredient: string | null;
    /** From the reading copy, so not always as the step has it. */
    readonly written: string;
}

export interface TemperatureFact {
    readonly low: FactNumber;
    readonly high: FactNumber;
    /** Null for a bare degree sign. */
    readonly scale: 'C' | 'F' | null;
    readonly written: string;
}

export interface TimeFact {
    readonly lowSeconds: number;
    readonly highSeconds: number;
    readonly written: string;
}

interface StepFacts {
    readonly amounts: readonly AmountFact[];
    readonly temperatures: readonly TemperatureFact[];
    readonly times: readonly TimeFact[];
    readonly ingredients: readonly string[];
}

/** The facts of a recipe's steps, one entry for each step in order. */
export interface FactsSheet {
    readonly language: OutputLanguage;
    readonly ingredientNames: readonly string[];
    readonly steps: readonly StepFacts[];
}

/** What a sheet is built from. */
interface FactsSource {
    readonly language: OutputLanguage;
    readonly ingredientNames: readonly string[];
    readonly steps: readonly string[];
}

/** Reads the times of a text, in reading order. */
export type TimeReader = (text: string) => readonly DigitTime[];

/** What may stand between an amount and the name it is tied to. */
const TIE_GAP_SOURCE = `${LINE_SPACE}*(?:of${LINE_SPACE}+(?:the${LINE_SPACE}+)?)?`;

/**
 * What may stand between a name and an amount that is the name's own, as Japanese and Chinese write it ("塩大さじ1"):
 * nothing, or a word of a script without spaces, with at most one space on each side.
 */
const OWN_AMOUNT_GAP = new RegExp(`^ ?(?:${NO_SPACE_WORD} ?)?$`, 'u');

/** The name straight after `measure`, or `undefined`. Pure. */
function nameAfter(
    copy: string,
    measure: DigitMeasure,
    startingAt: ReadonlyMap<number, NameFound>,
): NameFound | undefined {
    const end = measure.at + measure.length;
    // Made here: a sticky pattern keeps its place in itself.
    const gap = new RegExp(TIE_GAP_SOURCE, 'iuy');
    gap.lastIndex = end;

    return startingAt.get(end + (gap.exec(copy)?.[0].length ?? 0));
}

/**
 * The name each amount ties to. An amount ties to the name straight after it, unless the nearest name before it has it
 * for its own: a name already tied to the amount before has its amount. Stateful: make one per step, and ask once
 * per amount, in reading order.
 */
function makeTie(copy: string, found: readonly NameFound[]): (measure: DigitMeasure) => string | null {
    const startingAt = new Map(found.map((hit) => [hit.at, hit]));
    const tied = new Set<NameFound>();
    let passed = 0;
    let nearest: NameFound | undefined;

    return (measure) => {
        let hit = found.at(passed);

        while (hit !== undefined && hit.at + hit.length <= measure.at) {
            nearest = hit;
            passed += 1;
            hit = found.at(passed);
        }

        const owner = nearest;
        // A name can own only the first amount after it: each later gap holds a digit. So it is asked once.
        nearest = undefined;

        if (
            owner !== undefined &&
            !tied.has(owner) &&
            OWN_AMOUNT_GAP.test(copy.slice(owner.at + owner.length, measure.at))
        ) {
            return null;
        }

        const after = nameAfter(copy, measure, startingAt);

        if (after === undefined) {
            return null;
        }

        tied.add(after);

        return after.name;
    };
}

/**
 * Build the sheet of a recipe.
 *
 * @param source - The steps, the names of the ingredient lines and the language of both.
 * @param readTimes - The time reader, which answers in reading order. A number inside a time it answers is no
 *     amount and no temperature.
 * @returns One entry for each step, in order. The names are kept as they were given. Pure when `readTimes` is.
 */
export function buildFactsSheet({ language, ingredientNames, steps }: FactsSource, readTimes: TimeReader): FactsSheet {
    const findNames = nameFinder(ingredientNames, language);

    const factsOf = (step: string): StepFacts => {
        const copy = readingCopyOf(step);
        const written = ({ at, length }: { at: number; length: number }): string => copy.slice(at, at + length);
        const times = readTimes(copy);
        const found = findNames(copy);
        const tiedName = makeTie(copy, found);
        const amounts: AmountFact[] = [];
        const temperatures: TemperatureFact[] = [];
        // Times and measures are both in reading order, so one pass over the times is enough.
        let next = 0;

        for (const measure of digitMeasuresOf(copy)) {
            const end = measure.at + measure.length;
            let time = times.at(next);

            while (time !== undefined && time.at + time.length < end) {
                next += 1;
                time = times.at(next);
            }

            if (time !== undefined && measure.at >= time.at) {
                continue;
            }

            const { low, high, unit } = measure;
            const scale = TEMPERATURE_SCALES.get(unit);

            if (scale === undefined) {
                const ingredient = tiedName(measure);
                amounts.push({ low, high, unit, ingredient, written: written(measure) });
            } else {
                temperatures.push({ low, high, scale, written: written(measure) });
            }
        }

        return {
            amounts,
            temperatures,
            times: times.map((time) => ({
                lowSeconds: time.lowSeconds,
                highSeconds: time.highSeconds,
                written: written(time),
            })),
            ingredients: found.map((hit) => hit.name),
        };
    };

    return { language, ingredientNames, steps: steps.map(factsOf) };
}
