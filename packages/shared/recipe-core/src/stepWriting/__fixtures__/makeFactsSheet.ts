import { digitTimesOf } from '../digitTimes.js';
import { buildFactsSheet, type FactsSheet } from '../factsSheet.js';

import { makeOutputLanguage } from './makeOutputLanguage.js';

/** The sheet of some steps, read by the real time reader. */
export function makeFactsSheet(
    steps: readonly string[],
    ingredientNames: readonly string[] = [],
    tag = 'en',
): FactsSheet {
    return buildFactsSheet({ language: makeOutputLanguage(tag), ingredientNames, steps }, digitTimesOf);
}
