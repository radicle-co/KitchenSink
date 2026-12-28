/**
 * The dialog card's footer moves into the scroller when it must (`docs/design/compactHeightLayout.md` §3.1 and §9.2;
 * designer's must-fix of 2026-12-27: sideways with the keyboard up, the pinned footer took the whole card and hid the
 * phrase field). Rows F1, F3 to F7 and F12 of the footer fix. jsdom has no layout, so the boxes are given heights: a
 * box reports the height it has when it mounts (Tamagui's `onLayout` does, from its bounding rectangle), and a test
 * reports a changed height to the handler its component declared. That keeps the WIRING under test: which node
 * reports which height.
 *
 * ⚠️ jsdom proves neither real heights, nor that Android keeps the focus and the keyboard through the move, nor the
 * first tap on each button. Those are the device runs.
 */
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import type { FC, JSX } from 'react';
import { Text, TextInput } from 'react-native';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DialogActions } from '../../dialogActions/DialogActions.native.js';
import { touchFloor } from '../../layout/touchFloor.native.js';
import type { HasScrollView } from '../../testing/markedScrollView.native.js';
import { dialogBoxHeightOf, reportHeightOf, type DialogBoxHeights } from '../../testing/layoutReport.native.js';
import { reportResize } from '../../testing/resizeObserver.js';
import { render, resolvedStyle } from '../../testing/tamaguiTesting.native.js';
import { DialogBody } from '../DialogBody.native.js';
import { DialogContent } from '../DialogContent.native.js';
import { DialogFooter } from '../DialogFooter.native.js';
import { DialogFrame } from '../DialogFrame.native.js';
import { useDialogFooterScrolls } from '../useDialogFooterScrolls.native.js';

vi.mock('tamagui', async (importOriginal) => {
    const { withMarkedScrollView } = await import('../../testing/markedScrollView.native.js');

    return withMarkedScrollView(await importOriginal<HasScrollView>());
});
vi.mock('react-native-safe-area-context', () => ({
    useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
vi.mock('../../motion/useReduceMotion.native.js', () => ({ useReduceMotion: () => false }));

/** The height each box has. A test sets it before it renders, or before it reports a change. */
const NO_HEIGHTS: DialogBoxHeights = { card: 0, content: 0, footer: 0 };
let laid: DialogBoxHeights = NO_HEIGHTS;

beforeEach(() => {
    vi.useFakeTimers();
    laid = NO_HEIGHTS;
    renders.length = 0;
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function boxOf(this: Element) {
        return new DOMRect(0, 0, 0, dialogBoxHeightOf(laid, this));
    });
});

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.useRealTimers();
});

/** What `footerScrolls` was at each render of the host, in order. */
const renders: boolean[] = [];

/**
 * A host, as a dialog writes it: ONE private orchestration inside the frame, with one `footer` element placed by one
 * condition at each of two fixed places, never one ternary around the body.
 */
const Host: FC<{ readonly actions?: boolean }> = ({ actions = false }) => {
    const footerScrolls = useDialogFooterScrolls();

    renders.push(footerScrolls);
    const footer = (
        <DialogFooter>
            {actions ? (
                <DialogActions sideBySideFrom={400}>
                    <button type="button">Keep</button>
                    <button type="button">Do it</button>
                </DialogActions>
            ) : (
                <Text accessibilityRole="button">Done</Text>
            )}
        </DialogFooter>
    );

    return (
        <>
            <DialogBody>
                <DialogContent>
                    <TextInput accessibilityLabel="Confirmation phrase" />
                </DialogContent>
                {footerScrolls ? footer : null}
            </DialogBody>
            {footerScrolls ? null : footer}
        </>
    );
};

function frame(open: boolean, actions = false): JSX.Element {
    return (
        <DialogFrame open={open} onRequestClose={vi.fn()} title="Erase your account?" role="dialog">
            <Host actions={actions} />
        </DialogFrame>
    );
}

const heading = (): HTMLElement => screen.getByRole('heading', { name: 'Erase your account?' });
const card = (): HTMLElement => heading().closest('[role="dialog"]') as HTMLElement;
const content = (): HTMLElement => heading().parentElement as HTMLElement;
const done = (): HTMLElement => screen.getByRole('button', { name: 'Done' });
const scrollRegion = (): HTMLElement => document.querySelector<HTMLElement>('[data-scroll-region]') as HTMLElement;
const field = (): HTMLElement => screen.getByRole('textbox', { name: 'Confirmation phrase' });
/** The footer's own box, whichever footer the host draws. */
const footerBox = (): HTMLElement =>
    (screen.queryByRole('button', { name: 'Done' })?.parentElement ??
        screen.getByRole('button', { name: 'Keep' }).parentElement?.parentElement) as HTMLElement;
const footerScrolls = (): boolean => scrollRegion().contains(footerBox());

