/**
 * Which language the alarm may quote a step line in. Mutation lens: gating on the requested locale instead of the served
 * one, keeping the region in the subtag, or letting a language outside the catalog through each fail a row here.
 */
import type { LocalizedMessages } from '@commise/i18n';
import { describe, expect, it } from 'vitest';

import { quoteLanguageOf } from '../quoteLanguage.js';

const own: LocalizedMessages<{ readonly word: string }> = {
    en: { word: 'word' },
    'fr-FR': { word: 'mot' },
    'EN-US': { word: 'word' },
};

describe('quoteLanguageOf', () => {
    it('quotes in English when a region of English is served the English set', () => {
        expect(quoteLanguageOf(own, 'en-GB')).toBe('en');
        expect(quoteLanguageOf(own, 'en')).toBe('en');
    });

    it('quotes when the requested locale falls back to the English copy', () => {
        expect(quoteLanguageOf(own, 'de-DE')).toBe('en');
        expect(quoteLanguageOf(own, 'en-XA')).toBe('en');
    });

    it('gives none for a locale served in its own, non-catalog language', () => {
        expect(quoteLanguageOf(own, 'fr-FR')).toBeUndefined();
    });

    it('reads the language subtag in any case', () => {
        expect(quoteLanguageOf(own, 'EN-US')).toBe('en');
    });
});
