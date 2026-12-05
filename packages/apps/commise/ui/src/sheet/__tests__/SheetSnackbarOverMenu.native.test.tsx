/**
 * Sheet (native) and the snackbar over a MENU sheet (M566 group 1): with the snackbar up, no row of a more-actions sheet
 * may lie under it, and no row's touch target may lie under its Undo. A tap on "Delete collection" that landed on the
 * snackbar did nothing, or pressed Undo and made a private collection public again.
 *
 * The oracle is a device frame (eng14, main de546badc, iPhone simulator 402x874 pt), never a value read from the code:
 * - default text: Delete collection [776,824]; the panel's top is near 40 percent of the screen (y 350, so 524 tall);
 *   the snackbar is 60 tall (its text and Undo centre on y 794 with Undo 44 tall).
 * - largest text: sheet container top 145, title [174,204], Rename [214,300], Make public [300,471], Save a copy
 *   [471,643], Delete collection [652,824]; the snackbar container is [667,824], 157 tall, with Undo [772,816] (44) on its own bottom row, 8 above the container's foot. The top inset
 *   is Apple's 62 for this device class (not measured in the dump; the 54 in it is the test driver's status bar).
 * Heights are served from the panel's own `onLayout` (react-native-web reports it through a `ResizeObserver` that jsdom
 * lacks), so this proves the WIRING of facts into the placement; where it paints is a device frame.
 */
import { reportResize, resizeObserver as observer } from '../../testing/resizeObserver.js';
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { AccessibilityInfo, AppState, Pressable, Text } from 'react-native';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { JSX } from 'react';

import { stubBoundingRects } from '../../testing/boundingRects.js';
import { SnackbarHost } from '../../snackbar/SnackbarHost.native.js';
import { useSnackbar } from '../../snackbar/useSnackbar.js';
import { render, resolvedStyle } from '../../testing/tamaguiTesting.native.js';
import { useState } from 'react';

import { Sheet } from '../Sheet.native.js';

const WINDOW_HEIGHT = 874;
/** The Android device of eng14's frames: 1600 px at 2 px per dp. */
const ANDROID_WINDOW_HEIGHT = 800;
const BOTTOM_INSET = 34;
const UNDO_HEIGHT = 44;
const UNDO_BOTTOM_PAD = 8;

vi.mock('react-native', async (importOriginal) => {
    const actual = await importOriginal<typeof import('react-native')>();

    return {
        ...actual,
        useWindowDimensions: () => ({ ...actual.useWindowDimensions(), width: 402, height: windowNow.height }),
    };
});
vi.mock('react-native-safe-area-context', () => ({
    useSafeAreaInsets: () => ({ top: 62, right: 0, bottom: 34, left: 0 }),
}));
/** The window the mocked `useWindowDimensions` reports; a row that models another device sets it. */
const windowNow = vi.hoisted(() => ({ height: 874 }));
const swipe = vi.hoisted(() => ({ dismiss: undefined as (() => void) | undefined }));

// The swipe's gesture cannot be raised in jsdom: the hook is stood in for by one that keeps the callback the panel gave it.
vi.mock('../useSwipeToDismiss.native.js', async () => {
    const { Animated } = await import('react-native');

    return {
        useSwipeToDismiss: (onDismiss: () => void) => {
            swipe.dismiss = onDismiss;

            return { panHandlers: {}, translateY: new Animated.Value(0) };
        },
    };
});
const keyboard = vi.hoisted(() => ({ shown: false }));

vi.mock('../../layout/useKeyboardShown.native.js', () => ({ useKeyboardShown: () => keyboard.shown }));
vi.mock('../../motion/useReduceMotion.native.js', () => ({ useReduceMotion: () => false }));

let restoreRects: (() => void) | undefined;

beforeEach(() => {
    keyboard.shown = false;
    windowNow.height = WINDOW_HEIGHT;
    restoreRects = stubBoundingRects((element) =>
        element.getAttribute('name') === 'SnackbarOutletBox' ? { width: 370, height: boxHeight } : undefined,
    );
    vi.useFakeTimers();
    vi.spyOn(AccessibilityInfo, 'isScreenReaderEnabled').mockImplementation(() => Promise.resolve(false));
});

