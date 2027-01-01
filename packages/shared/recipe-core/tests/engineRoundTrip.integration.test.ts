/**
 * The engine's modules through the package's `exports` map, with the real platform data and a writer that is a stub.
 */
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { languageProfile } from '@kitchensink/recipe-core/step-writing/language-profile';
import { decideLanguage } from '@kitchensink/recipe-core/step-writing/language-vote';
import { parseOutputLanguage } from '@kitchensink/recipe-core/step-writing/output-language';
import { digitTimesOf } from '@kitchensink/recipe-core/step-writing/digit-times';
import { buildFactsSheet, type FactsSheet } from '@kitchensink/recipe-core/step-writing/facts-sheet';
import { sentenceDetector } from '@kitchensink/recipe-core/step-writing/sentence-detector';
import { parseStepAnswer, type StepAnswer } from '@kitchensink/recipe-core/step-writing/step-answer';
import { buildStepPrompt, type StepPrompt } from '@kitchensink/recipe-core/step-writing/step-prompt';
import { rewriteSteps } from '@kitchensink/recipe-core/step-writing/rewrite-steps';

/** A writer that answers with the text it was given to say. */
const stubWriter = (...steps: readonly string[]): string =>
    JSON.stringify({ steps: steps.map((text, index) => ({ text, covers: [index] })) });

describe('the answer of a stub writer through the answer reader', () => {
    it('is read in Spanish and in Japanese', () => {
        for (const steps of [
            ['Hierve el agua.', 'Añade 5 g de sal.'],
            ['水を沸かします。', '塩を5g加えます。'],
        ]) {
            const read: StepAnswer = parseStepAnswer(stubWriter(...steps), steps.length);

            expect(read).toEqual({ ok: true, steps: steps.map((text, index) => ({ text, covers: [index] })) });
        }
    });

    it('is refused when a step names a site', () => {
        expect(parseStepAnswer(stubWriter('詳細は料理.comを見て'), 1)).toEqual({ ok: false, refused: 'unsafeText' });
    });
});

describe('a language profile from the platform', () => {
    it.each([
        ['es', 'Latn', 'Hierve el agua. Añade sal.'],
        ['ja', 'Jpan', '水を沸かします。塩を加えます。'],
    ])('cuts two sentences of %s, written in %s', (tag, script, text) => {
        const language = parseOutputLanguage(tag);
        const profile = language === undefined ? undefined : languageProfile(language);

        expect(profile?.script).toBe(script);
        expect(profile?.sentencesOf(text)).toHaveLength(2);
    });
});

describe('a recipe through the sheet, the prompt, a stub writer and the answer reader', () => {
    // An imported recipe holds more than its steps and names. The engine takes those two only.
    const recipe = {
        sourceUrl: 'https://sentinel-address.example/cake',
        statement: 'sentinel-statement',
        title: 'sentinel-title',
        note: 'sentinel-note',
        headnote: 'sentinel-headnote',
        ingredientNames: ['flour', 'butter'],
        steps: ['Sift 250 g flour.', 'Bake at 180 °C for 25 min.'],
    };
    const language = parseOutputLanguage('en');

    if (language === undefined) {
        throw new Error('not a language tag');
    }

    const sheetOf = (steps: readonly string[]): FactsSheet =>
        buildFactsSheet({ ...recipe, language, steps }, digitTimesOf);
    const promptOf = (): StepPrompt => buildStepPrompt(sheetOf(recipe.steps), recipe.steps);

    it('sends none of the rest of the recipe, and the same bytes on a retry', () => {
        const prompt = promptOf();

        expect(prompt.systemPrompt + prompt.userMessage).not.toContain('sentinel');
        expect(promptOf()).toEqual(prompt);
    });

    it('reads the answer of a writer that got the prompt', () => {
        const write = ({ userMessage }: StepPrompt): string => {
            const body = userMessage.slice('<recipe>'.length, -'</recipe>'.length);
            const { steps } = z.object({ steps: z.array(z.string()) }).parse(JSON.parse(body) as unknown);

            return stubWriter(...steps);
        };

        expect(parseStepAnswer(write(promptOf()), recipe.steps.length)).toEqual({
            ok: true,
            steps: recipe.steps.map((text, index) => ({ text, covers: [index] })),
        });
    });

    it('goes through the one call, which sends the writer none of the rest and the same prompt on a retry', async () => {
        const sent: StepPrompt[] = [];
        const written = ['Put 250 g flour through a sieve.', 'Give it 25 min in an oven at 180 °C.'];
        const call = () =>
            rewriteSteps({
                sheet: sheetOf(recipe.steps),
                sourceSteps: recipe.steps,
                readTimes: digitTimesOf,
                writer: (prompt) => {
                    sent.push(prompt);

                    return Promise.resolve(stubWriter(...written));
                },
                wording: () => 'passes',
            });
        const expected = { kind: 'ok', steps: written.map((text, index) => ({ text, covers: [index] })) };

        await expect(call()).resolves.toEqual(expected);
        await expect(call()).resolves.toEqual(expected);
        expect(sent).toEqual([promptOf(), promptOf()]);
        expect(JSON.stringify(sent)).not.toContain('sentinel');
    });

    // The reason for the prompt's sentence on ties: both sentences obey every other rule.
    it.each([
        ['Sift 250 g flour.', 'flour'],
        ['Sift the flour (250 g).', null],
    ])('ties the amount of "%s" to %s', (written, ingredient) => {
        expect(sheetOf([written]).steps.at(0)?.amounts).toMatchObject([{ written: '250 g', ingredient }]);
    });
});

describe('the language of a recipe with the real detector', () => {
    it('is Spanish for Spanish steps on a page that says English', () => {
        const steps = ['Hierve el agua en una olla grande.', 'Añade la pasta y cuece durante diez minutos.'];

        expect(decideLanguage({ steps, ingredientNames: ['pasta'], pageLanguage: 'en' }, sentenceDetector)).toBe('es');
    });
});
