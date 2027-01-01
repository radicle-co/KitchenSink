// @vitest-environment jsdom
/**
 * The web `RefusedFoodLines`: why a public recipe is refused, each refused line with its own "Open food", the new-tab
 * sentence, then whatever the window puts after them.
 */
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { RefusedFoodLines } from '../RefusedFoodLines.js';

afterEach(cleanup);

const LINES = [
    { rowId: 'a', foodId: 'f1', amount: '1 cup', words: 'Oat milk' },
    { rowId: 'b', foodId: 'f2', amount: '', words: 'My spice mix' },
];

describe('RefusedFoodLines (web)', () => {
    it('says why for several lines and lists each one', () => {
        render(<RefusedFoodLines lines={LINES} onOpenFood={vi.fn()} />);

        expect(screen.getByText(/^2 ingredients use foods only you can see\./u)).toBeTruthy();
        expect(screen.getAllByRole('listitem')).toHaveLength(2);
        expect(screen.getByText('Each food opens in a new tab, so your recipe stays here.')).toBeTruthy();
    });

    it('says why for one line', () => {
        render(<RefusedFoodLines lines={LINES.slice(0, 1)} onOpenFood={vi.fn()} />);

        expect(screen.getByText(/^1 ingredient uses a food only you can see\./u)).toBeTruthy();
    });

    it('opens the food of the pressed line, named for that line and the new tab, with or without an amount', async () => {
        const onOpenFood = vi.fn();
        render(<RefusedFoodLines lines={LINES} onOpenFood={onOpenFood} />);

        expect(screen.getByRole('button', { name: 'Open food: 1 cup Oat milk, opens in a new tab' })).toBeTruthy();
        await userEvent.click(screen.getByRole('button', { name: 'Open food: My spice mix, opens in a new tab' }));

        expect(onOpenFood).toHaveBeenCalledExactlyOnceWith('f2');
    });

    it('puts its children after the lines', () => {
        render(
            <RefusedFoodLines lines={LINES} onOpenFood={vi.fn()}>
                <p>The ways out</p>
            </RefusedFoodLines>,
        );

        const after = screen.getByText('Each food opens in a new tab, so your recipe stays here.');

        expect(after.compareDocumentPosition(screen.getByText('The ways out'))).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    });
});
