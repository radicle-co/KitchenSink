import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { CookingTimerDock } from '../CookingTimerDock.js';

/**
 * The dock shares the foot's 16 px gutter with the Next preview and Back / Next, so a row never sits on the screen edge.
 */
describe('CookingTimerDock', () => {
    it('keeps the foot gutter around its rows', () => {
        const { container } = render(<CookingTimerDock>{null}</CookingTimerDock>);

        expect(container.firstElementChild?.classList.contains('px-4')).toBe(true);
    });
});
