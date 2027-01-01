/**
 * The web notices and the loading frame drawn like the end page (D203 point 8).
 *
 * Mutation lens: drop Exit, send it from a gone recipe to its page, leave the dock white beside the calm ground, drop
 * the line, give a notice the focus, or let the loading place stand at the edge, and a row fails.
 */
import { RecipeStatus } from '@kitchensink/recipe-core';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { makeCookingRecipe } from '../__fixtures__/makeCookingRecipe.js';
import { makeCookingWrapper } from '../__fixtures__/makeCookingWrapper.js';
import { settle } from '../__fixtures__/settleKept.js';
import { CookingScreen } from '../CookingScreen.js';
import type { CookingScreenProps, CookingScreenRead } from '../cookingViewProps.js';
import { BEHIND_DOCK_BEYOND_CLASS, PAGE_CLASS } from '../page/pageLayout.js';

const { Wrapper } = makeCookingWrapper();

const blank = makeCookingRecipe({
    id: 'r1',
    status: RecipeStatus.PUBLISHED,
    steps: [{ stepNumber: 1, instruction: '  ' }],
});

async function open(read: CookingScreenRead) {
    const props: CookingScreenProps = { read, recipeId: 'r1', onLeave: vi.fn(), onEdit: vi.fn(), onHome: vi.fn() };
    const view = render(<CookingScreen {...props} />, { wrapper: Wrapper });
    await settle();
    await settle();

    return { ...props, ...view };
}

const dockGround = (container: HTMLElement) => container.querySelector('[data-cooking-foot]')?.parentElement?.className;
const calmGround = (container: HTMLElement) => container.querySelector('main [style*="--color-paper-calm"]');

const NOTICES: [string, CookingScreenRead, 'onLeave' | 'onHome'][] = [
    ['the load error', { kind: 'failed', offline: false, retry: vi.fn() }, 'onLeave'],
    ['a recipe with no steps', { kind: 'ready', recipe: blank, viewerIsOwner: true }, 'onLeave'],
    ['a recipe that is gone', { kind: 'gone' }, 'onHome'],
];

afterEach(cleanup);

describe.each(NOTICES)('%s', (_name, read, way) => {
    it('has Exit in the header, going where its other way out goes', async () => {
        const props = await open(read);

        await settle(() => fireEvent.click(screen.getByRole('button', { name: 'Exit cooking mode' })));

        expect(props[way]).toHaveBeenCalledTimes(1);
        expect(way === 'onHome' ? props.onLeave : props.onHome).not.toHaveBeenCalled();
    });

    it('has the end page’s line and calm ground, over the whole width behind its dock', async () => {
        const { container } = await open(read);

        expect(container.querySelector('.bg-line-rule')).not.toBeNull();
        expect(calmGround(container)).not.toBeNull();
        expect(dockGround(container)).not.toContain(BEHIND_DOCK_BEYOND_CLASS.readingGround);
    });

    it('does not take the focus, so the alert is said once', async () => {
        await open(read);

        expect(document.activeElement).not.toBe(screen.getByRole('heading', { level: 1 }));
    });
});

describe('a notice that does not fit', () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('is a region named by the notice’s title', async () => {
        // jsdom lays nothing out: the heights make the content taller than its box, so the scroller takes its name.
        vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(100);
        vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockReturnValue(300);
        await open({ kind: 'failed', offline: false, retry: vi.fn() });
        const title = screen.getByRole('heading', { level: 1 }).textContent;

        expect(title).not.toBe('');
        // The notice's own section carries the title too, so the scroller is picked out by what makes it one.
        const named = screen.getAllByRole('region', { name: title }).map((region) => region.className);

        expect(named).toContainEqual(expect.stringContaining('overflow-y-auto'));
    });
});

describe('a notice’s one button', () => {
    it('stands where the pair stands on every other page', async () => {
        await open({ kind: 'gone' });
        const place = screen.getByRole('button', { name: 'Go to Home' }).closest('[data-cooking-foot] > *');

        expect(place?.className).toBe(PAGE_CLASS.pair);
        // It fills that place: a growing column, which stretches the button across it.
        expect(place?.firstElementChild?.className.split(' ')).toEqual(
            expect.arrayContaining(['flex', 'grow', 'flex-col']),
        );
    });
});

describe('the loading frame', () => {
    it('has the line and the calm ground under the three bars, and its place in the middle', async () => {
        // Under 1024, where no ingredients column stands.
        Object.assign(window, { innerWidth: 390, innerHeight: 844 });
        const { container } = await open({ kind: 'pending', retry: vi.fn() });
        const header = container.querySelector('header');

        expect(container.querySelector('.bg-line-rule')).not.toBeNull();
        expect(calmGround(container)).not.toBeNull();
        expect(dockGround(container)).not.toContain(BEHIND_DOCK_BEYOND_CLASS.readingGround);
        // Exit, the place, and an empty box as wide as Exit at the right.
        expect(header?.children).toHaveLength(3);
        expect(header?.children[2]?.getAttribute('aria-hidden')).toBe('true');
    });
});
