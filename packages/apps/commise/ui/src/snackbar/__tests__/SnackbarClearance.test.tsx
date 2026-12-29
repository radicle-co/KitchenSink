/**
 * The clearance the web host publishes while an open window draws the snackbar (plan 0014 U1, AE7): none. The window's
 * outlet takes the snackbar, so the page's region is empty and the page under the window makes no room.
 *
 * Mutation lens: draw the snackbar in the page's region under an outlet too, or publish a height that is not the
 * region's, and a test below fails.
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useContext, useEffect, type JSX } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PopupInsetsRegistryContext } from '../../popupInsets/popupInsetsRegistry.js';
import { resizeObserver, reportResizeOf } from '../../testing/resizeObserver.js';
import { SnackbarClearanceContext } from '../snackbarClearanceContext.js';
import { SnackbarHost } from '../SnackbarHost.js';
import { SnackbarOutlet } from '../SnackbarOutlet.js';
import { useSnackbar } from '../useSnackbar.js';

/** jsdom lays nothing out: a status region is 52 px tall while it holds text, and empty otherwise. */
beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
        return new DOMRect(0, 0, 0, this.getAttribute('role') === 'status' && this.textContent !== '' ? 52 : 0);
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
        // Before the region is measured again: the window's outlet has the bar, whatever the last height was.
        expect(blockNow()).toBe('0px');
        layOut();

        expect(screen.getByRole('button').textContent).toBe('clearance 0');
        expect(screen.getAllByText('Saved')).toHaveLength(1);
        // A window's snackbar takes no page room.
        expect(blockNow()).toBe('0px');
        expect(document.documentElement.style.getPropertyValue('--snackbar-room')).toBe('0px');
    });
});

describe('SnackbarHost (web): the room it asks for', () => {
    const box = (top: number, height: number, left = 0, right = 400): DOMRect =>
        new DOMRect(left, top, right - left, height);
    let chromeHeight = 0;
    let column = { left: 0, right: 0 };
    let moveChrome = (): void => undefined;

    /** A bar 52 px tall that stands where the region's `bottom` puts it, and one button at 560 px. */
    beforeEach(() => {
        chromeHeight = 0;
        column = { left: 0, right: 0 };
        // jsdom's window has no height, which would put every control below the fold.
        vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(800);
        vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
            if (this.tagName === 'BUTTON' && this.textContent === 'Save') {
                return box(560, 40);
            }

            const region = this.closest<HTMLElement>('[role="status"]');

            if (region === null || region.textContent === '') {
                return box(0, 0);
            }

            const placed = box(700 - Number.parseFloat(region.style.bottom), 52);
            const left = Number.parseFloat(region.style.left);
            const right = 400 - Number.parseFloat(region.style.right);

            return this === region ? placed : box(placed.top, placed.height, left, right);
        });
    });

    function Chrome(): null {
        const registry = useContext(PopupInsetsRegistryContext);

        useEffect(
            () =>
                registry?.register({
                    token: 'page',
                    depth: 1,
                    read: () => ({ top: 0, bottom: chromeHeight }),
                    column: () => column,
                    watch: (changed) => {
                        moveChrome = changed;

                        return () => undefined;
                    },
                }),
            [registry],
        );

        return null;
    }

    function Page(): JSX.Element {
        const { show } = useSnackbar();

        return (
            <main data-snackbar-page="">
                <button type="button" onClick={() => show({ message: 'Saved' })}>
                    Save
                </button>
            </main>
        );
    }

    const renderPage = () =>
        render(
            <SnackbarHost>
                <Chrome />
                <Page />
            </SnackbarHost>,
        );

    it('reveals the focused control when the bar moves over it at the same height', () => {
        renderPage();
        const save = screen.getByRole('button', { name: 'Save' });
        const scrolled = vi.fn();
        save.scrollIntoView = scrolled;
        save.focus();
        fireEvent.click(save);
        layOut();

        expect(scrolled).not.toHaveBeenCalled();

        chromeHeight = 100;
        act(() => {
            moveChrome();
        });

        expect(scrolled).toHaveBeenCalledTimes(1);
    });

    it.each([
        ['left', { left: 500, right: 0 }],
        ['right', { left: 0, right: 500 }],
    ])('reveals the focused control when the bar moves over it from the %s', (_side, beside) => {
        column = beside;
        renderPage();
        const save = screen.getByRole('button', { name: 'Save' });
        const scrolled = vi.fn();
        save.scrollIntoView = scrolled;
        save.focus();
        chromeHeight = 100;
        fireEvent.click(save);
        layOut();

        expect(scrolled).not.toHaveBeenCalled();

        column = { left: 0, right: 0 };
        act(() => {
            moveChrome();
        });

        expect(scrolled).toHaveBeenCalledTimes(1);
    });

    it('takes no room from the moment the bar is dismissed, before the region is measured again', () => {
        function Undoable(): JSX.Element {
            const { show } = useSnackbar();
            const undo = { label: 'Undo', onAction: () => undefined };

            return (
                <button type="button" onClick={() => show({ message: 'Saved', action: undo })}>
                    Save
                </button>
            );
        }

        render(
            <SnackbarHost>
                <Undoable />
            </SnackbarHost>,
        );
        fireEvent.click(screen.getByRole('button', { name: 'Save' }));
        layOut();

        expect(blockNow()).toBe('80px');

        fireEvent.click(screen.getByRole('button', { name: 'Undo' }));

        expect(blockNow()).toBe('0px');
    });

    it('takes its values back when the host leaves', () => {
        const { unmount } = renderPage();
        fireEvent.click(screen.getByRole('button', { name: 'Save' }));
        layOut();

        expect(blockNow()).toBe('80px');

        unmount();

        expect(blockNow()).toBe('');
        expect(document.documentElement.style.getPropertyValue('--snackbar-room')).toBe('');
    });
});
