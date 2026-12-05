/**
 * The outlet places the snackbar from ITS OWN measured height (redteam G1 and G3): while a window is open the host's
 * region draws nothing, so a height read from the host is 0 or stale there. The snackbar's height is the one the outlet
 * measures around the snackbar it draws, and the placement follows it.
 *
 * The facts are a menu sheet that does not scroll, 400 tall in an 800 tall window (top inset 24, bottom 16: the test
 * stub's). Space above the panel is 400, so a snackbar fits above it up to 400 - 16 - 24 = 360 tall.
 */
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { AccessibilityInfo, Pressable, Text } from 'react-native';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { JSX } from 'react';

import { stubBoundingRects } from '../../testing/boundingRects.js';
import { STUB_INSETS } from '../../testing/safeAreaContext.native.js';
import { render, resolvedStyle } from '../../testing/tamaguiTesting.native.js';
import { SnackbarHost } from '../SnackbarHost.native.js';
import { SnackbarOutlet } from '../SnackbarOutlet.native.js';
import { useSnackbar } from '../useSnackbar.js';

const PANEL = 400;
const FITS = PANEL - 16 - STUB_INSETS.top;

vi.mock('react-native', async (importOriginal) => {
    const actual = await importOriginal<typeof import('react-native')>();

    return { ...actual, useWindowDimensions: () => ({ ...actual.useWindowDimensions(), width: 390, height: 800 }) };
});

let boxHeight = 0;
let restoreRects: (() => void) | undefined;

beforeEach(() => {
    restoreRects = stubBoundingRects((element) =>
        element.getAttribute('name') === 'SnackbarOutletBox' ? { width: 300, height: boxHeight } : undefined,
    );
    vi.useFakeTimers();
    vi.spyOn(AccessibilityInfo, 'isScreenReaderEnabled').mockImplementation(() => Promise.resolve(false));
});

afterEach(() => {
    restoreRects?.();
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
});

function Shower(): JSX.Element {
    const { show } = useSnackbar();

    return (
        <Pressable accessibilityRole="button" onPress={() => show({ message: 'Done' })}>
            <Text>show</Text>
        </Pressable>
    );
}

/** Shows a snackbar measured at `height` in a window holding a non-scrolling menu sheet; returns the outlet's region. */
function regionWith(height: number): HTMLElement {
    boxHeight = height;
    render(
        <SnackbarHost>
            <SnackbarOutlet
                presenting
                depth={1}
                sheetFacts={{ footerHeight: 0, panelHeight: PANEL, measured: true, contentScrolls: false }}
            />
            <Shower />
        </SnackbarHost>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'show' }));
    act(() => {
        vi.advanceTimersByTime(500);
    });

    const region = screen.getAllByRole('status').find((node) => node.getAttribute('name') === 'SnackbarOutletRegion');

    if (region === undefined) {
        throw new Error('The outlet drew no status region.');
    }

    return region;
}

/** The box around the snackbar, which the outlet hides when it holds or has not measured. */
function boxOf(region: HTMLElement): HTMLElement {
    const box = region.querySelector<HTMLElement>('[name="SnackbarOutletBox"]');

    if (box === null) {
        throw new Error('The outlet drew no snackbar box.');
    }

    return box;
}

describe('SnackbarOutlet: the placement follows the height the outlet measures', () => {
    it('sits one gap above the panel when the measured snackbar fits above it', () => {
        expect(resolvedStyle(regionWith(FITS), 'bottom')).toBe(`${String(PANEL + 16)}px`);
    });

    // Same facts, one dp taller: only the measured height differs, so a height read from anywhere else cannot pass both.
    it('holds the snackbar, unseen and out of reach, when the measured snackbar is one dp too tall to fit', () => {
        const box = boxOf(regionWith(FITS + 1));

        expect(resolvedStyle(box, 'opacity')).toBe('0');
        expect(resolvedStyle(box, 'pointerEvents')).toBe('none');
        expect(box.getAttribute('aria-hidden')).toBe('true');
    });

    it('shows the snackbar, in reach, when it fits', () => {
        const box = boxOf(regionWith(FITS));

        expect(resolvedStyle(box, 'opacity')).toBe('1');
        expect(box.getAttribute('aria-hidden')).not.toBe('true');
    });

    it('is hidden before the snackbar has been measured', () => {
        const box = boxOf(regionWith(0));

        expect(resolvedStyle(box, 'opacity')).toBe('0');
        // Unseen means out of reach too, not only transparent: it cannot be tapped or read for that frame.
        expect(resolvedStyle(box, 'pointerEvents')).toBe('none');
        expect(box.getAttribute('aria-hidden')).toBe('true');
    });
});
