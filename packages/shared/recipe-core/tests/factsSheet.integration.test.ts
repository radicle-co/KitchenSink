/**
 * The facts sheet through the package's `exports` map, with the real time reader.
 */
import { describe, expect, it } from 'vitest';

import { digitTimesOf } from '@kitchensink/recipe-core/step-writing/digit-times';
import { buildFactsSheet } from '@kitchensink/recipe-core/step-writing/facts-sheet';
import { parseOutputLanguage } from '@kitchensink/recipe-core/step-writing/output-language';

describe('the facts sheet of a recipe', () => {
    it('reads the amounts, temperature, time and names of a step', () => {
        const language = parseOutputLanguage('es');

        if (language === undefined) {
            throw new Error('not a language tag');
        }

        const sheet = buildFactsSheet(
            {
                language,
                ingredientNames: ['harina'],
                steps: ['Mezclar 250 g de harina y hornear a 180 °C durante 1 h 30 min.'],
            },
            digitTimesOf,
        );

        expect(sheet.steps).toEqual([
            {
                amounts: [{ low: 250, high: 250, unit: 'g', ingredient: null, written: '250 g' }],
                temperatures: [{ low: 180, high: 180, scale: 'C', written: '180 °C' }],
                times: [{ lowSeconds: 5400, highSeconds: 5400, written: '1 h 30 min' }],
                ingredients: ['harina'],
            },
        ]);
    });
});
