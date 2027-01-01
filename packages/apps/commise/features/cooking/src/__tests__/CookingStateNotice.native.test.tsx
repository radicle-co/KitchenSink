/**
 * The native cooking notices (load error, no steps, recipe gone): the end page's words (D203), the title alone
 * announced as an alert and the body beside it.
 */
import { render } from '@commise/ui/testing/tamagui';
import { cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { CookingStateNotice } from '../CookingStateNotice.native.js';

afterEach(cleanup);

describe('CookingStateNotice (native)', () => {
    it('announces the title alone, and says the body beside it', () => {
        render(
            <CookingStateNotice title="We couldn’t open this recipe" body="Check your connection, then try again." />,
        );

        expect(screen.getByRole('alert').textContent).toBe('We couldn’t open this recipe');
        expect(screen.getByText('Check your connection, then try again.')).toBeTruthy();
    });

    it('says the title and nothing else where there is no body', () => {
        const { container } = render(<CookingStateNotice title="This recipe isn’t available any more" />);

        expect(container.textContent).toBe('This recipe isn’t available any more');
    });
});
