/**
 * The sheet's title as a focus-request target (`titleFocusId`): a host that asks for that id moves the reading cursor
 * onto the title, and nothing else does. Mutation lens: a title that ignores the id, one that answers every request,
 * and a request made while the sheet is closed that still moves the cursor each fail a row here.
 */
import { act, cleanup, screen } from '@testing-library/react';
import { AccessibilityInfo } from 'react-native';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FocusRequestProvider } from '../../focusRequest/FocusRequestProvider.js';
import { createFocusRequestStore } from '../../focusRequest/focusRequestStore.js';
import { render } from '../../testing/tamaguiTesting.native.js';
import { Sheet } from '../Sheet.native.js';

vi.mock('react-native', async (importOriginal) => {
    const actual = await importOriginal<typeof import('react-native')>();

    return { ...actual, AccessibilityInfo: { ...actual.AccessibilityInfo, sendAccessibilityEvent: vi.fn() } };
});
vi.mock('react-native-safe-area-context', () => ({
    useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
vi.mock('../../layout/useKeyboardShown.native.js', () => ({ useKeyboardShown: () => false }));
vi.mock('../../motion/useReduceMotion.native.js', () => ({ useReduceMotion: () => undefined }));

beforeEach(() => {
    vi.mocked(AccessibilityInfo.sendAccessibilityEvent).mockClear();
});

afterEach(cleanup);

const setup = (titleFocusId: string | undefined, open = true) => {
    const store = createFocusRequestStore();

    render(
        <FocusRequestProvider store={store}>
            <Sheet
                open={open}
                onOpenChange={vi.fn()}
                title="Ingredients"
                closeLabel="Close ingredients"
                size="content"
                {...(titleFocusId === undefined ? {} : { titleFocusId })}
            >
                <span>Flour</span>
            </Sheet>
        </FocusRequestProvider>,
    );

    return store;
};

describe('Sheet (native): the title as a focus target', () => {
    it('moves the cursor onto the title when its id is requested', () => {
        const store = setup('sheet-title');

        const opened = vi.mocked(AccessibilityInfo.sendAccessibilityEvent).mock.calls.length;

        act(() => {
            store.request('sheet-title');
        });

        expect(AccessibilityInfo.sendAccessibilityEvent).toHaveBeenCalledTimes(opened + 1);
        expect(AccessibilityInfo.sendAccessibilityEvent).toHaveBeenLastCalledWith(
            screen.getByRole('heading', { name: 'Ingredients' }),
            'focus',
        );
        // Native reports no keyboard focus, so the callback says no and the host's store records none.
        expect(store.focusedId()).toBeNull();
    });

    it('ignores a request for another id', () => {
        const store = setup('sheet-title');

        const opened = vi.mocked(AccessibilityInfo.sendAccessibilityEvent).mock.calls.length;

        act(() => {
            store.request('somewhere-else');
        });

        expect(AccessibilityInfo.sendAccessibilityEvent).toHaveBeenCalledTimes(opened);
    });

    it('answers to no id when none is given', () => {
        const store = setup(undefined);

        const opened = vi.mocked(AccessibilityInfo.sendAccessibilityEvent).mock.calls.length;

        act(() => {
            store.request('sheet-title');
        });

        expect(AccessibilityInfo.sendAccessibilityEvent).toHaveBeenCalledTimes(opened);
    });

    it('does nothing for a request made while the sheet is closed', () => {
        const store = setup('sheet-title', false);

        act(() => {
            store.request('sheet-title');
        });

        expect(AccessibilityInfo.sendAccessibilityEvent).not.toHaveBeenCalled();
    });
});
