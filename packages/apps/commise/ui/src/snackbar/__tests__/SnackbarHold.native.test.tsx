/**
 * A held snackbar (M566 group 1 rev 2, designer's G6 final ruling): when a non-scrolling sheet leaves no room above it,
 * the outlet keeps the snackbar mounted but unseen, and the host pauses its timer; it is released, with the time it had
 * left, when the sheet closes or room appears. Real host, real outlet; the sheet's facts are served by the test.
 *
 * Geometry: window 800 (the mock below), the test stub's insets (top 24, bottom 16). A snackbar 60 tall needs 60 + 16 +
 * 24 = 100 above the panel: a panel 700 tall (100 above it) fits, 701 holds.
 */
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { AccessibilityInfo, AppState, Pressable, Text } from 'react-native';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { JSX } from 'react';

import { stubBoundingRects } from '../../testing/boundingRects.js';
import { render, resolvedStyle } from '../../testing/tamaguiTesting.native.js';
import type { SnackbarSheetFacts } from '../snackbarLift.js';
import { SnackbarHost } from '../SnackbarHost.native.js';
import { SnackbarOutlet } from '../SnackbarOutlet.native.js';
import { useSnackbar } from '../useSnackbar.js';

vi.mock('react-native', async (importOriginal) => {
    const actual = await importOriginal<typeof import('react-native')>();

    return { ...actual, useWindowDimensions: () => ({ ...actual.useWindowDimensions(), width: 390, height: 800 }) };
});

const FITS: SnackbarSheetFacts = { footerHeight: 0, panelHeight: 700, contentScrolls: false };
const HOLDS: SnackbarSheetFacts = { ...FITS, panelHeight: 701 };
const DURATION = 6000;

const onTimeout = vi.fn();
let restoreRects: (() => void) | undefined;
let screenReader = false;
let appListener: ((state: string) => void) | undefined;

beforeEach(() => {
    onTimeout.mockClear();
    screenReader = false;
    appListener = undefined;
    restoreRects = stubBoundingRects((element) =>
        element.getAttribute('name') === 'SnackbarOutletBox' ? { width: 300, height: 60 } : undefined,
    );
    vi.useFakeTimers();
    vi.spyOn(AccessibilityInfo, 'isScreenReaderEnabled').mockImplementation(() => Promise.resolve(screenReader));
    vi.spyOn(AppState, 'addEventListener').mockImplementation((_type, handler) => {
        appListener = handler as (state: string) => void;

        return { remove: () => undefined };
    });
});

afterEach(() => {
    restoreRects?.();
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
});

function Shower({ message = 'Done' }: { readonly message?: string }): JSX.Element {
    const { show } = useSnackbar();

    return (
        <Pressable accessibilityRole="button" onPress={() => show({ message, onTimeout })}>
            <Text>{`show ${message}`}</Text>
        </Pressable>
    );
}

/** The window opened from the page, and one opened above it; `null` is a window that is not open. */
function Windows({
    outer,
    inner = null,
}: {
    readonly outer: SnackbarSheetFacts | null;
    readonly inner?: SnackbarSheetFacts | null;
}): JSX.Element {
    return (
        <SnackbarHost>
            {outer === null ? null : <SnackbarOutlet presenting depth={1} sheetFacts={outer} />}
            {inner === null ? null : <SnackbarOutlet presenting depth={2} sheetFacts={inner} />}
            <Shower />
        </SnackbarHost>
    );
}

const tick = (ms: number): void => {
    act(() => {
        vi.advanceTimersByTime(ms);
    });
};

/** Shows the snackbar and lets the box measure. */
function show(): void {
    fireEvent.click(screen.getByRole('button', { name: 'show Done' }));
    tick(500);
}

const box = (): HTMLElement | null => document.querySelector<HTMLElement>('[name="SnackbarOutletBox"]');

const isSeen = (): boolean => {
    const node = box();

    return node !== null && resolvedStyle(node, 'opacity') === '1' && node.getAttribute('aria-hidden') !== 'true';
};

