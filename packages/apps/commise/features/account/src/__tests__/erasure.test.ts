/**
 * Unit tests for the pure account-ERASURE domain logic (CR-002 / U4b) — the single authority the web and
 * mobile erasure UIs both read. Covers the confirmation-phrase gate (mirrors the server's `trim()`-then-
 * exact-match, adversarially) and each recipe's one place in the erasure.
 */
import { describe, expect, it } from 'vitest';
import { RecipeStatus, RecipeVisibility } from '@kitchensink/recipe-core';

import {
    ACCOUNT_ERASURE_CONFIRMATION_PHRASE,
    confirmsErasurePhrase,
    erasureListsOf,
    erasurePlaceOf,
} from '../erasure.js';

describe('ACCOUNT_ERASURE_CONFIRMATION_PHRASE', () => {
    it('is the exact literal the recipe service validates against', () => {
        // Pinned to the server's `ErasureRequestDto.ACCOUNT_ERASURE_CONFIRMATION_PHRASE`; drift 400s erasure.
        expect(ACCOUNT_ERASURE_CONFIRMATION_PHRASE).toBe('ERASE MY DATA');
    });
});

describe('confirmsErasurePhrase', () => {
    it('accepts the exact phrase', () => {
        expect(confirmsErasurePhrase('ERASE MY DATA')).toBe(true);
    });

    it('accepts the phrase with surrounding whitespace (mirrors the server trim)', () => {
        expect(confirmsErasurePhrase('  ERASE MY DATA  ')).toBe(true);
        expect(confirmsErasurePhrase('\tERASE MY DATA\n')).toBe(true);
    });

    it('rejects the empty string', () => {
        expect(confirmsErasurePhrase('')).toBe(false);
        expect(confirmsErasurePhrase('   ')).toBe(false);
    });

    it('rejects a case mismatch (case-sensitive, like the server)', () => {
        expect(confirmsErasurePhrase('erase my data')).toBe(false);
        expect(confirmsErasurePhrase('Erase My Data')).toBe(false);
    });

    it('rejects altered inner whitespace or partial phrases', () => {
        expect(confirmsErasurePhrase('ERASE  MY  DATA')).toBe(false);
        expect(confirmsErasurePhrase('ERASE MY DAT')).toBe(false);
        expect(confirmsErasurePhrase('ERASE MY DATA NOW')).toBe(false);
    });
});

describe('erasurePlaceOf: the one place of each recipe in the erasure', () => {
    const { PRIVATE, PUBLIC } = RecipeVisibility;
    const { DRAFT, PUBLISHED } = RecipeStatus;
    const stays = { kind: 'stays' };
    const offered = { kind: 'offered' };
    const hidden = { kind: 'deleted', reason: 'hidden' };
    const privateFood = { kind: 'deleted', reason: 'privateFood' };

    it.each([
        ['public and published', { visibility: PUBLIC, status: PUBLISHED }, stays],
        [
            'public and published with a private food',
            { visibility: PUBLIC, status: PUBLISHED, holdsPrivateFood: true },
            stays,
        ],
        ['private and published', { visibility: PRIVATE, status: PUBLISHED }, offered],
        ['public draft', { visibility: PUBLIC, status: DRAFT }, offered],
        ['private draft', { visibility: PRIVATE, status: DRAFT }, offered],
        ['private with no private food', { visibility: PRIVATE, status: PUBLISHED, holdsPrivateFood: false }, offered],
        [
            'private with a private food',
            { visibility: PRIVATE, status: PUBLISHED, holdsPrivateFood: true },
            privateFood,
        ],
        [
            'private draft with a private food',
            { visibility: PRIVATE, status: DRAFT, holdsPrivateFood: true },
            privateFood,
        ],
        ['public and published, Hidden', { visibility: PUBLIC, status: PUBLISHED, hiddenReason: 'source' }, hidden],
        ['public draft, Hidden', { visibility: PUBLIC, status: DRAFT, hiddenReason: 'source' }, hidden],
        [
            'Hidden for a reason this app does not know',
            { visibility: PUBLIC, status: PUBLISHED, hiddenReason: 'aNewWord' },
            hidden,
        ],
        [
            'Hidden with a private food',
            { visibility: PUBLIC, status: PUBLISHED, hiddenReason: 'source', holdsPrivateFood: true },
            hidden,
        ],
    ])('%s', (_name, recipe, place) => {
        expect(erasurePlaceOf(recipe)).toEqual(place);
    });
});

describe('erasureListsOf: the offered recipes, and the deleted ones by reason', () => {
    const owned = { visibility: RecipeVisibility.PRIVATE, status: RecipeStatus.PUBLISHED };
    const open = { visibility: RecipeVisibility.PUBLIC, status: RecipeStatus.PUBLISHED };

    it('keeps the input order inside each list, and puts the Hidden group first', () => {
        const food = { id: 'a', ...owned, holdsPrivateFood: true };
        const kept = { id: 'b', ...owned };
        const stays = { id: 'c', ...open };
        const hidden = { id: 'd', ...open, hiddenReason: 'source' };
        const secondFood = { id: 'e', ...owned, holdsPrivateFood: true };
        const secondKept = { id: 'f', ...owned };

        expect(erasureListsOf([food, kept, stays, hidden, secondFood, secondKept])).toEqual({
            offered: [kept, secondKept],
            deleted: [
                { reason: 'hidden', recipes: [hidden] },
                { reason: 'privateFood', recipes: [food, secondFood] },
            ],
        });
    });

    it('has no group for a reason that no recipe has', () => {
        expect(erasureListsOf([{ id: 'c', ...open }])).toEqual({ offered: [], deleted: [] });
    });
});
