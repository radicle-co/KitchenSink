/**
 * The two places of one footer element, as parts: `FooterInBody` draws its children only when the footer scrolls,
 * `FooterPinned` only when it is pinned, so a host cannot write one half of the rule and forget the other.
 */
import { act, cleanup, screen } from '@testing-library/react';
import { Text } from 'react-native';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { HasScrollView } from '../../testing/markedScrollView.native.js';
import { boxStub, reportHeightOf } from '../../testing/layoutReport.native.js';
import { render } from '../../testing/tamaguiTesting.native.js';
import { DialogBody } from '../DialogBody.native.js';
import { DialogContent } from '../DialogContent.native.js';
import { DialogFooter } from '../DialogFooter.native.js';
import { FooterInBody, FooterPinned } from '../DialogFooterPlace.native.js';
import { DialogFrame } from '../DialogFrame.native.js';

vi.mock('tamagui', async (importOriginal) => {
    const { withMarkedScrollView } = await import('../../testing/markedScrollView.native.js');

    return withMarkedScrollView(await importOriginal<HasScrollView>());
});
vi.mock('react-native-safe-area-context', () => ({
    useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
vi.mock('../../motion/useReduceMotion.native.js', () => ({ useReduceMotion: () => false }));

const boxes = boxStub();

beforeEach(() => boxes.install());

afterEach(() => {
    cleanup();
    boxes.restore();
});

const footer = (
    <DialogFooter>
        <Text accessibilityRole="button">Done</Text>
    </DialogFooter>
);

function renderHost(): void {
    render(
        <DialogFrame open onRequestClose={vi.fn()} title="Erase your account?" role="dialog">
            <DialogBody>
                <DialogContent>
                    <Text>The body copy.</Text>
                </DialogContent>
                <FooterInBody>{footer}</FooterInBody>
            </DialogBody>
            <FooterPinned>{footer}</FooterPinned>
        </DialogFrame>,
    );
}

const scrollRegion = (): HTMLElement => document.querySelector<HTMLElement>('[data-scroll-region]') as HTMLElement;
const done = (): HTMLElement => screen.getByRole('button', { name: 'Done' });
const heading = (): HTMLElement => screen.getByRole('heading', { name: 'Erase your account?' });

function layOut(cardHeight: number): void {
    const heights = { card: cardHeight, content: 300, footer: 152 };
    boxes.set(heights);
    act(() => reportHeightOf(heading().closest('[role="dialog"]') as HTMLElement, heights.card));
    act(() => reportHeightOf(heading().parentElement as HTMLElement, heights.content));
    act(() => reportHeightOf(done().parentElement as HTMLElement, heights.footer));
}

describe('the footer parts', () => {
    it('draw the footer once, under the scroller, while it is pinned', () => {
        renderHost();

        expect(screen.getAllByRole('button', { name: 'Done' })).toHaveLength(1);
        expect(scrollRegion().contains(done())).toBe(false);
    });

    it('draw the footer once, inside the scroller, after the card is too low', () => {
        renderHost();
        layOut(126);

        expect(screen.getAllByRole('button', { name: 'Done' })).toHaveLength(1);
        expect(scrollRegion().contains(done())).toBe(true);
    });
});
