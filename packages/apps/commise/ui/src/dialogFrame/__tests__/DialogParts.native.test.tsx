/**
 * DialogBody and DialogFooter (native) — the frame's two compound parts. The body is the card's scroller and draws the
 * title first; the footer is pinned under it and never scrolls. A dialog that asks a question keeps its answers on
 * screen however tall its body grows, and the answers reach the frame as plain children, not through a prop that
 * carries an element (`docs/CODING_STANDARDS.md` §11.1). The account erase dialog's Cancel and "Erase my data" sat
 * inside the scroller and fell below the screen edge at the largest text (Android, run of 2026-12-13).
 *
 * ⚠️ Tamagui's `ScrollView` is the real one, wrapped by the design system's marked-scroll-view double, so the test can
 * ask which content sits inside the scroller and which `keyboardShouldPersistTaps` it carries.
 * `sendAccessibilityEvent` is mocked because react-native-web does not implement it, and `useReduceMotion` because its
 * platform setting does not exist under jsdom. `Modal` is wrapped so the test can fire `onShow` itself.
 */
import { act, cleanup, screen, within } from '@testing-library/react';
import { createElement, type ComponentProps } from 'react';
import { AccessibilityInfo, Text, type Modal as ModalType } from 'react-native';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { HasScrollView } from '../../testing/markedScrollView.native.js';
import { MODAL_SHOW_EVENT } from '../../testing/modalCloseEvent.native.js';
import { render } from '../../testing/tamaguiTesting.native.js';
import { DialogBody } from '../DialogBody.native.js';
import { DialogContent } from '../DialogContent.native.js';
import { DialogFooter } from '../DialogFooter.native.js';
import { DialogFrame } from '../DialogFrame.native.js';

const state = vi.hoisted(() => ({
    modal: undefined as ComponentProps<typeof ModalType> | undefined,
}));

vi.mock('react-native', async (importOriginal) => {
    const actual = await importOriginal<typeof import('react-native')>();

    return {
        ...actual,
        AccessibilityInfo: { ...actual.AccessibilityInfo, sendAccessibilityEvent: vi.fn() },
        Modal: (props: ComponentProps<typeof ModalType>) => {
            state.modal = props;

            return createElement(actual.Modal, { ...props, onShow: undefined });
        },
    };
});
vi.mock('tamagui', async (importOriginal) => {
    const { withMarkedScrollView } = await import('../../testing/markedScrollView.native.js');

    return withMarkedScrollView(await importOriginal<HasScrollView>());
});
vi.mock('react-native-safe-area-context', () => ({
    useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
vi.mock('../../motion/useReduceMotion.native.js', () => ({ useReduceMotion: () => false }));

beforeEach(() => {
    vi.mocked(AccessibilityInfo.sendAccessibilityEvent).mockClear();
});

afterEach(() => {
    cleanup();
    state.modal = undefined;
});

/** The scroll region the double marks; the tests ask which content sits inside it. */
function scrollRegion(): HTMLElement {
    const region = document.querySelector<HTMLElement>('[data-scroll-region]');

    if (region === null) {
        throw new Error('No scroll region is on screen.');
    }

    return region;
}

function renderParts(): void {
    render(
        <DialogFrame open onRequestClose={vi.fn()} title="Erase your account?" role="dialog">
            <DialogBody>
                <DialogContent>
                    <Text>The body copy.</Text>
                </DialogContent>
            </DialogBody>
            <DialogFooter>
                <Text>The footer copy.</Text>
            </DialogFooter>
        </DialogFrame>,
    );
}

describe('DialogBody', () => {
    it('refuses to draw outside a DialogFrame, and names the frame it belongs in', () => {
        const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);

        try {
            expect(() =>
                render(
                    <DialogBody>
                        <Text>The body copy.</Text>
                    </DialogBody>,
                ),
            ).toThrow(
                'A dialog frame part (DialogBody, DialogContent, DialogFooter, DialogFooterInBody or DialogFooterPinned) belongs inside a DialogFrame.',
            );
        } finally {
            quiet.mockRestore();
        }
    });

    it('is the scroller, and its content sits inside it', () => {
        renderParts();

        expect(within(scrollRegion()).getByText('The body copy.')).toBeTruthy();
    });

    it('keeps the first tap landing: the scroller hands taps through while the keyboard is up', () => {
        renderParts();

        expect(scrollRegion().getAttribute('data-scroll-region')).toBe('handled');
    });

    it('draws the title first, inside the scroller, as the heading that names the dialog', () => {
        renderParts();

        const region = scrollRegion();
        const heading = within(region).getByRole('heading', { name: 'Erase your account?' });
        const bodyCopy = within(region).getByText('The body copy.');

        expect(heading.compareDocumentPosition(bodyCopy) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it('still moves the screen-reader cursor onto the title each time the window shows', () => {
        renderParts();

        expect(AccessibilityInfo.sendAccessibilityEvent).not.toHaveBeenCalled();

        act(() => state.modal?.onShow?.(MODAL_SHOW_EVENT));

        expect(AccessibilityInfo.sendAccessibilityEvent).toHaveBeenCalledTimes(1);
    });
});

describe('DialogFooter', () => {
    it('is pinned: its content is NOT inside the scroller', () => {
        renderParts();

        expect(within(scrollRegion()).queryByText('The footer copy.')).toBeNull();
        expect(screen.getByText('The footer copy.')).toBeTruthy();
    });

    it('sits after the scroller in the card, so it is the last thing in reading order', () => {
        renderParts();

        const region = scrollRegion();
        const footer = screen.getByText('The footer copy.');

        expect(region.compareDocumentPosition(footer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });
});
