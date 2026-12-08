/**
 * The three web timer rows (decisions/0138): Running, Paused and Done, each a frame around its body and its own
 * actions. Mutation lens: a wrong glyph, order or callback fails the per-row rows; a Cancel on the done row fails the
 * count row; an action whose `focusId` is not passed on fails the focus row; a live region or role on the frame fails
 * the frame row.
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest';

import { createFocusRequestStore } from '../../focusRequest/focusRequestStore.js';
import { FocusRequestProvider } from '../../focusRequest/FocusRequestProvider.js';
import { DoneTimerRow } from '../DoneTimerRow.js';
import { PausedTimerRow } from '../PausedTimerRow.js';
import type { DoneTimerRowProps } from '../props.js';
import { RunningTimerRow } from '../RunningTimerRow.js';
import { CookingTimerSummary } from '../CookingTimerSummary.js';

afterEach(cleanup);

const body = (
    <CookingTimerSummary figure="4:30" meta="Roast, step 4" accessibilityLabel="Roast, 4 minutes 30 seconds left" />
);
const action = (label: string, onPress = vi.fn<() => void>()) => ({ label, onPress, focusId: `id:${label}` });

const glyphOf = (name: string): string | null => {
    const svg = screen.getByRole('button', { name }).querySelector('svg.lucide');

    return [...(svg?.classList ?? [])].find((token) => /^lucide-./u.test(token)) ?? null;
};

describe('the web timer rows', () => {
    it('running: Pause then Cancel, each pressing its own callback once', () => {
        const pause = vi.fn<() => void>();
        const cancel = vi.fn<() => void>();
        render(
            <RunningTimerRow pause={action('Pause Roast timer', pause)} cancel={action('Cancel Roast timer', cancel)}>
                {body}
            </RunningTimerRow>,
        );

        expect(screen.getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual([
            'Pause Roast timer',
            'Cancel Roast timer',
        ]);
        expect(glyphOf('Pause Roast timer')).toBe('lucide-pause');
        expect(glyphOf('Cancel Roast timer')).toBe('lucide-x');

        fireEvent.click(screen.getByRole('button', { name: 'Pause Roast timer' }));

        expect(pause).toHaveBeenCalledTimes(1);
        expect(cancel).not.toHaveBeenCalled();

        fireEvent.click(screen.getByRole('button', { name: 'Cancel Roast timer' }));

        expect(cancel).toHaveBeenCalledTimes(1);
        expect(pause).toHaveBeenCalledTimes(1);
    });

    it('paused: Resume then Cancel', () => {
        const resume = vi.fn<() => void>();
        const cancel = vi.fn<() => void>();
        render(
            <PausedTimerRow resume={action('Resume Roast timer', resume)} cancel={action('Cancel Roast timer', cancel)}>
                {body}
            </PausedTimerRow>,
        );

        expect(screen.getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual([
            'Resume Roast timer',
            'Cancel Roast timer',
        ]);
        expect(glyphOf('Resume Roast timer')).toBe('lucide-play');

        fireEvent.click(screen.getByRole('button', { name: 'Resume Roast timer' }));

        expect(resume).toHaveBeenCalledTimes(1);
        expect(cancel).not.toHaveBeenCalled();
    });

    it('done: one Stop and no Cancel', () => {
        const stop = vi.fn<() => void>();
        render(<DoneTimerRow stop={action('Stop Roast timer', stop)}>{body}</DoneTimerRow>);

        expect(screen.getAllByRole('button')).toHaveLength(1);
        expect(glyphOf('Stop Roast timer')).toBe('lucide-x');

        fireEvent.click(screen.getByRole('button', { name: 'Stop Roast timer' }));

        expect(stop).toHaveBeenCalledTimes(1);
    });

    it('has no Cancel on a done row, in its type', () => {
        // Checked by `tsc`: adding `cancel` to the done row's props makes this line a type error.
        expectTypeOf<DoneTimerRowProps>().not.toHaveProperty('cancel');
    });

    it('the frame has no role or name and is not a live region', () => {
        const { container } = render(
            <RunningTimerRow pause={action('Pause')} cancel={action('Cancel')}>
                {body}
            </RunningTimerRow>,
        );

        expect(container.querySelector('[aria-live], [role="status"], [role="timer"], [role="alert"]')).toBeNull();
        expect(container.firstElementChild?.getAttribute('role')).toBeNull();
        expect(container.firstElementChild?.getAttribute('aria-label')).toBeNull();
        expect(container.firstElementChild?.className).toBe('flex items-center gap-2');
    });

    it("an action's focusId takes a request on its own button only", () => {
        const store = createFocusRequestStore();
        render(
            <FocusRequestProvider store={store}>
                <RunningTimerRow
                    pause={{ ...action('Pause Roast timer'), focusId: 'pause' }}
                    cancel={{ ...action('Cancel Roast timer'), focusId: 'cancel' }}
                >
                    {body}
                </RunningTimerRow>
            </FocusRequestProvider>,
        );

        act(() => {
            store.request('cancel');
        });

        expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancel Roast timer' }));
    });

    it.each([
        ['running Pause', 'Pause Roast timer'],
        ['running Cancel', 'Cancel Roast timer'],
        ['paused Resume', 'Resume Roast timer'],
        ['paused Cancel', 'Cancel Roast timer'],
        ['done Stop', 'Stop Roast timer'],
    ])('%s takes focus on a request for its own focusId', (which, name) => {
        const store = createFocusRequestStore();
        const act1 = (label: string) => ({ ...action(label), focusId: `focus:${which}:${label}` });
        const rows = {
            'running Pause': (
                <RunningTimerRow pause={act1('Pause Roast timer')} cancel={act1('Cancel Roast timer')}>
                    {body}
                </RunningTimerRow>
            ),
            'running Cancel': (
                <RunningTimerRow pause={act1('Pause Roast timer')} cancel={act1('Cancel Roast timer')}>
                    {body}
                </RunningTimerRow>
            ),
            'paused Resume': (
                <PausedTimerRow resume={act1('Resume Roast timer')} cancel={act1('Cancel Roast timer')}>
                    {body}
                </PausedTimerRow>
            ),
            'paused Cancel': (
                <PausedTimerRow resume={act1('Resume Roast timer')} cancel={act1('Cancel Roast timer')}>
                    {body}
                </PausedTimerRow>
            ),
            'done Stop': <DoneTimerRow stop={act1('Stop Roast timer')}>{body}</DoneTimerRow>,
        } as const;
        render(<FocusRequestProvider store={store}>{rows[which as keyof typeof rows]}</FocusRequestProvider>);

        act(() => {
            store.request(`focus:${which}:${name}`);
        });

        expect(document.activeElement).toBe(screen.getByRole('button', { name }));
    });
});