/** Give the boxes these heights and report them from the nodes that are on screen, as a layout pass does. */
function layOut(heights: { readonly card: number; readonly content: number; readonly footer: number }): void {
    laid = heights;
    act(() => {
        reportHeightOf(card(), heights.card);
    });
    act(() => {
        reportHeightOf(content(), heights.content);
    });
    act(() => {
        reportHeightOf(footerBox(), heights.footer);
    });
}

describe('the dialog footer moves into the scroller', () => {
    it('is pinned before anything is measured', () => {
        render(frame(true));

        expect(footerScrolls()).toBe(false);
    });

    it('F1: a card of 126 dp with a footer of 152 dp holds the buttons inside the scroller, after the last field', () => {
        render(frame(true));
        layOut({ card: 126, content: 300, footer: 152 });

        expect(footerScrolls()).toBe(true);
        expect(field().compareDocumentPosition(done()) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
            Node.DOCUMENT_POSITION_FOLLOWING,
        );
    });

    it('the box that carries the id dialogFooter holds both buttons, pinned and moved (the Maestro flows anchor on it)', () => {
        render(frame(true, true));

        const footerBox = (): Element | null => document.querySelector('[data-testid="dialogFooter"]');
        const holdsBoth = (): boolean =>
            screen.getByRole('button', { name: 'Keep' }).closest('[data-testid="dialogFooter"]') === footerBox() &&
            screen.getByRole('button', { name: 'Do it' }).closest('[data-testid="dialogFooter"]') === footerBox();

        expect(footerBox()).not.toBeNull();
        expect(holdsBoth()).toBe(true);

        layOut({ card: 126, content: 300, footer: 152 });

        expect(footerScrolls()).toBe(true);
        expect(footerBox()).not.toBeNull();
        expect(holdsBoth()).toBe(true);
    });

    it('F3: still in the scroller after each report, when the moved footer reports the same height and the card the same or less', () => {
        render(frame(true));
        layOut({ card: 126, content: 300, footer: 152 });
        layOut({ card: 126, content: 300, footer: 152 });
        layOut({ card: 120, content: 300, footer: 152 });

        expect(footerScrolls()).toBe(true);
    });

    it('F4: the card grows back and the footer is pinned again', () => {
        render(frame(true));
        layOut({ card: 126, content: 300, footer: 152 });
        layOut({ card: 500, content: 300, footer: 152 });

        expect(footerScrolls()).toBe(false);
    });

    it('F5: the focused field is the same node, still focused, with its value, across a move and back', () => {
        render(frame(true));
        const before = field();

        act(() => {
            before.focus();
            fireEvent.change(before, { target: { value: 'ERASE MY DATA' } });
        });
        layOut({ card: 126, content: 300, footer: 152 });

        expect(footerScrolls()).toBe(true);
        expect(field()).toBe(before);
        expect(document.activeElement).toBe(before);
        expect((field() as HTMLInputElement).value).toBe('ERASE MY DATA');

        layOut({ card: 500, content: 300, footer: 152 });

        expect(footerScrolls()).toBe(false);
        expect(field()).toBe(before);
        expect(document.activeElement).toBe(before);
        expect((field() as HTMLInputElement).value).toBe('ERASE MY DATA');
    });

    it('F6: actions that were a row before the move are a row on their first render after it', () => {
        render(frame(true, true));
        const rowOf = (): HTMLElement => screen.getByRole('button', { name: 'Keep' }).parentElement as HTMLElement;

        Object.defineProperty(rowOf(), 'offsetWidth', { value: 500, configurable: true });
        act(() => {
            reportResize();
        });
        act(() => {
            vi.runOnlyPendingTimers();
        });
        // The row is measured and is a row; now the footer moves, and its actions are a new node.
        const before = rowOf();

        layOut({ card: 126, content: 300, footer: 152 });

        expect(footerScrolls()).toBe(true);
        expect(rowOf()).not.toBe(before);
        // The remounted row has not been measured, so its form is the memento's, not the stacked default.
        expect(getComputedStyle(rowOf()).flexDirection).toBe('row');
    });

    it('F7: while the footer is still pinned on a card of 400 dp, the scroller keeps the touch floor as its least height', () => {
        render(frame(true));
        layOut({ card: 400, content: 300, footer: 152 });

        expect(footerScrolls()).toBe(false);
        expect(resolvedStyle(scrollRegion().parentElement as HTMLElement, 'minHeight')).toBe(
            `${String(touchFloor())}px`,
        );
    });

    it('F12: close and open again, and the first render holds the footer pinned, though the last opening moved it', () => {
        const { rerender } = render(frame(true));

        layOut({ card: 126, content: 300, footer: 152 });

        expect(footerScrolls()).toBe(true);

        rerender(frame(false));
        renders.length = 0;
        rerender(frame(true));

        expect(renders[0]).toBe(false);
    });
});

describe('a card that shows everything keeps its footer where it is', () => {
    it('does not move a footer that is over half of a card that holds content and footer', () => {
        render(frame(true));
        layOut({ card: 252, content: 100, footer: 150 });

        expect(footerScrolls()).toBe(false);
        expect(within(scrollRegion()).queryByText('Done')).toBeNull();
    });
});
