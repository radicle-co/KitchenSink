/**
 * The cancelled and the done row on web.
 *
 * Mutation lens: lose the refusal, wire a button to the other's handler, take the done row off the amber, or drop its
 * words, and a row fails.
 */
import { surfaceToneClass } from '@commise/ui/surface-tone';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { CancelledTrayRow } from '../CancelledTrayRow.js';
import { DoneButtonsBeside } from '../DoneButtonsBeside.js';
import { DoneButtonsUnder } from '../DoneButtonsUnder.js';
import { DoneRowAgo } from '../DoneRowAgo.js';
import { DoneRowWords } from '../DoneRowWords.js';
import { DoneTrayRow } from '../DoneTrayRow.js';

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

        expect(screen.getByRole('group', { name: 'Water timer cancelled' }).textContent).toBe('WaterTimer cancelled');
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
        const { container } = render(
            <DoneTrayRow {...props()}>
                <p>Roast for 40 minutes.</p>
            </DoneTrayRow>,
        );

        expect(container.firstElementChild?.className).toContain(surfaceToneClass('ringing'));
        expect(screen.getByRole('group', { name: 'Water timer done' }).textContent).toBe('WaterDone');
        expect(screen.getByText('Roast for 40 minutes.')).toBeTruthy();
    });

    it.each([
        [0, 'ps-0'],
        [60, 'ps-[60px]'],
    ] as const)('starts the words at %s from the row’s edge, on a row of their own', (inset, pad) => {
        render(
            <DoneRowWords inset={inset}>
                <DoneRowAgo line="Done 2 min ago" />
            </DoneRowWords>,
        );
        const holder = screen.getByText('Done 2 min ago').parentElement;

        expect(holder?.className.split(' ')).toEqual(expect.arrayContaining([pad, 'basis-full']));
    });

    it('draws no line under the name where that line stands after the words', () => {
        render(<DoneTrayRow {...props()} line={undefined} />);

        expect(screen.getByRole('group', { name: 'Water timer done' }).textContent).toBe('Water');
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
        const holder = screen.getByRole('button', { name: 'Stop Water' }).closest('div');

        expect(holder?.className.includes('basis-full')).toBe(ownRow);
    });
});
