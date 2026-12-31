/**
 * The box the native host publishes for the snackbar it draws (plan 0014 U3): the drawn bar's frame in the window, or
 * `null` when nothing shows or an open window draws it.
 *
 * Mutation lens: publish the region's frame, keep the last frame under an outlet, or never re-measure, and a row fails.
 */
import { resizeObserver, reportResizeOf } from '../../testing/resizeObserver.js';

import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { useContext, type JSX } from 'react';
import { Pressable, Text } from 'react-native';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { stubBoundingRects } from '../../testing/boundingRects.js';
import { render } from '../../testing/tamaguiTesting.native.js';
import { SnackbarBarContext } from '../snackbarBarContext.js';
import { SnackbarHost } from '../SnackbarHost.native.js';
import { SnackbarOutlet } from '../SnackbarOutlet.native.js';
import { useSnackbar } from '../useSnackbar.js';

let restore: () => void = () => undefined;
let barHeight = 52;

beforeEach(() => {
    vi.useFakeTimers();
    barHeight = 52;
    // Only the view around the drawn bar has a size: the region, which spans the screen, stays empty.
    restore = stubBoundingRects((element) =>
        element.parentElement?.parentElement?.getAttribute('role') === 'status'
            ? { width: 300, height: barHeight }
            : undefined,
    );
});

afterEach(() => {
    cleanup();
    resizeObserver.observed.clear();
    vi.useRealTimers();
    restore();
});

function Screen(): JSX.Element {
    const { show } = useSnackbar();

    return (
        <Pressable accessibilityRole="button" onPress={() => show({ message: 'Saved' })}>
            <Text>{JSON.stringify(useContext(SnackbarBarContext))}</Text>
        </Pressable>
    );
}

/** react-native-web reports a layout, and a measure, on a timer; the measure then resolves a promise. */
const layOut = async (): Promise<void> => {
    await act(async () => {
        reportResizeOf(resizeObserver.observed);
        await vi.advanceTimersByTimeAsync(100);
    });
};

const tree = (windowOpen: boolean): JSX.Element => (
    <SnackbarHost>
        <Screen />
        {windowOpen ? <SnackbarOutlet presenting depth={1} /> : null}
    </SnackbarHost>
);

const published = (): unknown => JSON.parse(screen.getByRole('button').textContent ?? '');

describe('SnackbarHost (native): the box of the bar it draws', () => {
    it('publishes nothing until a bar shows, then its frame, and nothing again under an open window', async () => {
        const { rerender } = render(tree(false));
        await layOut();

        expect(published()).toBeNull();

        fireEvent.click(screen.getByRole('button'));
        await layOut();

        expect(published()).toEqual({ top: 0, bottom: 52, left: 0, right: 300 });

        // A longer text or a turned phone: the next layout report brings a new box.
        barHeight = 80;
        await layOut();

        expect(published()).toEqual({ top: 0, bottom: 80, left: 0, right: 300 });

        rerender(tree(true));
        await layOut();

        expect(published()).toBeNull();

        // Back on the page, the bar is a new view: nothing is published until it is measured.
        rerender(tree(false));

        expect(published()).toBeNull();
    });
});
