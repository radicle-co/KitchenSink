/**
 * The native notices and the loading frame drawn like the end page (D203 point 8).
 *
 * Mutation lens: drop Exit, send it from a gone recipe to its page, leave the dock white beside the calm ground, drop
 * the line, move the screen reader onto a notice, or let the loading place stand at the edge, and a row fails.
 */
import { render, resolvedStyle } from '@commise/ui/testing/tamagui';
import { RecipeStatus } from '@kitchensink/recipe-core';
import { cleanup, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AccessibilityInfo } from 'react-native';
import { afterEach, describe, expect, it, vi } from 'vitest';

const viewport = vi.hoisted(() => ({ width: 1280, height: 800 }));

vi.mock('react-native', async (importOriginal) => {
    const actual = await importOriginal<typeof import('react-native')>();

    return {
        ...actual,
        useWindowDimensions: () => ({ ...actual.useWindowDimensions(), ...viewport }),
        AccessibilityInfo: { ...actual.AccessibilityInfo, sendAccessibilityEvent: vi.fn() },
    };
});

import { makeCookingRecipe } from '../__fixtures__/makeCookingRecipe.js';
import { makeCookingWrapper } from '../__fixtures__/makeCookingWrapper.native.js';
import { settle } from '../__fixtures__/settleKept.js';
import { CookingScreen } from '../CookingScreen.native.js';
import type { CookingScreenProps, CookingScreenRead } from '../cookingViewProps.js';
import { dockPairRoom } from '../page/dockFit.js';

const user = userEvent.setup({ delay: null });
const { Wrapper } = makeCookingWrapper();

const blank = makeCookingRecipe({
    id: 'r1',
    status: RecipeStatus.PUBLISHED,
    steps: [{ stepNumber: 1, instruction: '  ' }],
});

async function open(read: CookingScreenRead) {
    const props: CookingScreenProps = { read, recipeId: 'r1', onLeave: vi.fn(), onEdit: vi.fn(), onHome: vi.fn() };
    const view = render(
        <Wrapper>
            <CookingScreen {...props} />
        </Wrapper>,
    );
    await settle();
    await settle();

    return { ...props, ...view };
}

const NOTICES: [string, CookingScreenRead, 'onLeave' | 'onHome'][] = [
    ['the load error', { kind: 'failed', offline: false, retry: vi.fn() }, 'onLeave'],
    ['a recipe with no steps', { kind: 'ready', recipe: blank, viewerIsOwner: true }, 'onLeave'],
    ['a recipe that is gone', { kind: 'gone' }, 'onHome'],
];

const groundOf = (testID: string) => resolvedStyle(screen.getByTestId(testID), 'backgroundColor');
/** The 1 px views: the rule under the words. */
const lines = (container: HTMLElement) =>
    Array.from(container.querySelectorAll('div')).filter((node) => resolvedStyle(node, 'height') === '1px');

afterEach(() => {
    cleanup();
    vi.mocked(AccessibilityInfo.sendAccessibilityEvent).mockClear();
});

describe.each(NOTICES)('%s (native)', (_name, read, way) => {
    it('has Exit in the header, going where its other way out goes', async () => {
        const props = await open(read);

        await user.click(screen.getByRole('button', { name: 'Exit cooking mode' }));

        expect(props[way]).toHaveBeenCalledTimes(1);
        expect(way === 'onHome' ? props.onLeave : props.onHome).not.toHaveBeenCalled();
    });

    it('has the end page’s line and calm ground, over the whole width behind its dock', async () => {
        const { container } = await open(read);

        expect(lines(container)).toHaveLength(1);
        expect(groundOf('cooking-beyond-dock')).toBe(groundOf('cooking-behind-dock'));
    });

    it('does not move the screen reader, so the alert is said once', async () => {
        await open(read);

        expect(vi.mocked(AccessibilityInfo.sendAccessibilityEvent)).not.toHaveBeenCalled();
    });
});

describe('a notice’s one button (native)', () => {
    it('stands in the pair’s place on a desktop, as wide as the pair', async () => {
        const { container } = await open({ kind: 'gone' });
        const width = `${String(dockPairRoom({ width: 1280, height: 800, scale: 1 }))}px`;
        const button = screen.getByRole('button', { name: 'Go to Home' });
        const places = Array.from(container.querySelectorAll<HTMLElement>('div')).filter(
            (node) => node.contains(button) && resolvedStyle(node, 'width') === width,
        );

        expect(places).toHaveLength(1);
        expect(resolvedStyle(places[0] as HTMLElement, 'marginInlineStart')).toBe('auto');
    });
});

describe('the loading frame (native)', () => {
    it('has the calm ground behind the dock on a desktop', async () => {
        await open({ kind: 'pending', retry: vi.fn() });

        expect(groundOf('cooking-beyond-dock')).toBe(groundOf('cooking-behind-dock'));
    });

    it('has the line and a box at the place’s right on a phone', async () => {
        Object.assign(viewport, { width: 390, height: 844 });
        const { container } = await open({ kind: 'pending', retry: vi.fn() });
        // The empty box as wide as Exit, which keeps "Step –" in the middle.
        const boxes = Array.from(container.querySelectorAll<HTMLElement>('[aria-hidden="true"]')).filter(
            (node) => resolvedStyle(node, 'width') === '48px' && node.textContent === '',
        );

        expect(lines(container)).toHaveLength(1);
        expect(boxes).toHaveLength(1);
    });
});
