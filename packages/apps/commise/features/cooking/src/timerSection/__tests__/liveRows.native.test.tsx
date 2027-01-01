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

const viewport = vi.hoisted(() => ({ width: 390, height: 844 }));

vi.mock('react-native', async (importOriginal) => ({
    ...(await importOriginal<typeof import('react-native')>()),
    useWindowDimensions: () => ({ width: viewport.width, height: viewport.height, fontScale: 1, scale: 1 }),
}));

afterEach(() => {
    cleanup();
    viewport.width = 390;
});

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

        expect(group.textContent).toBe('WaterStep 3');
        expect(screen.getByText('3:12')).toBeTruthy();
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

describe('the time of a row', () => {
    it.each([
        ['running', RunningTrayRow, role.ink],
        ['paused', PausedTrayRow, role.inkSoft],
    ] as const)('is %s in its ink, in a column of its own', (_state, Row, ink) => {
        render(<Row {...props()} />);
        const time = htmlElementOf(screen.getByText('3:12').parentElement);

        expect(resolvedStyle(time, 'color')).toBe(ink);
        expect(resolvedStyle(time, 'minWidth')).toBe('100px');
        expect(resolvedStyle(time, 'flexShrink')).toBe('0');
    });

    it.each([390, 240])('stands before the words on a wide page and after them on a narrow one (%s)', (width) => {
        viewport.width = width;
        const { container } = render(<RunningTrayRow {...props()} />);
        const text = container.textContent;

        expect(text.indexOf('3:12') < text.indexOf('Water')).toBe(width > 240);
    });

    it.each([
        [390, '28px'],
        [176, '14px'],
    ])('writes the unit small on the narrowest page alone (%s)', (width, size) => {
        viewport.width = width;
        render(<RunningTrayRow {...props()} time="19 min" />);

        expect(resolvedStyle(screen.getByText('min'), 'fontSize')).toBe(size);
    });
});

describe('the small unit and the place line', () => {
    it('writes the small unit in the step label’s face', () => {
        viewport.width = 150;
        render(<RunningTrayRow {...props()} time="19 min" />);

        expect(resolvedStyle(screen.getByText('min'), 'fontFamily')).toMatch(/Manrope/);
    });

    it('gives the place no line when there is none to say', () => {
        render(<RunningTrayRow {...props()} line={undefined} />);

        expect(screen.getByLabelText('Water, 3 minutes 12 seconds left, step 3').childElementCount).toBe(1);
    });
});
