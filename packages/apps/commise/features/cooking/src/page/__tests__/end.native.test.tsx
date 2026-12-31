/**
 * The end of the recipe on native.
 *
 * Mutation lens: leave the title off the region, or show a note that was not handed over, and a row fails.
 */
import { render } from '@commise/ui/testing/tamagui';
import { cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { CookingEnd } from '../CookingEnd.native.js';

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
});
