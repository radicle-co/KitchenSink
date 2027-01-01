/**
 * Fixtures for the rows on why a recipe cannot be kept: the words each group must say, and the elections that draw
 * them. One place, so the web rows and the phone rows expect the same words.
 */
import type { EraseElection } from '../model.js';
import { makeDonatableRecipe } from './index.js';

/** The lines the rows name more than once. */
export const FIXABLE_ONE =
    'You haven’t said where it’s from. If you wrote it, you can keep it: before you erase your data, open it and make it public.';
export const UNSAID_MANY = 'You haven’t said where these are from, so they can’t be public.';
export const NONE_KEEPABLE = 'None of your private recipes can be kept as they are.';

/** Each group with its sentence for one recipe and for two. */
export const GROUP_SENTENCES = [
    [
        'unsaidFixable',
        FIXABLE_ONE,
        'You haven’t said where these are from. If you wrote one, you can keep it: before you erase your data, open it and make it public.',
    ],
    ['unsaid', 'You haven’t said where it’s from, so it can’t be public.', UNSAID_MANY],
    [
        'source',
        'It was saved with a source, such as a web page or a book, so it can’t be public.',
        'These were saved with a source, such as a web page or a book, so they can’t be public.',
    ],
    [
        'fromPerson',
        'You said that it’s from another person, so it can’t be public.',
        'You said that these are from another person, so they can’t be public.',
    ],
    ['other', 'It can’t be public.', 'These can’t be public.'],
] as const;

/** `count` recipes to list as deleted. */
export function makeDeletedRecipes(count: number) {
    return Array.from({ length: count }, (_, index) =>
        makeDonatableRecipe({ id: `r${String(index)}`, title: `Recipe ${String(index)}` }),
    );
}

/** A read election with nothing offered. */
export function makeBlockedElection(
    deleted: Extract<EraseElection, { state: 'complete' }>['deleted'],
    noneKeepable?: true,
): EraseElection {
    return { state: 'complete', offered: [], deleted, ...(noneKeepable === undefined ? {} : { noneKeepable }) };
}

/** One recipe that can still be kept, one that only lacks a statement, and one with a source. */
export function makeLockableElection(): EraseElection {
    return makeBlockedElection([
        { reason: 'unsaidFixable', recipes: makeDeletedRecipes(1) },
        { reason: 'unsaid', recipes: [makeDonatableRecipe({ id: 'd', title: 'Draft' })] },
        { reason: 'source', recipes: [makeDonatableRecipe({ id: 's', title: 'Stew' })] },
    ]);
}
