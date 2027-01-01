/**
 * The end of the recipe on native.
 *
 * Mutation lens: leave the title off the region, or show a note that was not handed over, and a row fails.
 */
import { createFocusRequestStore, FocusRequestProvider } from '@commise/ui/focus-request';
import { render } from '@commise/ui/testing/tamagui';
import { act, cleanup, screen } from '@testing-library/react';
import { AccessibilityInfo } from 'react-native';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { COOKING_DONE_TITLE_FOCUS_ID } from '../../cookingFocusIds.js';
import { CookingEnd } from '../CookingEnd.native.js';

// react-native-web does not implement `sendAccessibilityEvent`; the focus move is asserted as the call it makes.
vi.mock('react-native', async (importOriginal) => {
    const actual = await importOriginal<typeof import('react-native')>();

    return { ...actual, AccessibilityInfo: { ...actual.AccessibilityInfo, sendAccessibilityEvent: vi.fn() } };
});

afterEach(() => {
    cleanup();
    vi.mocked(AccessibilityInfo.sendAccessibilityEvent).mockClear();
});

describe('CookingEnd', () => {
    it('is a region named by its title, with its words and the note', () => {
        render(<CookingEnd title="All 6 steps done" words="Soup. Enjoy it." screenNote="The screen can turn off." />);

        expect(screen.getByRole('region', { name: 'All 6 steps done' }).textContent).toBe(
            'All 6 steps doneSoup. Enjoy it.The screen can turn off.',
        );
    });

    it('says no note where it is handed none', () => {
        render(<CookingEnd title="All done" words="Soup. Enjoy it." />);

        expect(screen.getByRole('region').textContent).toBe('All doneSoup. Enjoy it.');
    });

    it('heads the view, and takes the focus only when the store asks for it', () => {
        const store = createFocusRequestStore();
        render(
            <FocusRequestProvider store={store}>
                <CookingEnd title="All done" words="Soup. Enjoy it." />
            </FocusRequestProvider>,
        );

        expect(screen.getByRole('heading', { level: 1, name: 'All done' })).toBeTruthy();
        expect(AccessibilityInfo.sendAccessibilityEvent).not.toHaveBeenCalled();

        act(() => {
            store.request(COOKING_DONE_TITLE_FOCUS_ID);
        });

        expect(AccessibilityInfo.sendAccessibilityEvent).toHaveBeenCalledTimes(1);
        expect(AccessibilityInfo.sendAccessibilityEvent).toHaveBeenCalledWith(expect.anything(), 'focus');
    });
});