afterEach(() => {
    restoreRects?.();
    cleanup();
    observer.observed.clear();
    vi.useRealTimers();
    vi.restoreAllMocks();
});

/** Run when the snackbar commits: its timer ran out, or the app left the foreground. */
const onTimeout = vi.fn();

function Menu(): JSX.Element {
    const { show } = useSnackbar();

    return (
        <>
            <Pressable
                accessibilityRole="button"
                onPress={() => show({ message: 'Collection is now private.', onTimeout })}
            >
                <Text>show</Text>
            </Pressable>
            <Text>Rename</Text>
            <Text>Delete collection</Text>
        </>
    );
}

/** A node a test needs: throws, naming it, when the tree does not hold it. */
function present(node: HTMLElement | null | undefined, name: string): HTMLElement {
    if (node === null || node === undefined) {
        throw new Error(`The tree has no ${name}.`);
    }

    return node;
}

interface Frame {
    readonly top: number;
    readonly bottom: number;
}

const intersects = (a: Frame, b: Frame): boolean => a.top < b.bottom && b.top < a.bottom;

/** The scroll region of the sheet: the nearest ancestor of the menu that scrolls. */
function scrollerOf(node: HTMLElement): HTMLElement {
    let at: HTMLElement | null = node.parentElement;

    while (at !== null && !at.className.includes('overflowY')) {
        at = at.parentElement;
    }

    return present(at, 'scroll region');
}

/** Opens a menu sheet whose panel is `panelHeight` tall, with content `contentHeight` tall in a region `viewportHeight` tall. */
function layOutMenu(heights: { panel: number; content: number; viewport: number }): void {
    const button = screen.getByRole('button', { name: 'show' });
    const dialog = present(
        screen.getByRole('heading', { name: 'Collection' }).closest<HTMLElement>('[role="dialog"]'),
        'dialog',
    );
    const content = present(button.parentElement, 'content');

    for (const [node, height] of [
        [dialog, heights.panel],
        [content, heights.content],
        [scrollerOf(content), heights.viewport],
    ] as const) {
        Object.defineProperty(node, 'offsetHeight', { value: height, configurable: true });
    }

    act(() => {
        reportResize();
    });
    act(() => {
        vi.runOnlyPendingTimers();
    });
}

/** The height the snackbar box measures at mount (Tamagui reads it from `getBoundingClientRect`, once, at mount). */
let boxHeight = 0;

/** Shows the snackbar, which the stub measures at `height`, and returns its frame and its Undo's from the window's top. */
function showSnackbar(height: number): { snackbar: Frame; undo: Frame } {
    boxHeight = height;
    fireEvent.click(screen.getByRole('button', { name: 'show' }));
    // Past Tamagui's measuring frame, well short of the snackbar's own six seconds.
    act(() => {
        vi.advanceTimersByTime(500);
    });

    const region = present(
        screen.getAllByRole('status').find((candidate) => candidate.textContent.includes('Collection is now private.')),
        'snackbar region',
    );
    const top = resolvedStyle(region, 'top');
    const bottom = resolvedStyle(region, 'bottom');
    // An edge the outlet does not declare resolves to '' or 'auto', which is not a number.
    const frameTop = Number.isNaN(Number.parseFloat(top))
        ? windowNow.height - Number.parseFloat(bottom) - height
        : Number.parseFloat(top);

    // Undo is on the snackbar's last line (D79 at largest text) or beside the message (one line).
    return {
        snackbar: { top: frameTop, bottom: frameTop + height },
        undo: { top: frameTop + height - UNDO_BOTTOM_PAD - UNDO_HEIGHT, bottom: frameTop + height - UNDO_BOTTOM_PAD },
    };
}

const tree = (): JSX.Element => (
    <SnackbarHost>
        <Sheet open onOpenChange={vi.fn()} title="Collection" closeLabel="Close" size="content">
            <Menu />
        </Sheet>
    </SnackbarHost>
);

