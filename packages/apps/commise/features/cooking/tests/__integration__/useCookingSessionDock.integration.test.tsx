import { LocaleProvider } from '@commise/i18n/react';
import { SnackbarHost } from '@commise/ui/snackbar';
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { COOKING_DONE_TITLE_FOCUS_ID, COOKING_STEP_FOCUS_ID, TIMER_OFFER_FOCUS_ID } from '../../src/cookingFocusIds.js';
import { makeCookingRecipe } from '../../src/__fixtures__/makeCookingRecipe.js';
import { makeKeptStore } from '../../src/__fixtures__/makeKeptStore.js';
import { NULL_COOKING_HINT } from '../../src/timerSection/hintContext.js';
import { NULL_ALARM_SOUND, useAlarmSound, type AlarmSound } from '../../src/timer/alarmSound.js';
import { TimerProvider } from '../../src/timer/TimerProvider.js';
import { timerDockRows } from '../../src/timer/timerDockRows.js';
import { useCookingSessionDock } from '../../src/useCookingSessionDock.js';

afterEach(() => {
    cleanup();
    vi.useRealTimers();
});

/**
 * The session dock both session screens share, over the real timer provider, the real focus-request store and the
 * real dock hook and rows: the offer the step's text makes, the row a started timer draws, and where the place and
 * Done move the offer. Mutation lens: a step index off by one offers the wrong step's length; a hook that drops its
 * rows on Done loses a ringing timer.
 */
const RECIPE = makeCookingRecipe({
    id: 'rec_1',
    steps: [
        { stepNumber: 1, instruction: 'Chop the onion.' },
        { stepNumber: 2, instruction: 'Roast for 20 min.', timerSeconds: 1200 },
    ],
});

const { kept } = makeKeptStore();
const wrapper = ({ children }: { readonly children: ReactNode }) => (
    <LocaleProvider locale="en">
        <TimerProvider subject="user_1" kept={kept} sound={NULL_ALARM_SOUND} hint={NULL_COOKING_HINT}>
            <SnackbarHost>{children}</SnackbarHost>
        </TimerProvider>
    </LocaleProvider>
);

interface DockProps {
    readonly position: number;
    readonly finished: boolean;
    readonly moves?: number;
}

const mount = (position: number, finished = false) => {
    const initialProps: DockProps = { position, finished };

    return renderHook((props: DockProps) => useCookingSessionDock({ recipe: RECIPE, moves: 0, ...props }), {
        wrapper,
        initialProps,
    });
};

