/**
 * The engine's modules through the package's `exports` map, with the real platform data and a writer that is a stub.
 */
import { describe, expect, it } from 'vitest';

import { languageProfile } from '@kitchensink/recipe-core/step-writing/language-profile';
import { decideLanguage } from '@kitchensink/recipe-core/step-writing/language-vote';
import { parseOutputLanguage } from '@kitchensink/recipe-core/step-writing/output-language';
import { sentenceDetector } from '@kitchensink/recipe-core/step-writing/sentence-detector';
import { parseStepAnswer, type StepAnswer } from '@kitchensink/recipe-core/step-writing/step-answer';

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

describe('the language of a recipe with the real detector', () => {
    it('is Spanish for Spanish steps on a page that says English', () => {
        const steps = ['Hierve el agua en una olla grande.', 'Añade la pasta y cuece durante diez minutos.'];

        expect(decideLanguage({ steps, ingredientNames: ['pasta'], pageLanguage: 'en' }, sentenceDetector)).toBe('es');
    });
});
