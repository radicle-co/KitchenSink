/**
 * The native Button and IconButton with a `focusId`: the screen-reader cursor moves when the store asks for the id,
 * and keyboard or D-pad focus is reported to the store (decisions/0138, section 10 (d): the cursor itself is not
 * reported by React Native).
 */
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { AccessibilityInfo } from 'react-native';
import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-native', async (importOriginal) => {
    const actual = await importOriginal<typeof import('react-native')>();

    return { ...actual, AccessibilityInfo: { ...actual.AccessibilityInfo, sendAccessibilityEvent: vi.fn() } };
});

import { renderWithTamagui } from '../../testing/tamaguiTesting.native.js';
import { Button } from '../../button/Button.native.js';
import { IconButton } from '../../iconButton/IconButton.native.js';
import { createFocusRequestStore } from '../focusRequestStore.js';
import { FocusRequestProvider } from '../FocusRequestProvider.js';
import { isFocusRequestProviderMissingError } from '../focusRequestContext.js';

afterEach(() => {
    cleanup();
    vi.mocked(AccessibilityInfo.sendAccessibilityEvent).mockClear();
});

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

describe.each(controls)('%s (native) with a focusId', (_name, make) => {
    const mount = (store = createFocusRequestStore()) => {
        renderWithTamagui(<FocusRequestProvider store={store}>{make('add')}</FocusRequestProvider>, 'light', 1);

        return store;
    };

    it('moves the screen-reader cursor when its id is requested, then settles', () => {
        const store = mount();

        expect(AccessibilityInfo.sendAccessibilityEvent).not.toHaveBeenCalled();

        act(() => {
            store.request('add');
        });

        expect(AccessibilityInfo.sendAccessibilityEvent).toHaveBeenCalledTimes(1);
        expect(AccessibilityInfo.sendAccessibilityEvent).toHaveBeenCalledWith(
            screen.getByRole('button', { name: 'Add ingredient' }),
            'focus',
        );
        expect(store.isPending('add')).toBe(false);
    });

    it('takes a request that stands when it mounts', () => {
        const store = createFocusRequestStore();
        store.request('add');

        mount(store);

        expect(AccessibilityInfo.sendAccessibilityEvent).toHaveBeenCalledTimes(1);
    });

    it('reports keyboard focus and blur to the store', () => {
        const store = mount();
        const button = screen.getByRole('button', { name: 'Add ingredient' });

        fireEvent.focus(button);

        expect(store.focusedId()).toBe('add');

        fireEvent.blur(button);

        expect(store.focusedId()).toBeNull();
    });

    it('throws the missing-provider error without a provider', () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        let thrown: unknown;

        try {
            renderWithTamagui(make('add'), 'light', 1);
        } catch (caught) {
            thrown = caught;
        }

        error.mockRestore();

        expect(isFocusRequestProviderMissingError(thrown)).toBe(true);
    });
});
