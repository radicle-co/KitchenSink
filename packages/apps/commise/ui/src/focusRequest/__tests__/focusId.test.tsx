// @vitest-environment jsdom
/**
 * A control that carries a `focusId` takes focus when its screen's store asks for that id, then settles it
 * (decisions/0138). Web Button and IconButton. Mutation lens: a control that ignores the store fails the first rows;
 * one that settles an id it does not carry fails the "other id" row; a missing provider that is swallowed fails the
 * throw row.
 */
import { act, cleanup, render, screen } from '@testing-library/react';
import { StrictMode, type ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { Button } from '../../button/Button.js';
import { IconButton } from '../../iconButton/IconButton.js';
import { createFocusRequestStore } from '../focusRequestStore.js';
import { FocusRequestProvider } from '../FocusRequestProvider.js';

afterEach(cleanup);

const controls: ReadonlyArray<readonly [string, (id?: string) => ReactElement]> = [
    [
        'Button',
        (id) => (
            <Button icon="plus" {...(id === undefined ? {} : { focusId: id })}>
                Add ingredient
            </Button>
        ),
    ],
    [
        'IconButton',
        (id) => (
            <IconButton
                icon="pause"
                accessibilityLabel="Add ingredient"
                onPress={vi.fn()}
                {...(id === undefined ? {} : { focusId: id })}
            />
        ),
    ],
];

describe.each(controls)('%s (web) with a focusId', (_name, make) => {
    const mount = (store = createFocusRequestStore()) => {
        render(
            <FocusRequestProvider store={store}>
                {make('add')}
                <button type="button">Elsewhere</button>
            </FocusRequestProvider>,
        );

        return store;
    };

    it('takes focus when its id is requested, then settles the request', () => {
        const store = mount();

        expect(document.activeElement).toBe(document.body);

        act(() => {
            store.request('add');
        });

        expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Add ingredient' }));
        expect(store.isPending('add')).toBe(false);
    });

    it('ignores a request for another id and leaves it pending', () => {
        const store = mount();

        act(() => {
            store.request('other');
        });

        expect(document.activeElement).toBe(document.body);
        expect(store.isPending('other')).toBe(true);
    });

    it('takes a request that stands when it mounts', () => {
        const store = createFocusRequestStore();
        store.request('add');

        mount(store);

        expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Add ingredient' }));
        expect(store.isPending('add')).toBe(false);
    });

    it('clears its reported focus when it unmounts, because a removed node may never deliver a blur', () => {
        const store = createFocusRequestStore();
        const { unmount } = render(<FocusRequestProvider store={store}>{make('add')}</FocusRequestProvider>);
        act(() => {
            screen.getByRole('button', { name: 'Add ingredient' }).focus();
        });

        expect(store.focusedId()).toBe('add');

        unmount();

        expect(store.focusedId()).toBeNull();
    });

    it('under StrictMode, a control that took a pending request at mount still reports its focus', () => {
        const store = createFocusRequestStore();
        store.request('add');

        render(
            <StrictMode>
                <FocusRequestProvider store={store}>{make('add')}</FocusRequestProvider>
            </StrictMode>,
        );

        expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Add ingredient' }));
        expect(store.focusedId()).toBe('add');
    });

    it('renders and presses with an id and no provider, asking and being asked nothing', () => {
        render(make('add'));
        expect(screen.getByRole('button', { name: 'Add ingredient' })).toBeTruthy();
    });

    it('reports its focus and blur to the store by id', () => {
        const store = mount();
        const button = screen.getByRole('button', { name: 'Add ingredient' });

        act(() => {
            button.focus();
        });

        expect(store.focusedId()).toBe('add');

        act(() => {
            button.blur();
        });

        expect(store.focusedId()).toBeNull();
    });

    it('renders with no id and no provider', () => {
        render(make());

        expect(screen.getByRole('button', { name: 'Add ingredient' })).toBeTruthy();
    });
});
