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

/** What a fact is: the one list of the kinds and of what each holds. */
export type Fact =
    | { readonly kind: 'amount'; readonly fact: AmountFact }
    | { readonly kind: 'temperature'; readonly fact: TemperatureFact }
    | { readonly kind: 'time'; readonly fact: TimeFact }
    | { readonly kind: 'ingredient'; readonly fact: string };

/** A fact and where it stands in the reading copy. */
type ReadFact = { readonly at: number; readonly length: number } & Fact;

/** The reading copy of one step and its facts: amounts and temperatures, then times, then names, each in reading order. */
interface ReadStep {
    readonly copy: string;
    readonly facts: readonly ReadFact[];
}

/**
 * The one reader of a step's facts. The sheet is built on it, and so is whatever shows where a fact stands.
 *
 * @param source - The names of the ingredient lines and the language.
 * @param readTimes - The time reader, which answers in reading order. A number inside a time it answers is no
 *     amount and no temperature.
 * @returns The reader of one step. Pure when `readTimes` is.
 */
export function stepReader(
    { language, ingredientNames }: Omit<FactsSource, 'steps'>,
    readTimes: TimeReader,
): (step: string) => ReadStep {
    const findNames = nameFinder(ingredientNames, language);

    return (step) => {
        const copy = readingCopyOf(step);
        const written = ({ at, length }: { at: number; length: number }): string => copy.slice(at, at + length);
        const times = readTimes(copy);
        const found = findNames(copy);
        const tiedName = makeTie(copy, found);
        const measures: ReadFact[] = [];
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

            const { at, length, low, high, unit } = measure;
            const scale = TEMPERATURE_SCALES.get(unit);

            if (scale === undefined) {
                const fact = { low, high, unit, ingredient: tiedName(measure), written: written(measure) };
                measures.push({ at, length, kind: 'amount', fact });
            } else {
                const fact = { low, high, scale, written: written(measure) };
                measures.push({ at, length, kind: 'temperature', fact });
            }
        }

        return {
            copy,
            facts: [
                ...measures,
                ...times.map((time): ReadFact => {
                    const { at, length, lowSeconds, highSeconds } = time;

                    return { at, length, kind: 'time', fact: { lowSeconds, highSeconds, written: written(time) } };
                }),
                ...found.map(({ at, length, name }): ReadFact => ({ at, length, kind: 'ingredient', fact: name })),
            ],
        };
    };
}

/**
 * Build the sheet of a recipe.
 *
 * @param source - The steps, the names of the ingredient lines and the language of both.
 * @param readTimes - As {@link stepReader} takes it.
 * @returns One entry for each step, in order. The names are kept as they were given. Pure when `readTimes` is.
 */
export function buildFactsSheet({ language, ingredientNames, steps }: FactsSource, readTimes: TimeReader): FactsSheet {
    const read = stepReader({ language, ingredientNames }, readTimes);

    const factsOf = (step: string): StepFacts => {
        const amounts: AmountFact[] = [];
        const temperatures: TemperatureFact[] = [];
        const times: TimeFact[] = [];
        const ingredients: string[] = [];

        for (const hit of read(step).facts) {
            switch (hit.kind) {
                case 'amount':
                    amounts.push(hit.fact);
                    break;
                case 'temperature':
                    temperatures.push(hit.fact);
                    break;
                case 'time':
                    times.push(hit.fact);
                    break;
                case 'ingredient':
                    ingredients.push(hit.fact);
                    break;
                default:
                    // A new kind has to get its list here, or this does not compile.
                    throw new Error(`unreachable fact kind: ${String(hit satisfies never)}`);
            }
        }

        return { amounts, temperatures, times, ingredients };
    };

    return { language, ingredientNames, steps: steps.map(factsOf) };
}