describe('useCookingSessionDock over the real timer store and focus store', () => {
    it('offers the length of the step the cook is on, and nothing on a step without one', () => {
        const { result, rerender } = mount(1);

        expect(result.current.timerDock.offer).toBeUndefined();

        rerender({ position: 2, finished: false });

        expect(result.current.timerDock.offer?.label).toBe('Time 20 min');
        expect(result.current.timerDock.rows).toEqual([]);
    });

    it('draws a running row when the offer is pressed, and hides the offer', () => {
        const { result } = mount(2);

        act(() => result.current.timerDock.offer?.onPress());

        expect(result.current.timerDock.offer).toBeUndefined();
        expect(result.current.timerDock.rows).toHaveLength(1);
        expect(result.current.timerDock.rows[0]?.kind).toBe('running');
    });

    it('renders the dock as the controls of the live row', () => {
        const { result } = mount(2);

        act(() => result.current.timerDock.offer?.onPress());
        render(<>{timerDockRows(result.current.timerDock.rows)}</>, { wrapper });

        expect(screen.getByRole('button', { name: /^Pause/u })).toBeTruthy();
        expect(screen.getByRole('button', { name: /^Cancel/u })).toBeTruthy();
    });

    it('keeps the live row on Done, where the screen draws no offer', () => {
        const { result, rerender } = mount(2);

        act(() => result.current.timerDock.offer?.onPress());
        rerender({ position: 2, finished: true });

        expect(result.current.timerDock.rows).toHaveLength(1);
    });

    it('asks for no focus when cooking opens', () => {
        const { result } = mount(2);

        expect(result.current.focusStore.isPending(COOKING_STEP_FOCUS_ID)).toBe(false);
        expect(result.current.focusStore.isPending(COOKING_DONE_TITLE_FOCUS_ID)).toBe(false);
    });

    it('asks for the step’s words after a move', () => {
        const { result, rerender } = mount(1);

        rerender({ position: 2, finished: false, moves: 1 });

        expect(result.current.focusStore.isPending(COOKING_STEP_FOCUS_ID)).toBe(true);
    });

    it('asks for the title on Done, and for the step’s words after Cook it again', () => {
        const { result, rerender } = mount(2);

        rerender({ position: 2, finished: true, moves: 1 });

        expect(result.current.focusStore.isPending(COOKING_DONE_TITLE_FOCUS_ID)).toBe(true);

        rerender({ position: 1, finished: false, moves: 2 });

        expect(result.current.focusStore.isPending(COOKING_STEP_FOCUS_ID)).toBe(true);
    });

    const cancelTheOnlyRow = (result: { readonly current: ReturnType<typeof useCookingSessionDock> }) => {
        const row = result.current.timerDock.rows.at(0);

        act(() => {
            if (row !== undefined && row.kind !== 'done') {
                row.cancel.onPress();
            }
        });
    };

    it('asks for the offer after Cancel on a step, through the store it returns, and keeps that store', () => {
        const { result, rerender } = mount(2);
        const store = result.current.focusStore;

        act(() => result.current.timerDock.offer?.onPress());
        cancelTheOnlyRow(result);

        expect(result.current.focusStore.isPending(TIMER_OFFER_FOCUS_ID)).toBe(true);

        rerender({ position: 2, finished: false });

        expect(result.current.focusStore).toBe(store);
    });

    it('on Done, Cancel asks for the title and for no control', () => {
        const { result, rerender } = mount(2);

        act(() => result.current.timerDock.offer?.onPress());
        rerender({ position: 2, finished: true });
        cancelTheOnlyRow(result);

        expect(result.current.focusStore.isPending(COOKING_DONE_TITLE_FOCUS_ID)).toBe(true);
        expect(result.current.focusStore.isPending(TIMER_OFFER_FOCUS_ID)).toBe(false);
    });
});

/**
 * The one alarm sound the app root injects: the instance a tap primes is the same object after the cook leaves cooking
 * mode and comes back, because the provider above the screens holds it and the screens only read it. Mutation lens: a
 * screen that built its own sound would hand the second visit a different object.
 */
describe('the alarm sound across leaving and re-entering cooking mode', () => {
    it('hands every visit the one injected object, and a priming tap on each visit reaches it', () => {
        const prime = vi.fn();
        const play = vi.fn();
        const sound: AlarmSound = { prime, play, stop: vi.fn() };
        const seen: AlarmSound[] = [];

        const Visit = (): ReactNode => {
            seen.push(useAlarmSound());

            const { timerDock } = useCookingSessionDock({ recipe: RECIPE, position: 2, finished: false, moves: 0 });
            const row = timerDock.rows.at(0);

            return (
                <>
                    <button type="button" onClick={timerDock.offer?.onPress}>
                        start
                    </button>
                    <button
                        type="button"
                        onClick={row !== undefined && row.kind === 'running' ? row.pause.onPress : undefined}
                    >
                        pause
                    </button>
                    <button
                        type="button"
                        onClick={row !== undefined && row.kind === 'paused' ? row.resume.onPress : undefined}
                    >
                        resume
                    </button>
                </>
            );
        };

        const Root = ({ inCooking }: { readonly inCooking: boolean }) => (
            <LocaleProvider locale="en">
                <TimerProvider subject="user_1" kept={kept} sound={sound} hint={NULL_COOKING_HINT}>
                    <SnackbarHost>{inCooking ? <Visit /> : null}</SnackbarHost>
                </TimerProvider>
            </LocaleProvider>
        );
        const view = render(<Root inCooking />);

        fireEvent.click(screen.getByRole('button', { name: 'start' }));

        expect(prime).toHaveBeenCalledTimes(1);

        view.rerender(<Root inCooking={false} />);
        view.rerender(<Root inCooking />);
        fireEvent.click(screen.getByRole('button', { name: 'pause' }));
        fireEvent.click(screen.getByRole('button', { name: 'resume' }));

        expect(prime).toHaveBeenCalledTimes(2);
        expect(seen.length).toBeGreaterThan(1);
        expect(seen.every((heard) => heard === sound)).toBe(true);
        expect(play).not.toHaveBeenCalled();
    });
});
