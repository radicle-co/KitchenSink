/**
 * The fact check through the package's `exports` map, with the real time reader and a sheet that was stored as JSON.
 */
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { digitTimesOf } from '@kitchensink/recipe-core/step-writing/digit-times';
import { factCheck } from '@kitchensink/recipe-core/step-writing/fact-check';
import { buildFactsSheet, type FactsSheet } from '@kitchensink/recipe-core/step-writing/facts-sheet';
import { parseOutputLanguage } from '@kitchensink/recipe-core/step-writing/output-language';
import { rewriteSteps } from '@kitchensink/recipe-core/step-writing/rewrite-steps';
import { sentenceDetector } from '@kitchensink/recipe-core/step-writing/sentence-detector';

const language = parseOutputLanguage('en');

if (language === undefined) {
    throw new Error('not a language tag');
}

const built = buildFactsSheet(
    {
        language,
        ingredientNames: ['flour', 'sugar'],
        steps: ['Mix 250 g flour and 100 g sugar.', 'Bake at 180 °C for 25 min.'],
    },
    digitTimesOf,
);
// The symbols are the ones these steps hold.
const storedSchema = z.strictObject({
    language: z.literal('en'),
    ingredientNames: z.array(z.string()),
    steps: z.array(
        z.strictObject({
            amounts: z.array(
                z.strictObject({
                    low: z.number(),
                    high: z.number(),
                    unit: z.literal('g'),
                    ingredient: z.string().nullable(),
                    written: z.string(),
                }),
            ),
            temperatures: z.array(
                z.strictObject({
                    low: z.number(),
                    high: z.number(),
                    scale: z.literal('C'),
                    written: z.string(),
                }),
            ),
            times: z.array(z.strictObject({ lowSeconds: z.number(), highSeconds: z.number(), written: z.string() })),
            ingredients: z.array(z.string()),
        }),
    ),
});
const stored: FactsSheet = { ...storedSchema.parse(JSON.parse(JSON.stringify(built))), language };

describe('the fact check of written steps', () => {
    it('passes the same facts in other words', () => {
        const result = ['Combine 250 g flour with 100 g sugar and give it 25 min at 180 °C.'];

        expect(factCheck(stored, result, digitTimesOf)).toEqual({ kind: 'faithful', stepCountInRange: true });
    });

    it('names a changed time as one lost and one added', () => {
        const result = ['Mix 250 g flour and 100 g sugar.', 'Bake at 180 °C for 35 min.'];

        expect(factCheck(stored, result, digitTimesOf)).toEqual({
            kind: 'differs',
            stepCountInRange: true,
            missing: [{ kind: 'time', stepIndex: 1, fact: { lowSeconds: 1500, highSeconds: 1500, written: '25 min' } }],
            added: [{ kind: 'time', stepIndex: 1, fact: { lowSeconds: 2100, highSeconds: 2100, written: '35 min' } }],
        });
    });

    it('lets the engine call take the stored sheet as the sheet of its steps', async () => {
        const sourceSteps = ['Mix 250 g flour and 100 g sugar.', 'Bake at 180 °C for 25 min.'];
        const answer = JSON.stringify({ steps: sourceSteps.map((text, index) => ({ text, covers: [index] })) });

        await expect(
            rewriteSteps({
                sheet: stored,
                sourceSteps,
                readTimes: digitTimesOf,
                writer: () => Promise.resolve(answer),
                wording: () => 'passes',
                detector: sentenceDetector,
            }),
        ).resolves.toMatchObject({ kind: 'ok' });
    });
});
