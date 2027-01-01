/**
 * The clearance the native host publishes while an open window draws the snackbar (plan 0014 U1, AE7): none.
 *
 * Mutation lens: draw the snackbar in the host's region under an outlet too, and the test below fails.
 */
import { resizeObserver, reportResizeOf } from '../../testing/resizeObserver.js';

import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { useContext, type JSX } from 'react';
import { Pressable, Text } from 'react-native';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { render } from '../../testing/tamaguiTesting.native.js';
import { SnackbarClearanceContext } from '../snackbarClearanceContext.js';
import { SnackbarHost } from '../SnackbarHost.native.js';
import { SnackbarOutlet } from '../SnackbarOutlet.native.js';
import { useSnackbar } from '../useSnackbar.js';

/** jsdom lays nothing out: a status region is 52 dp tall while it holds text, and empty otherwise. */
beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
        return this.getAttribute('role') === 'status' && this.textContent !== '' ? 52 : 0;
    });
});

afterEach(() => {
    cleanup();
    resizeObserver.observed.clear();
    vi.useRealTimers();
    vi.restoreAllMocks();
});

function Screen(): JSX.Element {
    const { show } = useSnackbar();

    return (
        <Pressable accessibilityRole="button" onPress={() => show({ message: 'Saved' })}>
            <Text>{`clearance ${String(useContext(SnackbarClearanceContext))}`}</Text>
        </Pressable>
    );
}

/** react-native-web reports a layout on a timer after the observer fires. */
const layOut = (): void => {
    act(() => {
        reportResizeOf(resizeObserver.observed);
        vi.advanceTimersByTime(100);
    });
};

const tree = (windowOpen: boolean): JSX.Element => (
    <SnackbarHost>
        <Screen />
        {windowOpen ? <SnackbarOutlet presenting depth={1} /> : null}
    </SnackbarHost>
);

describe('SnackbarHost (native): the clearance under an open window', () => {
    it('publishes the bar on the page, and nothing while a window draws it', () => {
        const { rerender } = render(tree(false));
        fireEvent.click(screen.getByRole('button'));
        layOut();

        expect(screen.getByRole('button').textContent).toBe('clearance 52');

        rerender(tree(true));
        layOut();

        expect(screen.getByRole('button').textContent).toBe('clearance 0');
    });
});
