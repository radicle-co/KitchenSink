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

const WINDOW_HEIGHT = 800;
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
                sheetFacts={{ footerHeight: 0, panelHeight: PANEL, contentScrolls: false }}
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

describe('SnackbarOutlet: the placement follows the height the outlet measures', () => {
    it('sits one gap above the panel when the measured snackbar fits above it', () => {
        expect(resolvedStyle(regionWith(FITS), 'bottom')).toBe(`${String(PANEL + 16)}px`);
    });

    // Same facts, one dp taller: only the measured height differs, so a height read from anywhere else cannot pass both.
    it('goes to the window top, at the top inset, when the measured snackbar is one dp too tall to fit', () => {
        const region = regionWith(FITS + 1);

        expect(resolvedStyle(region, 'top')).toBe(`${String(STUB_INSETS.top)}px`);
        expect(WINDOW_HEIGHT - PANEL).toBeGreaterThan(0);
    });

    it('is hidden before the snackbar has been measured', () => {
        const region = regionWith(0);

        expect(resolvedStyle(region, 'opacity')).toBe('0');
    });
});
