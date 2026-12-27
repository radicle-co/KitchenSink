/**
 * ConfirmDialog (native) — where its footer sits (`docs/design/compactHeightLayout.md` §9.2, row F10 of the footer fix).
 * A short confirm dialog is as tall as its content, so its footer is over half of its own card, and the footer stays
 * where it is: moving it would change nothing that a person sees and would destroy the button that holds the
 * screen-reader cursor. A tall one moves its footer into the scroller, and each button still presses once.
 *
 * jsdom has no layout, so the boxes are given heights: a box reports the height it has when it mounts (Tamagui's
 * `onLayout` does, from its bounding rectangle), and the test reports a changed height to the handler its component
 * declared (`testing/layoutReport.native.ts`).
 */
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { nearestAncestorHolding } from '../../testing/ancestorHolding.js';
import type { HasScrollView } from '../../testing/markedScrollView.native.js';
import { reportHeightOf } from '../../testing/layoutReport.native.js';
import { render } from '../../testing/tamaguiTesting.native.js';
import { ConfirmDialog } from '../ConfirmDialog.js';
import type { ConfirmDialogProps } from '../props.js';

vi.mock('tamagui', async (importOriginal) => {
    const { withMarkedScrollView } = await import('../../testing/markedScrollView.native.js');

    return withMarkedScrollView(await importOriginal<HasScrollView>());
});
vi.mock('react-native-safe-area-context', () => ({
    useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
vi.mock('../../motion/useReduceMotion.native.js', () => ({ useReduceMotion: () => false }));

/** The height each box has: set before the dialog renders, or before a changed height is reported. */
const laid = { card: 0, content: 0, footer: 0 };

/** The card, the box that holds the heading (the content) or the footer (buttons, no heading). */
function laidHeightOf(node: Element): number {
    if (node.getAttribute('role') === 'alert' && node.getAttribute('aria-modal') !== 'true') {
        return laid.card;
    }

    if (node.querySelector('[role="heading"]') !== null) {
        return node.querySelector(':scope > [role="heading"]') === null ? 0 : laid.content;
    }

    return node.querySelector('button') !== null ? laid.footer : 0;
}

beforeEach(() => {
    laid.card = 0;
    laid.content = 0;
    laid.footer = 0;
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function boxOf(this: Element) {
        return new DOMRect(0, 0, 0, laidHeightOf(this));
    });
});

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

function props(overrides: Partial<ConfirmDialogProps> = {}): ConfirmDialogProps {
    return {
        open: true,
        title: 'Discard this draft?',
        body: 'You have unsaved changes.',
        confirm: { label: 'Discard', icon: 'trash' },
        keep: { label: 'Keep editing' },
        onConfirm: vi.fn(),
        onKeep: vi.fn(),
        ...overrides,
    };
}

const keep = (): HTMLElement => screen.getByRole('button', { name: 'Keep editing' });
const confirm = (): HTMLElement => screen.getByRole('button', { name: 'Discard' });
const heading = (): HTMLElement => screen.getByRole('heading', { name: 'Discard this draft?' });
const scrollRegion = (): HTMLElement => document.querySelector<HTMLElement>('[data-scroll-region]') as HTMLElement;
const footerScrolls = (): boolean => scrollRegion().contains(keep());

/** Report the three boxes' heights from the nodes on screen, as a layout pass does. */
function layOut(heights: { readonly card: number; readonly content: number; readonly footer: number }): void {
    Object.assign(laid, heights);
    act(() => {
        reportHeightOf(heading().closest('[role="alert"]') as HTMLElement, heights.card);
    });
    act(() => {
        reportHeightOf(heading().parentElement as HTMLElement, heights.content);
    });
    act(() => {
        // The actions' row holds both buttons; the footer is the box around it.
        reportHeightOf(
            nearestAncestorHolding(keep(), confirm(), 'both buttons').parentElement as HTMLElement,
            heights.footer,
        );
    });
}

describe('ConfirmDialog (native) — the footer follows the card', () => {
    it('F10: a short dialog does not move: the same button nodes after every report', () => {
        render(<ConfirmDialog {...props()} />);
        const nodes = [keep(), confirm()];

        layOut({ card: 252, content: 100, footer: 150 });
        layOut({ card: 252, content: 102, footer: 150 });

        expect(footerScrolls()).toBe(false);
        expect([keep(), confirm()]).toEqual(nodes);
        expect(keep()).toBe(nodes[0]);
        expect(confirm()).toBe(nodes[1]);
    });

    it('F10: a tall dialog moves its footer into the scroller, and each button presses once', () => {
        const onKeep = vi.fn();
        const onConfirm = vi.fn();

        render(<ConfirmDialog {...props({ onKeep, onConfirm })} />);
        layOut({ card: 126, content: 300, footer: 152 });

        expect(footerScrolls()).toBe(true);

        fireEvent.click(keep());

        expect(onKeep).toHaveBeenCalledTimes(1);

        fireEvent.click(confirm());

        expect(onConfirm).toHaveBeenCalledTimes(1);
    });
});
