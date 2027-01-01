/**
 * The running and the paused row on web.
 *
 * Mutation lens: swap pause and resume, drop the row's spoken name, fill the paused line as a running one, or wire a
 * button to the other's handler, and a row fails.
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { htmlElementOf } from '../../__fixtures__/htmlElementOf.js';
import { PausedTrayRow } from '../PausedTrayRow.js';
import { RunningTrayRow } from '../RunningTrayRow.js';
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

const fillOf = (container: HTMLElement) =>
    htmlElementOf(container.querySelector('span.overflow-hidden')?.firstElementChild ?? null).style.backgroundColor;

describe.each([
    ['RunningTrayRow', RunningTrayRow, 'var(--color-progress-fill)'],
    ['PausedTrayRow', PausedTrayRow, 'var(--color-line-control)'],
] as const)('%s', (_, Row, fill) => {
    it('says the row, draws its words and fills its line', () => {
        const { container } = render(<Row {...props()} />);
        const group = screen.getByRole('group', { name: 'Water, 3 minutes 12 seconds left, step 3' });

        expect(group.textContent).toBe('WaterStep 3');
        expect(screen.getByText('3:12').parentElement?.className.split(' ')).toContain(
            Row === PausedTrayRow ? 'text-ink-soft' : 'text-ink',
        );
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

describe('the words and figures of a live row', () => {
    it('draws the time in figures of one width', () => {
        render(<RunningTrayRow {...props()} />);

        expect(screen.getByText('3:12').parentElement?.className.split(' ')).toEqual(
            expect.arrayContaining(['tabular-nums', 'lining-nums']),
        );
    });

    it('gives the place no line when there is none to say', () => {
        render(<RunningTrayRow {...props()} line={undefined} />);

        expect(screen.getByRole('group').childElementCount).toBe(1);
    });
});

describe('the narrow page of a live row', () => {
    it('gives the words the first row, and grows the time beside the buttons', () => {
        render(<RunningTrayRow {...props()} />);
        const words = screen.getByRole('group').className.split(' ');

        expect(words).toEqual(
            expect.arrayContaining(['[@media(max-width:15rem)]:order-first', '[@media(max-width:15rem)]:basis-full']),
        );
        expect(screen.getByText('3:12').parentElement?.className).toContain('[@media(max-width:15rem)]:grow');
    });
});
