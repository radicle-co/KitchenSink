/** Stub. */
import type { FactNumber, UnitSymbol } from './digitMeasures.js';
import type { DigitTime } from './digitTimes.js';
import type { OutputLanguage } from './outputLanguage.js';

interface AmountFact {
    readonly low: FactNumber;
    readonly high: FactNumber;
    readonly unit: UnitSymbol | null;
    readonly ingredient: string | null;
    readonly written: string;
}

interface TemperatureFact {
    readonly low: FactNumber;
    readonly high: FactNumber;
    readonly scale: 'C' | 'F' | null;
    readonly written: string;
}

interface TimeFact {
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

/** Stub. */
export function buildFactsSheet(
    { language, ingredientNames }: FactsSource,
    readTimes: (text: string) => readonly DigitTime[],
): FactsSheet {
    return { language, ingredientNames, steps: readTimes('').length > 0 ? [] : [] };
}
