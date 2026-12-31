/**
 * The factory that chooses a row component for each dock row (decisions/0138). Mutation lens: a kind that maps to the
 * wrong row fails its row; a Cancel on a Done row fails the Stop row; a missing key fails the order row.
 */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { timerDockRows } from '../timerDockRows.js';
import type { TimerDockRow } from '../useCookingTimerDock.js';

afterEach(cleanup);

const action = (label: string) => ({ label, onPress: vi.fn<() => void>(), focusId: `id:${label}` });
const summary = (figure: string) => ({ figure, meta: 'Roast', accessibilityLabel: `Roast ${figure}` });

const rows: readonly TimerDockRow[] = [
    { kind: 'running', id: 'a', summary: summary('4:30'), pause: action('Pause A'), cancel: action('Cancel A') },
    { kind: 'paused', id: 'b', summary: summary('3:00'), resume: action('Resume B'), cancel: action('Cancel B') },
    { kind: 'done', id: 'c', summary: summary('0:00'), stop: action('Stop C') },
];

describe('timerDockRows', () => {
    it('chooses Running, Paused and Done by kind, each with its own actions in order', () => {
        render(<>{timerDockRows(rows)}</>);

        expect(screen.getAllByRole('button').map((button) => button.getAttribute('aria-label'))).toEqual([
            'Pause A',
            'Cancel A',
            'Resume B',
            'Cancel B',
            'Stop C',
        ]);
    });

    it('draws each kind’s own glyphs: Pause and Cancel, Resume and Cancel, Stop', () => {
        render(<>{timerDockRows(rows)}</>);
        const glyphs = screen.getAllByRole('button').map(
            (button) =>
                button
                    .querySelector('svg.lucide')
                    ?.getAttribute('class')
                    ?.match(/lucide-([a-z-]+)/u)?.[1],
        );

        expect(glyphs).toEqual(['pause', 'x', 'play', 'x', 'x']);
    });

    it('nests each row’s summary in it', () => {
        render(<>{timerDockRows(rows)}</>);

        expect(screen.getByText('4:30')).toBeTruthy();
        expect(screen.getByText('3:00')).toBeTruthy();
        expect(screen.getByText('0:00')).toBeTruthy();
    });

    it('keys each row by its timer id, so a row keeps its node between renders', () => {
        expect(timerDockRows(rows).map((element) => element.key)).toEqual(['a', 'b', 'c']);
    });

    it('returns nothing for no rows', () => {
        expect(timerDockRows([])).toEqual([]);
    });
});
