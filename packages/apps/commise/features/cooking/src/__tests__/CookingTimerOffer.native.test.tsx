import { render } from '@commise/ui/testing/tamagui';
import { cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { CookingTimerOffer } from '../CookingTimerOffer.native.js';

afterEach(cleanup);

/**
 * The offer is content-sized, like the web offer and the board: its button is not stretched across the column.
 * Mutation lens: a wrapper that leaves the column's default alignment stretches the button to the full width.
 */
describe('CookingTimerOffer (native)', () => {
    it('sizes the offer to its content, not to the column', () => {
        render(<CookingTimerOffer offer={{ label: 'Time 20 min', onPress: vi.fn(), focusId: 'offer' }} />);
        // The button sits in the press-scale frame, which sits in the offer's own View.
        const wrapper = screen.getByRole('button', { name: 'Time 20 min' }).parentElement?.parentElement;

        if (wrapper === null || wrapper === undefined) {
            throw new Error('The button has no wrapper.');
        }

        expect(getComputedStyle(wrapper).alignItems).toBe('flex-start');
        // The pill sits on the checkbox gutter the foot already gives; an inset of its own would push it right.
        expect(getComputedStyle(wrapper).paddingInline).toBe('');
    });
});
