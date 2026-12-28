/**
 * The clearance the web host publishes while an open window draws the snackbar (plan 0014 U1, AE7): none. The window's
 * outlet takes the snackbar, so the page's region is empty and the page under the window makes no room.
 *
 * Mutation lens: draw the snackbar in the page's region under an outlet too, or publish a height that is not the
 * region's, and a test below fails.
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useContext, type JSX } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { resizeObserver, reportResizeOf } from '../../testing/resizeObserver.js';
import { SnackbarClearanceContext } from '../snackbarClearanceContext.js';
import { SnackbarHost } from '../SnackbarHost.js';
import { SnackbarOutlet } from '../SnackbarOutlet.js';
import { useSnackbar } from '../useSnackbar.js';

/** jsdom lays nothing out: a status region is 52 px tall while it holds text, and empty otherwise. */
beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
        return { height: this.getAttribute('role') === 'status' && this.textContent !== '' ? 52 : 0 } as DOMRect;
    });
});

afterEach(() => {
    cleanup();
    resizeObserver.observed.clear();
    vi.restoreAllMocks();
});

function Screen(): JSX.Element {
    const { show } = useSnackbar();

    return (
        <button type="button" onClick={() => show({ message: 'Saved' })}>
            {`clearance ${String(useContext(SnackbarClearanceContext))}`}
        </button>
    );
}

const layOut = (): void => {
    act(() => {
        reportResizeOf(resizeObserver.observed);
    });
};

const blockNow = (): string => document.documentElement.style.getPropertyValue('--snackbar-block');

const tree = (windowOpen: boolean): JSX.Element => (
    <SnackbarHost>
        <Screen />
        {windowOpen ? <SnackbarOutlet depth={1} /> : null}
    </SnackbarHost>
);

describe('SnackbarHost (web): the clearance under an open window', () => {
    it('publishes the bar on the page, and nothing while a window draws it', () => {
        const { rerender } = render(tree(false));
        fireEvent.click(screen.getByRole('button'));
        layOut();

        expect(screen.getByRole('button').textContent).toBe('clearance 52');
        // 52 px of bar, the 16 px gap under it and the 12 px clearance above it.
        expect(blockNow()).toBe('80px');

        rerender(tree(true));
        layOut();

        expect(screen.getByRole('button').textContent).toBe('clearance 0');
        expect(screen.getAllByText('Saved')).toHaveLength(1);
        // A window's snackbar takes no page room.
        expect(blockNow()).toBe('0px');
        expect(document.documentElement.style.getPropertyValue('--snackbar-room')).toBe('0px');
    });
});
