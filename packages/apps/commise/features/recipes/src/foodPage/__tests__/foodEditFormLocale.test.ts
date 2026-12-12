/**
 * The food edit form opens on the food's figures in the format tag's own form, so what the cook sees is what saves.
 */
import { describe, expect, it } from 'vitest';

import { parseLocaleNumber } from '@kitchensink/recipe-core/locales/locale-number';

import { makeFiguresState, makeFood, makeOwnState } from '../__fixtures__/foodPageFixtures.js';
import { editDraftOf } from '../foodEditForm.js';
import { validateAuthoredFoodDraft } from '../../hooks/authoredFoodCreate.model.js';

describe('editDraftOf by format tag', () => {
    it('shows a fractional figure as the region writes it, and it reads back as the same figure', () => {
        const own = makeOwnState('private', { request: undefined });
        const state = {
            ...own,
            food: makeFood({
                publicationState: 'private',
                authoredMacros: { calories: 120.5, proteinG: 3, carbsG: 12.25, fatG: 5 },
            }),
        };

        const german = editDraftOf(state, 'en-DE');

        expect(german).toMatchObject({ calories: '120,5', carbsG: '12,25' });
        expect(editDraftOf(state, 'en-US')).toMatchObject({ calories: '120.5', carbsG: '12.25' });

        const saved = validateAuthoredFoodDraft(german, 'en-DE');

        expect(saved.ok && saved.value.macros).toMatchObject({ calories: 120.5, carbsG: 12.25 });
        expect(parseLocaleNumber(german.calories, 'en-DE')).toEqual({ kind: 'number', value: 120.5 });
    });

    it('shows an edit field with no group mark, so one backspace never changes the order of magnitude', () => {
        const own = makeOwnState('private', { request: undefined });
        const state = {
            ...own,
            food: makeFood({
                publicationState: 'private',
                authoredMacros: { calories: 1234, proteinG: 3, carbsG: 12.25, fatG: 5 },
            }),
        };

        expect(editDraftOf(state, 'en-US').calories).toBe('1234');
        expect(editDraftOf(state, 'en-DE').calories).toBe('1234');
        expect(parseLocaleNumber(editDraftOf(state, 'en-US').calories.slice(0, -1), 'en-US')).toEqual({
            kind: 'number',
            value: 123,
        });
    });

    it('opens a figure the food does not have as an empty field, never "NaN"', () => {
        expect(editDraftOf(makeFiguresState(), 'en-DE')).toMatchObject({ calories: '', proteinG: '', fatG: '' });
    });
});
