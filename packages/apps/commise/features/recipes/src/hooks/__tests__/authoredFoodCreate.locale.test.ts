/**
 * The authored food's nutrition fields read each figure as the format tag's region writes a number (R2-KTD11, the
 * signed table): one parser, `parseLocaleNumber`. The stored value is locale-neutral.
 */
import { describe, expect, it } from 'vitest';

import { validateAuthoredFoodDraft, type AuthoredFoodDraft } from '../authoredFoodCreate.model.js';

const draft = (overrides: Partial<AuthoredFoodDraft>): AuthoredFoodDraft => ({
    name: 'Grandma Blend',
    calories: '100',
    proteinG: '10',
    carbsG: '20',
    fatG: '5',
    ...overrides,
});

const caloriesOf = (text: string, tag: string): unknown => {
    const result = validateAuthoredFoodDraft(draft({ calories: text }), tag);

    return result.ok ? result.value.macros.calories : result.fieldErrors['calories'];
};

describe('validateAuthoredFoodDraft by format tag', () => {
    it.each([
        ['1,5', 'en-US', 1.5],
        ['1.5', 'en-DE', 1.5],
        // A figure over the published bound is "out_of_range": the text was read, the number is just too large.
        ['1.234,5', 'en-DE', 'out_of_range'],
        ['1,234.5', 'en-DE', 'not_a_number'],
        ['1.234', 'en-DE', 'out_of_range'],
        ['1,234', 'en-DE', 1.234],
        ['1,234', 'en-US', 'out_of_range'],
        ['1.234,5', 'en-US', 'not_a_number'],
        ['1 234,5', 'en-ZA', 'out_of_range'],
        ['1,23,456.5', 'en-IN', 'out_of_range'],
        ['12,5', 'en-DE', 12.5],
        ['12.5', 'en-DE', 12.5],
        ['1 5,5', 'en-ZA', 'not_a_number'],
        ['lots', 'en-DE', 'not_a_number'],
        ['', 'en-DE', 'required'],
    ] as const)('reads calories %j under %s as %s', (text, tag, expected) => {
        expect(caloriesOf(text, tag)).toBe(expected);
    });

    it('still bounds a negative figure as out of range, not as unreadable', () => {
        expect(caloriesOf('-5', 'en-DE')).toBe('out_of_range');
    });
});
