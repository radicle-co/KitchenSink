import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { CookingTimerDock } from '../CookingTimerDock.js';

/**
 * The page's dock gives the side gutter, so the timer frame adds none of its own. The row in
 * `CookingScreen.timerDock.test.tsx` holds that the frame stands inside the dock.
 */
describe('CookingTimerDock', () => {
    it('adds no gutter of its own', () => {
        const { container } = render(<CookingTimerDock>{null}</CookingTimerDock>);

        expect(container.firstElementChild?.getAttribute('class')).not.toMatch(/(^|\s)-?(p|px|pl|pr|ps|pe|m|mx)-/u);
    });
});
