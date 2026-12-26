/**
 * The Recipes list keeps the cook's place when the editor's exit checkpoint adds a draft above it (M566, systemBackGuard
 * on Android).
 *
 * FlashList 2.3.2 turns `maintainVisibleContentPosition` on by default, and its default keeps the OLD first row where it
 * was, so a new first row (the draft) pushes the view down by about one card. The designer's ruling: a list at the top
 * stays at the top with the newest draft first, and a scrolled list that is on screen keeps its first visible row and
 * never jumps to the top (the designer's 4 dp is how far a scrolled list may drift). The library's own prop does both:
 * `autoscrollToTopThreshold` snaps a list that sits within the threshold of the top, and leaves a scrolled list where it
 * is.
 *
 * jsdom has no Fabric and no layout, and the FlashList stub renders every row, so this test cannot see an offset. It
 * pins what the stub can observe: the prop the list gives FlashList, by name and by the value 4 (raw pixels on Android,
 * points on iOS, far less than a card). The offset itself is proved by the device leg that backs out of the editor from
 * a scrolled list.
 */
import { LocaleProvider } from '@commise/i18n/react';
import { render } from '@commise/ui/testing/tamagui';
import { cleanup } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const rendered = vi.hoisted(() => ({ plain: [] as Record<string, unknown>[] }));

vi.mock('@shopify/flash-list', () => ({
    FlashList: (props: Record<string, unknown>) => {
        rendered.plain.push(props);

        return null;
    },
}));

import { makeRecipeListItem } from '../../__fixtures__/index.js';
import type { RecipeListResultsProps } from '../model.js';
import { RecipeListResults } from '../RecipeListResults.native.js';

afterEach(() => {
    cleanup();
    rendered.plain = [];
});

const noop = () => undefined;

const props: RecipeListResultsProps = {
    recipes: [makeRecipeListItem({ id: 'rec_1', title: 'Gourmet Garden Salad' })],
    state: 'results',
    searchValue: '',
    onClearSearch: noop,
    onClearFilters: noop,
    clearCount: 0,
    onSelectRecipe: noop,
    onCreateRecipe: noop,
    variant: 'row',
    chipOverflow: 'scroll',
    facets: { facets: [], onToggle: noop, onClear: noop },
    view: { mode: 'list', onChange: noop },
    sort: { value: 'updatedAt', onChange: noop },
};

describe('RecipeListResults (native): the list keeps the cook’s place when a draft joins at the top', () => {
    it.each(['row', 'grid'] as const)(
        'the %s list leaves the library’s keep-place on and snaps a list within 4 of the top',
        (variant) => {
            render(
                <LocaleProvider locale="en">
                    <RecipeListResults {...props} variant={variant} />
                </LocaleProvider>,
            );
            const keepPlace = rendered.plain.at(-1)?.['maintainVisibleContentPosition'];

            expect(keepPlace).toMatchObject({ autoscrollToTopThreshold: 4 });
            expect(keepPlace).not.toMatchObject({ disabled: true });
        },
    );
});
