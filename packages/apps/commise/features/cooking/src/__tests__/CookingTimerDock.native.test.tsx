import { render } from '@commise/ui/testing/tamagui';
import { cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { CookingTimerDock } from '../CookingTimerDock.native.js';

afterEach(cleanup);

/**
 * The dock shares the foot's gutter with the Next preview and Back / Next ($4 each side), so a row never sits on the
 * screen edge.
 */
describe('CookingTimerDock (native)', () => {
    it('keeps the foot gutter around its rows', () => {
        render(<CookingTimerDock>{null}</CookingTimerDock>);
        const gutter = getComputedStyle(screen.getByTestId('cooking-timer-dock')).paddingInline;

        expect(gutter).toBe('var(--t-space-4)');
    });
});