describe('Sheet (native): the snackbar over a menu sheet that does not scroll', () => {
    it('sits above the panel at default text, clear of the Delete row [776,824]', () => {
        render(tree());
        layOutMenu({ panel: 524, content: 400, viewport: 400 });

        const { snackbar, undo } = showSnackbar(60);
        const deleteRow: Frame = { top: 776, bottom: 824 };

        expect(snackbar).toStrictEqual({ top: 350 - 16 - 60, bottom: 350 - 16 });
        expect(intersects(snackbar, deleteRow)).toBe(false);
        expect(intersects(undo, deleteRow)).toBe(false);
    });

    // G6, rewritten to prove HELD (designer's final ruling, rev 2): at largest text the panel (top 145) cannot hold the
    // 157 tall container above it, and no position clears the first row, so the snackbar is kept mounted and measured
    // but unseen, out of reach of touch and of assistive tech. Nothing is drawn to intersect a row, Undo included.
    it('holds the snackbar at largest text: unseen, untappable and hidden from assistive tech', () => {
        render(tree());
        layOutMenu({ panel: WINDOW_HEIGHT - 145, content: 600, viewport: 600 });
        showSnackbar(157);

        const box = present(document.querySelector<HTMLElement>('[name="SnackbarOutletBox"]'), 'snackbar box');

        expect(resolvedStyle(box, 'opacity')).toBe('0');
        expect(resolvedStyle(box, 'pointerEvents')).toBe('none');
        expect(box.getAttribute('aria-hidden')).toBe('true');
        expect(box.textContent).toContain('Collection is now private.');
    });

    // FINAL (designer and qse): eng14's frame ran at font scale 2.0, the snackbar wrapped Undo onto its own row.
    // Android largest text (eng14, 720x1600 px at 2 px per dp, so dp = px / 2): the panel's top is 525.5, the snackbar
    // container is 140 tall and the window is 800 dp, so it FITS above the panel and the fall-back is not reached on this device. Rows (px/2):
    // Rename [589.5,631.5], Make private [631.5,673.5], Save a copy [673.5,715.5], Delete [723.5,765.5].
    it('sits above the panel on Android at largest text, clear of every row', () => {
        windowNow.height = ANDROID_WINDOW_HEIGHT;
        render(tree());
        layOutMenu({ panel: ANDROID_WINDOW_HEIGHT - 525.5, content: 500, viewport: 500 });

        const { snackbar, undo } = showSnackbar(140);
        const rows: Frame[] = [
            { top: 589.5, bottom: 631.5 },
            { top: 631.5, bottom: 673.5 },
            { top: 673.5, bottom: 715.5 },
            { top: 723.5, bottom: 765.5 },
        ];

        expect(snackbar).toStrictEqual({ top: 525.5 - 16 - 140, bottom: 525.5 - 16 });

        for (const row of rows) {
            expect(intersects(snackbar, row)).toBe(false);
            expect(intersects(undo, row)).toBe(false);
        }
    });

    // staff MUST 1: `KeyboardLift` pads the panel by the keyboard, so the panel's bottom is not the window foot. With the
    // keyboard up the snackbar keeps the window foot (as on main) and is neither placed above the panel nor held.
    it('keeps the window foot, and never holds, while the keyboard is up', () => {
        keyboard.shown = true;
        render(tree());
        layOutMenu({ panel: WINDOW_HEIGHT - 145, content: 600, viewport: 600 });

        const { snackbar } = showSnackbar(157);
        const box = present(document.querySelector<HTMLElement>('[name="SnackbarOutletBox"]'), 'snackbar box');

        expect(snackbar.bottom).toBe(WINDOW_HEIGHT - BOTTOM_INSET - 16);
        expect(resolvedStyle(box, 'opacity')).toBe('1');
    });

    it('keeps the window foot when the content scrolls and there is no footer', () => {
        render(tree());
        layOutMenu({ panel: 700, content: 900, viewport: 600 });

        const { snackbar } = showSnackbar(60);

        expect(snackbar.bottom).toBe(WINDOW_HEIGHT - BOTTOM_INSET - 16);
    });
});

