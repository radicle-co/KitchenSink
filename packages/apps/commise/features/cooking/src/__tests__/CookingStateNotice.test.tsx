import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { CookingStateNotice } from '../CookingStateNotice.js';

afterEach(cleanup);

/** The load error, no steps and gone notices: the end page's words, said as one alert (D203). */
describe('CookingStateNotice', () => {
    it('announces as an alert that holds the title as the h1, and the body', () => {
        render(
            <CookingStateNotice title="We couldn’t open this recipe" body="Check your connection, then try again." />,
        );
        const alert = screen.getByRole('alert');

        expect(alert.querySelector('h1')?.textContent).toBe('We couldn’t open this recipe');
        expect(alert.textContent).toContain('Check your connection, then try again.');
    });

    it('draws no empty paragraph where there is no body', () => {
        render(<CookingStateNotice title="This recipe isn’t available any more" />);

        expect(screen.getByRole('alert').querySelector('p')).toBeNull();
    });
});
