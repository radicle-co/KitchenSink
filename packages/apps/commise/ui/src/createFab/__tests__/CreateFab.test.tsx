/**
 * The web CreateFab (buildSpec §3.4): named by its label in every form; extended at the top, a disc while a phone
 * scrolls down; hidden with the keyboard and while it yields; a disc when its label takes more than half the window;
 * gone from 840 (the sidebar holds it); solid `action` (D13: web is never glass).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

import { ScrollHost } from '../../scrollHost/ScrollHost.js';
import { SnackbarHost } from '../../snackbar/SnackbarHost.js';
import { useSnackbar } from '../../snackbar/useSnackbar.js';
import { CreateFab } from '../CreateFab.js';

let coarse = false;
let twinWidth = 100;
let statusHeight = 0;

beforeEach(() => {
    coarse = false;
    twinWidth = 100;
    statusHeight = 0;
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: coarse && query === '(pointer: coarse)' }));
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 0 });
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
        const width = this.getAttribute('aria-hidden') === 'true' ? twinWidth : 0;

        const height = this.getAttribute('role') === 'status' ? statusHeight : 0;

        return { width, height, top: 0, left: 0, right: width, bottom: 0, x: 0, y: 0, toJSON: () => ({}) };
    });
});

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

const renderFab = (yielded = false, onPress = vi.fn()) =>
    render(
        <ScrollHost>
            <input aria-label="Search your recipes" />
            <CreateFab label="New recipe" icon="plus" onPress={onPress} yielded={yielded} />
        </ScrollHost>,
    );

const fab = (): HTMLElement => screen.getByRole('button', { name: 'New recipe' });

describe('CreateFab (web)', () => {
    it('is a button named by its label that runs the create action', () => {
        const onPress = vi.fn();
        renderFab(false, onPress);

        fireEvent.click(fab());

        expect(onPress).toHaveBeenCalledOnce();
        expect(fab().getAttribute('data-presentation')).toBe('extended');
        // #642: the page reserves the button's room only while this marker is in it.
        expect(fab().hasAttribute('data-foot-float')).toBe(true);
    });

    it('shrinks to a disc while a phone scrolls down, keeping its name, and grows back on scroll up', async () => {
        renderFab();

        act(() => {
            Object.defineProperty(window, 'scrollY', { configurable: true, value: 600 });
            window.dispatchEvent(new Event('scroll'));
        });
        await waitFor(() => expect(fab().getAttribute('data-presentation')).toBe('icon'));
        expect(screen.getByText('New recipe', { selector: '.sr-only' })).toBeTruthy();

        act(() => {
            Object.defineProperty(window, 'scrollY', { configurable: true, value: 200 });
            window.dispatchEvent(new Event('scroll'));
        });
        await waitFor(() => expect(fab().getAttribute('data-presentation')).toBe('extended'));
    });

    it('hides while the on-screen keyboard is open', () => {
        coarse = true;
        renderFab();

        act(() => screen.getByLabelText('Search your recipes').focus());

        expect(screen.queryByRole('button', { name: 'New recipe' })).toBeNull();
        expect(document.querySelector('[data-foot-float]')).toBeNull();
    });

    it('stays while it has focus when it must yield, and goes once focus leaves', () => {
        const tree = (yielded: boolean) => (
            <ScrollHost>
                <input aria-label="Search your recipes" />
                <CreateFab label="New recipe" icon="plus" onPress={vi.fn()} yielded={yielded} />
            </ScrollHost>
        );
        const { rerender } = render(tree(false));

        act(() => fab().focus());
        rerender(tree(true));
        expect(fab().getAttribute('data-presentation')).toBe('extended');

        act(() => screen.getByRole('textbox', { name: 'Search your recipes' }).focus());
        expect(screen.queryByRole('button', { name: 'New recipe' })).toBeNull();
    });

    it('is not drawn while it yields', () => {
        renderFab(true);

        expect(screen.queryByRole('button', { name: 'New recipe' })).toBeNull();
    });

    it('stays a disc when its label is wider than half the window', async () => {
        twinWidth = 250;
        renderFab();

        await waitFor(() => expect(fab().getAttribute('data-presentation')).toBe('icon'));
    });

    it('is a solid action surface at the trailing corner, above the bottom chrome, and gone from 840', () => {
        renderFab();

        expect(fab().className).toContain('bg-action');
        expect(fab().className).toContain('end-4');
        expect(fab().style.bottom).toBe('calc(var(--bottom-chrome,0px) + var(--fab-bottom-margin) + 0px)');
        // The margin is the theme's `--fab-bottom-margin`, the same constant native rests at, never a raw rem.
        expect(fab().style.bottom).not.toMatch(/\d(?:\.\d+)?rem/u);
        expect(fab().className).toContain('nav:hidden');
    });
});

// Bug sweep P7, web parity: below `nav` the full-width snackbar sits over the button's corner. The host publishes the
// showing bar's height; the button rises above it by that plus 8 and comes back down when the bar goes.
describe('CreateFab (web) — clear of a showing snackbar', () => {
    function Opener() {
        const { show } = useSnackbar();

        return (
            <button
                type="button"
                onClick={() =>
                    show({ message: 'Recipe deleted', action: { label: 'Undo', onAction: () => undefined } })
                }
            >
                open snackbar
            </button>
        );
    }

    const renderWithHost = () =>
        render(
            <SnackbarHost>
                <ScrollHost>
                    <Opener />
                    <CreateFab label="New recipe" icon="plus" onPress={vi.fn()} />
                </ScrollHost>
            </SnackbarHost>,
        );

    it('stays at its resting place when no snackbar shows', () => {
        statusHeight = 56;
        renderWithHost();

        expect(fab().style.bottom).toBe('calc(var(--bottom-chrome,0px) + var(--fab-bottom-margin) + 0px)');
    });

    it('rises above a showing snackbar by its height plus 8, and comes back down when it goes', () => {
        statusHeight = 56;
        renderWithHost();

        fireEvent.click(screen.getByRole('button', { name: 'open snackbar' }));
        expect(fab().style.bottom).toBe('calc(var(--bottom-chrome,0px) + var(--fab-bottom-margin) + 64px)');

        fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
        expect(fab().style.bottom).toBe('calc(var(--bottom-chrome,0px) + var(--fab-bottom-margin) + 0px)');
    });

    // Below 400 px of window height the button is an ordinary control in the page header (designer ruling, web only). The
    // jsdom window has no media queries, so what can be pinned is that no unconditional class takes it out of the flow.
    it('is in normal flow with no shadow until the fab-floats variant applies', () => {
        renderFab();
        const classes = fab().className.split(' ');

        for (const out of ['fixed', 'absolute', 'sticky', 'shadow-lg']) {
            expect(classes).not.toContain(out);
        }
    });
});

describe('CreateFab (web) — a focus request', () => {
    it('takes focus when asked and says so once, which is how a sheet gives focus back to its opener', () => {
        const handled = vi.fn();
        render(
            <CreateFab
                label="New recipe"
                icon="plus"
                onPress={vi.fn()}
                focusRequested
                onFocusRequestHandled={handled}
            />,
        );

        expect(document.activeElement).toBe(fab());
        expect(handled).toHaveBeenCalledOnce();
    });

    it('does not take focus unless asked', () => {
        render(<CreateFab label="New recipe" icon="plus" onPress={vi.fn()} />);

        expect(document.activeElement).not.toBe(fab());
    });
});