describe('a held snackbar', () => {
    it('is unseen and its timer is paused: a minute passes and nothing commits', () => {
        render(<Windows outer={HOLDS} />);
        show();

        expect(isSeen()).toBe(false);
        tick(60_000);

        expect(box()).not.toBeNull();
        expect(onTimeout).not.toHaveBeenCalled();
    });

    it('is released when room appears, and times out after the time it had left, not a fresh six seconds', () => {
        const { rerender } = render(<Windows outer={HOLDS} />);

        show();
        tick(60_000);
        rerender(<Windows outer={FITS} />);
        tick(0);

        expect(isSeen()).toBe(true);
        // Held after at most 500 ms of its 6000: at least 5500 are left, at most 6000 in all.
        tick(DURATION - 500 - 1);

        expect(onTimeout).not.toHaveBeenCalled();
        tick(501);

        expect(onTimeout).toHaveBeenCalledTimes(1);
    });

    it('does not resume a timer the screen reader paused when the hold is released', async () => {
        screenReader = true;
        const { rerender } = render(<Windows outer={HOLDS} />);

        // The reader's state arrives as a promise.
        await act(async () => {
            await Promise.resolve();
        });

        show();
        rerender(<Windows outer={FITS} />);
        tick(60_000);

        expect(isSeen()).toBe(true);
        expect(onTimeout).not.toHaveBeenCalled();
    });

    it('keeps the same snackbar node across hold and release, so nothing is announced again', () => {
        const { rerender } = render(<Windows outer={FITS} />);

        show();
        const before = box();
        const region = before?.parentElement;

        rerender(<Windows outer={HOLDS} />);
        tick(0);

        expect(box()).toBe(before);
        expect(box()?.parentElement).toBe(region);

        rerender(<Windows outer={FITS} />);
        tick(0);

        expect(box()).toBe(before);
    });

    // Hold ownership (redteam H2): the reason belongs to the outlet's token and goes when the outlet unregisters.
    it('releases the timer when the holding window closes, whatever route closed it', () => {
        const { rerender } = render(<Windows outer={HOLDS} />);

        show();
        rerender(<Windows outer={null} />);
        tick(DURATION);

        expect(onTimeout).toHaveBeenCalledTimes(1);
    });

    it('does not let a window underneath keep the timer paused when the one above places the snackbar', () => {
        render(<Windows outer={HOLDS} inner={FITS} />);
        show();

        expect(isSeen()).toBe(true);
        tick(DURATION);

        expect(onTimeout).toHaveBeenCalledTimes(1);
    });

    it('releases a snackbar a window held when a window above it opens and places the snackbar', () => {
        const { rerender } = render(<Windows outer={HOLDS} />);

        show();
        rerender(<Windows outer={HOLDS} inner={FITS} />);
        tick(0);

        expect(isSeen()).toBe(true);
        tick(DURATION);

        expect(onTimeout).toHaveBeenCalledTimes(1);
    });

    it('holds again, and pauses, when the window above closes and the one underneath holds', () => {
        const { rerender } = render(<Windows outer={HOLDS} inner={FITS} />);

        show();
        rerender(<Windows outer={HOLDS} />);
        tick(60_000);

        expect(onTimeout).not.toHaveBeenCalled();
    });
});

describe('the app leaving the foreground', () => {
    // The app switcher is `inactive` on iOS, and a kill from it never reaches `background`: `inactive` alone commits.
    it('commits a held snackbar once, on inactive alone, and never again', () => {
        render(<Windows outer={HOLDS} />);
        show();

        act(() => {
            appListener?.('inactive');
        });

        expect(onTimeout).toHaveBeenCalledTimes(1);
        act(() => {
            appListener?.('background');
        });
        tick(60_000);

        expect(onTimeout).toHaveBeenCalledTimes(1);
        expect(box()).toBeNull();
    });

    it('does not commit a snackbar that is not held', () => {
        render(<Windows outer={FITS} />);
        show();

        expect(appListener).toBeUndefined();
    });

    it('does not commit a held snackbar while the app stays in the foreground', () => {
        render(<Windows outer={HOLDS} />);
        show();
        act(() => {
            appListener?.('active');
        });

        expect(onTimeout).not.toHaveBeenCalled();
    });

    it('commits the older snackbar once when a newer replaces it while held, and holds the newer', () => {
        render(<Windows outer={HOLDS} />);
        show();
        fireEvent.click(screen.getByRole('button', { name: 'show Done' }));
        tick(500);

        expect(onTimeout).toHaveBeenCalledTimes(1);
        expect(isSeen()).toBe(false);
        tick(60_000);

        expect(onTimeout).toHaveBeenCalledTimes(1);
    });

    // Unmount is not a commit in the host today (a consumer such as `useMemberRemoval` commits on leave itself), and
    // holding must not change that: never lost, never early.
    it.each([
        ['held', HOLDS],
        ['not held', FITS],
    ])('treats unmount of the host as today when the snackbar is %s: the host commits nothing', (_name, facts) => {
        const { unmount } = render(<Windows outer={facts} />);

        show();
        unmount();
        tick(60_000);

        expect(onTimeout).not.toHaveBeenCalled();
    });
});
