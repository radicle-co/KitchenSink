/**
 * The cancelled and the done row on native.
 *
 * Mutation lens: lose the refusal, wire a button to the other's handler, take the done row off the amber, or drop its
 * words, and a row fails.
 */
import { role } from '@commise/ui/colors';
import { Text } from '@commise/ui/text';
import { rgb } from '@commise/ui/testing/system-color-scheme';
import { render, resolvedStyle } from '@commise/ui/testing/tamagui';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { CancelledTrayRow } from '../CancelledTrayRow.native.js';
import { DoneButtonsBeside, DoneButtonsUnder } from '../DoneRowButtons.native.js';
import { DoneTrayRow } from '../DoneTrayRow.native.js';

afterEach(cleanup);

const control = (label: string) => ({ focusId: label, label, accessibilityLabel: `${label} Water`, onPress: vi.fn() });

describe('CancelledTrayRow', () => {
    const row = (refusal?: string) => ({
        name: 'Water',
        line: 'Timer cancelled',
        spoken: 'Water timer cancelled',
        refusal,
        undo: control('Undo'),
    });

    it('says the row and presses Undo', () => {
        const props = row();
        render(<CancelledTrayRow {...props} />);

        expect(screen.getByLabelText('Water timer cancelled').textContent).toBe('WaterTimer cancelled');
        fireEvent.click(screen.getByRole('button', { name: 'Undo Water' }));
        expect(props.undo.onPress).toHaveBeenCalledTimes(1);
    });

    it('draws a refusal only when there is one, and announces it', () => {
        const { rerender } = render(<CancelledTrayRow {...row()} />);

        expect(screen.queryByRole('alert')).toBeNull();
        rerender(<CancelledTrayRow {...row('You can run 10 timers at once.')} />);
        expect(screen.getByRole('alert').textContent).toBe('You can run 10 timers at once.');
    });
});

describe('DoneTrayRow', () => {
    const props = () => ({
        name: 'Water',
        line: 'Done',
        spoken: 'Water timer done',
        nameRole: 'bodyStrong' as const,
    });
    const buttons = () => ({ add: control('+ 5 min'), stop: { ...control('Stop'), focusId: 'stop' } });

    it('stands on the amber, says the row and holds its words', () => {
        render(
            <DoneTrayRow {...props()}>
                <Text typeRole="body">Roast for 40 minutes.</Text>
            </DoneTrayRow>,
        );

        const surface = screen.getByText('Roast for 40 minutes.').closest('[style*="background-color"]');

        expect(surface && resolvedStyle(surface, 'backgroundColor')).toBe(rgb(role.ringing));
        expect(screen.getByLabelText('Water timer done').textContent).toBe('WaterDone');
        expect(screen.getByText('Roast for 40 minutes.')).toBeTruthy();
    });

    it('presses each button into its own handler', () => {
        const pair = buttons();
        render(<DoneButtonsBeside {...pair} />);

        fireEvent.click(screen.getByRole('button', { name: 'Stop Water' }));
        expect(pair.stop.onPress).toHaveBeenCalledTimes(1);
        expect(pair.add.onPress).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole('button', { name: '+ 5 min Water' }));
        expect(pair.add.onPress).toHaveBeenCalledTimes(1);
    });

    it.each([
        ['under', DoneButtonsUnder, true],
        ['beside', DoneButtonsBeside, false],
    ] as const)('stands its buttons %s the name', (_place, Buttons, ownRow) => {
        render(<Buttons {...buttons()} />);
        const holder = screen.getByTestId('done-row-buttons');

        expect(resolvedStyle(holder, 'flexBasis')).toBe(ownRow ? '100%' : 'auto');
    });
});
