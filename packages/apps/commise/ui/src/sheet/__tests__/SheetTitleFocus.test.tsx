/**
 * The web sheet's title as a focus-request target (`titleFocusId`), the twin of the phone's. A host that asks for that id
 * moves focus onto the title, and nothing else does. Mutation lens: a title that ignores the id, one that answers every
 * request, and one that claims the focus a refusing title never took each fail a row here.
 */
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createFocusRequestStore } from '../../focusRequest/focusRequestStore.js';
import { FocusRequestProvider } from '../../focusRequest/FocusRequestProvider.js';
import { Sheet } from '../Sheet.js';

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

const setup = (titleFocusId: string | undefined, open = true) => {
    const store = createFocusRequestStore();
    const sheet = (isOpen: boolean) => (
        <FocusRequestProvider store={store}>
            <button type="button">Elsewhere</button>
            <Sheet
                open={isOpen}
                onOpenChange={vi.fn()}
                title="Ingredients"
                closeLabel="Close ingredients"
                size="content"
                screenReaderLanding="content"
                {...(titleFocusId === undefined ? {} : { titleFocusId })}
            >
                <span>Flour</span>
            </Sheet>
        </FocusRequestProvider>
    );
    const view = render(sheet(open));

    return { store, view, sheet };
};

describe('Sheet (web): the title as a focus target', () => {
    it('moves focus onto the title when its id is requested', () => {
        const { store } = setup('sheet-title');

        screen.getByRole('button', { name: 'Close ingredients' }).focus();
        act(() => {
            store.request('sheet-title');
        });

        expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Ingredients' }));
        // The callback says it took the focus, so the host's store records it (a callback that says no leaves it null).
        expect(store.focusedId()).toBe('sheet-title');
    });

    it('says no, and records no focus, when the title refuses focus', () => {
        const { store } = setup('sheet-title');

        screen.getByRole('button', { name: 'Close ingredients' }).focus();
        vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(() => undefined);
        act(() => {
            store.request('sheet-title');
        });

        expect(store.focusedId()).toBeNull();
    });

    it('ignores a request for another id', () => {
        const { store } = setup('sheet-title');

        screen.getByRole('button', { name: 'Close ingredients' }).focus();
        act(() => {
            store.request('somewhere-else');
        });

        expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Close ingredients' }));
    });

    it('answers to no id when none is given', () => {
        const { store } = setup(undefined);

        screen.getByRole('button', { name: 'Close ingredients' }).focus();
        act(() => {
            store.request('sheet-title');
        });

        expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Close ingredients' }));
    });

    it('does nothing for a request made while the sheet is closed', () => {
        const { store } = setup('sheet-title', false);

        screen.getByRole('button', { name: 'Elsewhere' }).focus();
        act(() => {
            store.request('sheet-title');
        });

        expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Elsewhere' }));
    });
});
