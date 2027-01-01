import { render } from '@commise/ui/testing/tamagui';
import { cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { CookingTimerDock } from '../CookingTimerDock.native.js';

afterEach(cleanup);

/**
 * The page's dock gives the side gutter, so the timer frame adds none of its own. The row in
 * `CookingScreen.timerDock.native.test.tsx` holds that the frame stands inside the dock.
 */
describe('CookingTimerDock (native)', () => {
    it('adds no gutter of its own', () => {
        render(<CookingTimerDock>{null}</CookingTimerDock>);
        const gutter = getComputedStyle(screen.getByTestId('cooking-timer-dock')).paddingInline;

        expect(gutter).toBe('');
    });
});
