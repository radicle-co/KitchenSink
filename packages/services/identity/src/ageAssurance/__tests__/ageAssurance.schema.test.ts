import { describe, expect, it } from 'vitest';

import { ageAssuranceSchema, recordAgeAssuranceRequestSchema } from '../ageAssurance.schema.js';

/** The longest language tag the rules admit: 35 characters. */
const LONGEST_LOCALE = 'en-abcdefgh-abcdefgh-abcdefgh-abcde';
const request = { floor: 16, wordingVersion: 'ageConfirm.v1', locale: 'de' };

describe('recordAgeAssuranceRequestSchema', () => {
    it.each(['de', 'es-419', 'zh-Hant-TW', LONGEST_LOCALE])('takes the language %s', (locale) => {
        expect(recordAgeAssuranceRequestSchema.parse({ ...request, locale })).toEqual({ ...request, locale });
    });

    it.each([
        ['the floor 13', { floor: 13 }],
        ['the floor 18', { floor: 18 }],
        ['the floor as text', { floor: '16' }],
        ['no floor', { floor: undefined }],
        ['another wording', { wordingVersion: 'ageConfirm.v2' }],
        ['no wording', { wordingVersion: undefined }],
        ['an empty language', { locale: '' }],
        ['a language of one letter', { locale: 'd' }],
        ['a language of 36 characters', { locale: `${LONGEST_LOCALE}f` }],
        ['a language with another sign', { locale: 'de!' }],
        ['a language with a line break', { locale: 'en\n' }],
        ['no language', { locale: undefined }],
        ['a field it does not know', { userId: '01HZZAGEUSERB0000000000000' }],
    ])('refuses %s', (_label, change) => {
        expect(recordAgeAssuranceRequestSchema.safeParse({ ...request, ...change }).success).toBe(false);
    });
});

describe('ageAssuranceSchema', () => {
    it.each([16, 13, null])('carries the floor on record as it is: %s', (floorMet) => {
        expect(ageAssuranceSchema.parse({ floorMet })).toEqual({ floorMet });
    });

    it.each([16.5, '16', undefined])('refuses the floor %s', (floorMet) => {
        expect(ageAssuranceSchema.safeParse({ floorMet }).success).toBe(false);
    });
});
