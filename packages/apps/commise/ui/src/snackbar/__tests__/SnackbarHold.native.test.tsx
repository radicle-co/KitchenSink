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
import { useContext, useEffect, type JSX } from 'react';

import { stubBoundingRects } from '../../testing/boundingRects.js';
import { render, resolvedStyle } from '../../testing/tamaguiTesting.native.js';
import type { SnackbarSheetFacts } from '../snackbarLift.js';
import { SnackbarHost } from '../SnackbarHost.native.js';
import { SnackbarOutletContext, type SnackbarOutlets } from '../snackbarOutletContext.js';
import { SnackbarOutlet } from '../SnackbarOutlet.native.js';
import { useSnackbar } from '../useSnackbar.js';

vi.mock('react-native', async (importOriginal) => {
    const actual = await importOriginal<typeof import('react-native')>();

    return { ...actual, useWindowDimensions: () => ({ ...actual.useWindowDimensions(), width: 390, height: 800 }) };
});

const FITS: SnackbarSheetFacts = { footerHeight: 0, panelHeight: 700, measured: true, contentScrolls: false };
const HOLDS: SnackbarSheetFacts = { ...FITS, panelHeight: 701 };
const DURATION = 6000;

const onTimeout = vi.fn();
let restoreRects: (() => void) | undefined;
let screenReader = false;
let appListener: ((state: string) => void) | undefined;

beforeEach(() => {
    onTimeout.mockClear();
    onOtherTimeout.mockClear();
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

const onOtherTimeout = vi.fn();

function Shower({
    message = 'Done',
    commit = onTimeout,
}: {
    readonly message?: string;
    readonly commit?: () => void;
}): JSX.Element {
    const { show } = useSnackbar();

    return (
        <Pressable accessibilityRole="button" onPress={() => show({ message, onTimeout: commit })}>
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
            <Shower message="Other" commit={onOtherTimeout} />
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

    // t1 is fixed: shown at 0, held at exactly 2000 ms, released later. A resume with a fresh six seconds, or one that
    // forgets the time already spent, times out at the wrong tick.
    it('is released when room appears, and times out after exactly the duration minus t1', () => {
        const T1 = 2000;
        const { rerender } = render(<Windows outer={FITS} />);

        show();
        tick(T1 - 500);
        rerender(<Windows outer={HOLDS} />);
        tick(0);

        expect(isSeen()).toBe(false);
        tick(60_000);
        rerender(<Windows outer={FITS} />);
        tick(0);

        expect(isSeen()).toBe(true);
        tick(DURATION - T1 - 1);

        expect(onTimeout).not.toHaveBeenCalled();
        tick(1);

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

        // Held: the same node, hidden from assistive tech, so the page's own announcement is not spoken twice.
        expect(box()).toBe(before);
        expect(box()?.parentElement).toBe(region);
        expect(box()?.getAttribute('aria-hidden')).toBe('true');

        rerender(<Windows outer={FITS} />);
        tick(0);

        // Released: the same node, no longer hidden, so the live region reports it appearing once.
        expect(box()).toBe(before);
        expect(box()?.getAttribute('aria-hidden')).not.toBe('true');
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
        fireEvent.click(screen.getByRole('button', { name: 'show Other' }));
        tick(500);

        expect(onTimeout).toHaveBeenCalledTimes(1);
        expect(onOtherTimeout).not.toHaveBeenCalled();
        expect(isSeen()).toBe(false);
        tick(60_000);

        expect(onOtherTimeout).not.toHaveBeenCalled();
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

/**
 * Hold ownership at the HOST (redteam H2). These tests drive the host's outlet seam directly, with no `SnackbarOutlet`,
 * so the outlet never sends `hold(false)` itself: only the host can clear a reason or ignore a non-top outlet's.
 */
describe('the host alone: hold reasons are keyed by outlet token', () => {
    let seam: SnackbarOutlets | null = null;

    function Probe(): JSX.Element {
        const context = useContext(SnackbarOutletContext);

        // The seam is read by the test's own calls, after render: a subscription to the context, not render output.
        useEffect(() => {
            seam = context;
        }, [context]);

        return <Shower />;
    }

    const holdNow = (token: string, held: boolean): void => {
        const { hold } = seamNow();

        if (hold === undefined) {
            throw new Error('The native host offers no hold.');
        }

        hold(token, held);
    };

    const seamNow = (): SnackbarOutlets => {
        if (seam === null) {
            throw new Error('The probe is outside a host.');
        }

        return seam;
    };

    function mountAndShow(): void {
        seam = null;
        render(
            <SnackbarHost>
                <Probe />
            </SnackbarHost>,
        );
        act(() => {
            fireEvent.click(screen.getByRole('button', { name: 'show Done' }));
        });
    }

    it('resumes the timer when the holding outlet unregisters without ever releasing', () => {
        mountAndShow();
        let unregister = (): void => undefined;

        act(() => {
            unregister = seamNow().register({ token: 'a', depth: 1 });
        });
        act(() => {
            holdNow('a', true);
        });
        tick(60_000);

        expect(onTimeout).not.toHaveBeenCalled();

        act(() => {
            unregister();
        });
        // The same token comes back (a window reopening reuses nothing, but a stale reason must not outlive its outlet).
        act(() => {
            seamNow().register({ token: 'a', depth: 1 });
        });
        tick(DURATION);

        expect(onTimeout).toHaveBeenCalledTimes(1);
    });

    it('does not pause for a lower outlet that holds while the top outlet does not', () => {
        mountAndShow();

        act(() => {
            seamNow().register({ token: 'a', depth: 1 });
            seamNow().register({ token: 'b', depth: 2 });
        });
        act(() => {
            holdNow('a', true);
        });
        tick(DURATION);

        expect(onTimeout).toHaveBeenCalledTimes(1);
    });

    it('pauses for the top outlet that holds', () => {
        mountAndShow();

        act(() => {
            seamNow().register({ token: 'a', depth: 1 });
            seamNow().register({ token: 'b', depth: 2 });
        });
        act(() => {
            holdNow('b', true);
        });
        tick(60_000);

        expect(onTimeout).not.toHaveBeenCalled();
    });
});
