/**
 * The running and the paused row on native.
 *
 * Mutation lens: swap pause and resume, drop the row's spoken name, fill the paused line as a running one, or wire a
 * button to the other's handler, and a row fails.
 */
import { role } from '@commise/ui/colors';
import { render, resolvedStyle } from '@commise/ui/testing/tamagui';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { htmlElementOf } from '../../__fixtures__/htmlElementOf.js';
import { PausedTrayRow } from '../PausedTrayRow.native.js';
import { RunningTrayRow } from '../RunningTrayRow.native.js';
import type { LiveTrayRowProps } from '../sectionProps.js';

afterEach(cleanup);

const props = (): LiveTrayRowProps => ({
    time: '3:12',
    name: 'Water',
    line: 'Step 3',
    spoken: 'Water, 3 minutes 12 seconds left, step 3',
    fraction: 0.5,
    toggle: { accessibilityLabel: 'Pause Water timer', onPress: vi.fn() },
    cancel: { accessibilityLabel: 'Cancel Water timer', onPress: vi.fn() },
});

const fillOf = (container: HTMLElement) => {
    const track = htmlElementOf(Array.from(container.querySelectorAll('div[aria-hidden="true"]')).at(-1) ?? null);

    return resolvedStyle(htmlElementOf(track.firstElementChild), 'backgroundColor');
};

describe.each([
    ['RunningTrayRow', RunningTrayRow, role.progressFill],
    ['PausedTrayRow', PausedTrayRow, role.lineControl],
] as const)('%s', (_, Row, fill) => {
    it('says the row, draws its words and fills its line', () => {
        const { container } = render(<Row {...props()} />);
        const group = screen.getByLabelText('Water, 3 minutes 12 seconds left, step 3');

        expect(group.textContent).toBe('3:12WaterStep 3');
        expect(fillOf(container)).toBe(fill);
    });

    it('presses each button into its own handler', () => {
        const row = props();
        render(<Row {...row} />);

        fireEvent.click(screen.getByRole('button', { name: 'Pause Water timer' }));
        expect(row.toggle.onPress).toHaveBeenCalledTimes(1);
        expect(row.cancel.onPress).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole('button', { name: 'Cancel Water timer' }));
        expect(row.cancel.onPress).toHaveBeenCalledTimes(1);
    });
});