// po's rule (rev 2, G6 final): while a snackbar is HELD (the sheet leaves no room for it), the app leaving the foreground
// commits its pending action, so a kill cannot lose an action the cook saw confirmed. Written first, red on this head.
describe('Sheet (native): a held snackbar and the app leaving the foreground', () => {
    it('commits the pending action once when the app goes to the background while the snackbar is held', () => {
        let listener: ((state: string) => void) | undefined;

        onTimeout.mockClear();
        vi.spyOn(AppState, 'addEventListener').mockImplementation((_type, handler) => {
            listener = handler as (state: string) => void;

            return { remove: () => undefined };
        });
        render(tree());
        // The panel's top (145) leaves too little room for the 157 tall container: it is held.
        layOutMenu({ panel: WINDOW_HEIGHT - 145, content: 600, viewport: 600 });
        showSnackbar(157);

        // Held, its timer is paused: a minute passes and nothing commits.
        act(() => {
            vi.advanceTimersByTime(60_000);
        });

        expect(onTimeout).not.toHaveBeenCalled();

        // Leaving the foreground commits it at once, and only once.
        act(() => {
            listener?.('background');
        });

        expect(onTimeout).toHaveBeenCalledTimes(1);

        act(() => {
            listener?.('background');
            vi.advanceTimersByTime(60_000);
        });

        expect(onTimeout).toHaveBeenCalledTimes(1);
    });
});

// qse (rev 2 lifecycle row): the app's states arrive in sequences, and a held snackbar commits ONCE in total, not once
// per state.
describe.each([
    ['inactive then background', ['inactive', 'background']],
    ['inactive, active, then background', ['inactive', 'active', 'background']],
])('Sheet (native): a held snackbar through %s', (_name, states) => {
    it('commits exactly once in total', () => {
        let listener: ((state: string) => void) | undefined;

        onTimeout.mockClear();
        vi.spyOn(AppState, 'addEventListener').mockImplementation((_type, handler) => {
            listener = handler as (state: string) => void;

            return { remove: () => undefined };
        });
        render(tree());
        layOutMenu({ panel: WINDOW_HEIGHT - 145, content: 600, viewport: 600 });
        showSnackbar(157);

        for (const state of states) {
            act(() => {
                listener?.(state);
            });
        }

        // At once, with no timer run: it is the app leaving that commits it, not the six seconds.
        expect(onTimeout).toHaveBeenCalledTimes(1);

        act(() => {
            vi.advanceTimersByTime(60_000);
        });

        expect(onTimeout).toHaveBeenCalledTimes(1);
    });
});

// Hold ownership (redteam H2): the hold ends and the timer runs after the sheet closes, by every route. The reason is
// keyed by the outlet's token, so a close that unmounts the outlet before any callback cannot leave the timer paused.
describe.each([
    ['the scrim', () => fireEvent.click(scrimOfDialog())],
    [
        'a drag down',
        () => {
            act(() => {
                swipe.dismiss?.();
            });
        },
    ],
    ['Android back', () => fireEvent.keyUp(document, { key: 'Escape' })],
    ['a programmatic close', () => fireEvent.click(screen.getByRole('button', { name: 'close it' }))],
])('Sheet (native): a held snackbar after the sheet closes by %s', (_name, close) => {
    it('returns to the page, unheld, with its timer running', () => {
        onTimeout.mockClear();
        render(<ControlledMenu />);
        layOutMenu({ panel: WINDOW_HEIGHT - 145, content: 600, viewport: 600 });
        showSnackbar(157);
        act(() => {
            vi.advanceTimersByTime(60_000);
        });

        // Held: a minute passed and nothing committed.
        expect(onTimeout).not.toHaveBeenCalled();

        close();
        act(() => {
            vi.advanceTimersByTime(7000);
        });

        expect(onTimeout).toHaveBeenCalledTimes(1);
    });
});

function scrimOfDialog(): Element {
    let node: Element | null = present(
        screen.getByRole('heading', { name: 'Collection' }).closest<HTMLElement>('[role="dialog"]'),
        'dialog',
    );

    while (node !== null && node.previousElementSibling === null) {
        node = node.parentElement;
    }

    return present(node?.previousElementSibling as HTMLElement | null, 'scrim');
}

/** A sheet the host controls, as a screen does: every close route asks, and the screen answers by closing it. */
function ControlledMenu(): JSX.Element {
    const [open, setOpen] = useState(true);

    return (
        <SnackbarHost>
            <Sheet open={open} onOpenChange={setOpen} title="Collection" closeLabel="Close" size="content">
                <Menu />
            </Sheet>
            <Pressable
                accessibilityRole="button"
                onPress={() => {
                    setOpen(false);
                }}
            >
                <Text>close it</Text>
            </Pressable>
        </SnackbarHost>
    );
}
