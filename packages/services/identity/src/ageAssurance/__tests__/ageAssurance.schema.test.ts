import { describe, expect, it } from 'vitest';

import { AGE_REQUEST, LONGEST_LOCALE, REFUSED_AGE_REQUESTS } from '../../../tests/support/ageAssuranceRequests.js';
import { ageAssuranceSchema, recordAgeAssuranceRequestSchema } from '../ageAssurance.schema.js';

describe('recordAgeAssuranceRequestSchema', () => {
    it.each(['de', 'es-419', 'zh-Hant-TW', LONGEST_LOCALE])('takes the language %s', (locale) => {
        expect(recordAgeAssuranceRequestSchema.parse({ ...AGE_REQUEST, locale })).toEqual({ ...AGE_REQUEST, locale });
    });

    it.each(REFUSED_AGE_REQUESTS)('refuses %s', (_label, change) => {
        expect(recordAgeAssuranceRequestSchema.safeParse({ ...AGE_REQUEST, ...change }).success).toBe(false);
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
