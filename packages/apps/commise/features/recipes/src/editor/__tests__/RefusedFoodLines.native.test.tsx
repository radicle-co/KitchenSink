/**
 * The native `RefusedFoodLines`: why a public recipe is refused, each refused line with its own "Open food", then
 * whatever the window puts after them. No new-tab words: the phone pushes the food page.
 */
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { render } from '@commise/ui/testing/tamagui';
import { Text } from '@commise/ui/text';

import { RefusedFoodLines } from '../RefusedFoodLines.native.js';

afterEach(cleanup);

const LINES = [
    { rowId: 'a', foodId: 'f1', amount: '1 cup', words: 'Oat milk' },
    { rowId: 'b', foodId: 'f2', amount: '', words: 'My spice mix' },
];

describe('RefusedFoodLines (native)', () => {
    it('says why for several lines, lists each one and says nothing of a new tab', () => {
        render(<RefusedFoodLines lines={LINES} onOpenFood={vi.fn()} />);

        expect(screen.getByText(/^2 ingredients use foods only you can see\./u)).toBeTruthy();
        expect(screen.getByText('Oat milk')).toBeTruthy();
        expect(screen.getByText('My spice mix')).toBeTruthy();
        expect(screen.queryByText(/new tab/u)).toBeNull();
    });

    it('says why for one line', () => {
        render(<RefusedFoodLines lines={LINES.slice(0, 1)} onOpenFood={vi.fn()} />);

        expect(screen.getByText(/^1 ingredient uses a food only you can see\./u)).toBeTruthy();
    });

    it('opens the food of the pressed line, named for that line, with or without an amount', () => {
        const onOpenFood = vi.fn();
        render(<RefusedFoodLines lines={LINES} onOpenFood={onOpenFood} />);

        expect(screen.getByRole('button', { name: 'Open food: 1 cup Oat milk' })).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: 'Open food: My spice mix' }));

        expect(onOpenFood).toHaveBeenCalledExactlyOnceWith('f2');
    });

    it('puts its children after the lines', () => {
        render(
            <RefusedFoodLines lines={LINES} onOpenFood={vi.fn()}>
                <Text>The ways out</Text>
            </RefusedFoodLines>,
        );

        const last = screen.getByText('My spice mix');

        expect(last.compareDocumentPosition(screen.getByText('The ways out'))).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    });
});
