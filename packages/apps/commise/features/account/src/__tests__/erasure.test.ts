/**
 * Unit tests for the pure account-ERASURE domain logic (CR-002 / U4b) — the single authority the web and
 * mobile erasure UIs both read. Covers the confirmation-phrase gate (mirrors the server's `trim()`-then-
 * exact-match, adversarially) and each recipe's one place in the erasure.
 */
import { describe, expect, it } from 'vitest';
import { RecipeStatus, RecipeVisibility, recipeSchema } from '@kitchensink/recipe-core';

import {
    ACCOUNT_ERASURE_CONFIRMATION_PHRASE,
    confirmsErasurePhrase,
    erasureGroupsShown,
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

describe('erasurePlaceOf: the service says why a recipe cannot stay public', () => {
    const { PRIVATE, PUBLIC } = RecipeVisibility;
    const { DRAFT, PUBLISHED } = RecipeStatus;
    const owned = { visibility: PRIVATE, status: PUBLISHED };
    const deleted = (reason: string) => ({ kind: 'deleted', reason });

    it.each([
        [
            'a word beside the private-food flag',
            { visibility: PRIVATE, status: DRAFT, holdsPrivateFood: true, notKeepableReason: 'statementMissing' },
            deleted('unsaid'),
        ],
        ['another person', { ...owned, notKeepableReason: 'fromPerson' }, deleted('fromPerson')],
        ['a source', { ...owned, notKeepableReason: 'source' }, deleted('source')],
        ['a private food', { ...owned, notKeepableReason: 'privateFood' }, deleted('privateFood')],
        ['held for its wording', { ...owned, notKeepableReason: 'tooClose' }, deleted('other')],
        ['a word this app does not know', { ...owned, notKeepableReason: 'futureWord' }, deleted('other')],
        ['a word that is a name of every object', { ...owned, notKeepableReason: 'constructor' }, deleted('other')],
        [
            'no statement, private and published',
            { ...owned, notKeepableReason: 'statementMissing' },
            deleted('unsaidFixable'),
        ],
        [
            'no statement, private draft',
            { visibility: PRIVATE, status: DRAFT, notKeepableReason: 'statementMissing' },
            deleted('unsaid'),
        ],
        [
            'no statement, public draft',
            { visibility: PUBLIC, status: DRAFT, notKeepableReason: 'statementMissing' },
            deleted('unsaid'),
        ],
        [
            'a word on a public, published recipe',
            { visibility: PUBLIC, status: PUBLISHED, notKeepableReason: 'source' },
            deleted('source'),
        ],
        [
            'Hidden is asked before the word',
            { ...owned, hiddenReason: 'source', notKeepableReason: 'fromPerson' },
            deleted('hidden'),
        ],
        [
            'no word, and a private food (an older service)',
            { ...owned, holdsPrivateFood: true },
            deleted('privateFood'),
        ],
    ])('%s', (_name, recipe, place) => {
        expect(erasurePlaceOf(recipe)).toEqual(place);
    });

    it('keeps an unknown word through the schema the client reads with', () => {
        const read = recipeSchema.shape.notKeepableReason.parse('futureWord');

        expect(erasurePlaceOf({ ...owned, ...(read === undefined ? {} : { notKeepableReason: read }) })).toEqual(
            deleted('other'),
        );
    });
});

describe('erasureListsOf: nothing of the private recipes can be kept', () => {
    const owned = { visibility: RecipeVisibility.PRIVATE, status: RecipeStatus.PUBLISHED };
    const hiddenPublic = {
        visibility: RecipeVisibility.PUBLIC,
        status: RecipeStatus.PUBLISHED,
        hiddenReason: 'source',
    };

    it('says so when nothing is offered and a private recipe is deleted', () => {
        expect(erasureListsOf([{ ...owned, notKeepableReason: 'source' }]).noneKeepable).toBe(true);
    });

    it.each([RecipeVisibility.PUBLIC, RecipeVisibility.PRIVATE])(
        'says so when the only recipe is a draft stored as %s',
        (visibility) => {
            const draft = { visibility, status: RecipeStatus.DRAFT, notKeepableReason: 'statementMissing' };

            expect(erasureListsOf([draft]).noneKeepable).toBe(true);
        },
    );

    it('does not say so when only a public, published recipe is deleted', () => {
        expect(erasureListsOf([hiddenPublic]).noneKeepable).toBeUndefined();
    });

    it('does not say so when a recipe is offered', () => {
        expect(erasureListsOf([{ ...owned, notKeepableReason: 'source' }, owned]).noneKeepable).toBeUndefined();
    });

    it('lists the groups in the dialog’s order', () => {
        const words = ['privateFood', 'tooClose', 'fromPerson', 'source'].map((notKeepableReason) => ({
            ...owned,
            notKeepableReason,
        }));
        const rows = [
            ...words,
            hiddenPublic,
            { visibility: RecipeVisibility.PRIVATE, status: RecipeStatus.DRAFT, notKeepableReason: 'statementMissing' },
            { ...owned, notKeepableReason: 'statementMissing' },
        ];

        expect(erasureListsOf(rows).deleted.map((group) => group.reason)).toEqual([
            'unsaidFixable',
            'unsaid',
            'source',
            'fromPerson',
            'hidden',
            'privateFood',
            'other',
        ]);
    });
});

describe('erasureGroupsShown: the promise goes once the choice is locked', () => {
    const groups = [
        { reason: 'unsaidFixable', recipes: ['a'] },
        { reason: 'unsaid', recipes: ['b'] },
        { reason: 'source', recipes: ['c'] },
    ] as const;

    it('shows the groups as they are while the choice is open', () => {
        expect(erasureGroupsShown(groups, false)).toEqual(groups);
    });

    it('moves the fixable recipes into the group with no way to keep them', () => {
        expect(erasureGroupsShown(groups, true)).toEqual([
            { reason: 'unsaid', recipes: ['a', 'b'] },
            { reason: 'source', recipes: ['c'] },
        ]);
    });

    it('makes that group when only fixable recipes are there', () => {
        expect(erasureGroupsShown([{ reason: 'unsaidFixable', recipes: ['a'] }], true)).toEqual([
            { reason: 'unsaid', recipes: ['a'] },
        ]);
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
