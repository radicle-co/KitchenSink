/**
 * The end of the recipe on web.
 *
 * Mutation lens: leave the title off the region, or show a note that was not handed over, and a row fails.
 */
import { createFocusRequestStore, FocusRequestProvider } from '@commise/ui/focus-request';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { COOKING_DONE_TITLE_FOCUS_ID } from '../../cookingFocusIds.js';
import { CookingEnd } from '../CookingEnd.js';

afterEach(cleanup);

describe('CookingEnd', () => {
    it('is a region named by its title, with its words and the note', () => {
        render(<CookingEnd title="All 6 steps done" enjoy="Soup. Enjoy it." screenNote="The screen can turn off." />);

        expect(screen.getByRole('region', { name: 'All 6 steps done' }).textContent).toBe(
            'All 6 steps doneSoup. Enjoy it.The screen can turn off.',
        );
    });

    it('says no note where it is handed none', () => {
        render(<CookingEnd title="All done" enjoy="Soup. Enjoy it." />);

        expect(screen.getByRole('region').textContent).toBe('All doneSoup. Enjoy it.');
    });

    it('heads the view, and takes the focus when the store asks for it', () => {
        const store = createFocusRequestStore();
        render(
            <FocusRequestProvider store={store}>
                <CookingEnd title="All done" enjoy="Soup. Enjoy it." />
            </FocusRequestProvider>,
        );

        expect(screen.getByRole('heading', { level: 1, name: 'All done' })).toBeTruthy();
        act(() => {
            store.request(COOKING_DONE_TITLE_FOCUS_ID);
        });

        const heading = screen.getByRole('heading', { level: 1, name: 'All done' });

        expect(document.activeElement).toBe(heading);
        // The screen finds the title by this id.
        expect(heading.id).toBe(COOKING_DONE_TITLE_FOCUS_ID);
    });
});
