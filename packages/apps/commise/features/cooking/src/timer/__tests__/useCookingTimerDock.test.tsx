/**
 * The headless hook behind the timer dock: it turns the timer list into rows with working controls, starts a timer from
 * the step's offer, and owns every effect of the dock (priming the alarm sound inside the cook's tap, the cancel
 * snackbar with its Undo, and where focus goes next). Run over a real timer store and a real `SnackbarHost`. Mutation
 * lens: a start that skips `prime` fails the order rows; a restore that skips it fails the Undo row; a cancel that
 * shows no snackbar fails the cancel row; an Undo that never times out into `discardUndo` fails the timeout row; a
 * digest taken from the raw index fails the blank-step row; focus left on a gone control fails the focus rows.
 */
import { stepDigestsOf, type TimerState } from '@kitchensink/cooking-core';
import { createFocusRequestStore } from '@commise/ui/focus-request';
import { SnackbarHost } from '@commise/ui/snackbar';
import { act, cleanup, render, renderHook, screen, fireEvent } from '@testing-library/react';
import { useEffect, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { makeCookingRecipe } from '../../__fixtures__/makeCookingRecipe.js';
import {
    COOKING_FORWARD_FOCUS_ID,
    TIMER_OFFER_FOCUS_ID,
    timerCancelFocusId,
    timerPrimaryFocusId,
    COOKING_DONE_TITLE_FOCUS_ID,
} from '../../cookingFocusIds.js';
import { AlarmSoundContext, type AlarmSound } from '../alarmSound.js';
import { TimerStoreContext } from '../timerContext.js';
import { timerStepOf } from '../timerStep.js';
import { createTimerStore, type TimerStore } from '../timerStore.js';
import { useCookingTimerDock, type TimerDock, type TimerDockInput, type TimerDockRow } from '../useCookingTimerDock.js';

const MINUTE = 60_000;
const recipe = makeCookingRecipe({
    steps: [
        { stepNumber: 1, instruction: 'Chop.' },
        { stepNumber: 2, instruction: '   ' },
        { stepNumber: 3, instruction: 'Roast 20 minutes.' },
    ],
});

beforeEach(() => {
    vi.useFakeTimers({
        now: Date.parse('2026-11-27T10:00:00.000Z'),
        toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
    });
});

afterEach(() => {
    cleanup();
    vi.useRealTimers();
});

/** One store and one spy sound, both logging into the same list so the ORDER of a tap's effects can be read. */
function setup(
    overrides: Partial<Omit<TimerDockInput, 'focus'>> = {},
    before?: (real: TimerStore) => void,
    initial?: TimerState,
) {
    const log: string[] = [];
    const focus = createFocusRequestStore();
    const real: TimerStore = createTimerStore(initial);
    const disconnect = real.connect();
    const store: TimerStore = {
        ...real,
        start: (timer) => {
            log.push('start');

            return real.start(timer);
        },
        command: (call) => {
            log.push(call.kind);
            real.command(call);
        },
    };
    const sound: AlarmSound = {
        prime: () => log.push('prime'),
        play: () => log.push('play'),
        stop: () => log.push('stop'),
    };
    const input: TimerDockInput = {
        recipe,
        stepIndex: 1,
        offerMs: 20 * MINUTE,
        locale: 'en',
        finished: false,
        focus,
        ...overrides,
    };
    const wrapper = ({ children }: { readonly children: ReactNode }) => (
        <TimerStoreContext value={store}>
            <AlarmSoundContext value={sound}>
                <SnackbarHost>{children}</SnackbarHost>
            </AlarmSoundContext>
        </TimerStoreContext>
    );
    before?.(real);
    const hook = renderHook(() => useCookingTimerDock(input), { wrapper });
    const dock = (): TimerDock => hook.result.current;

    return { store, real, log, dock, hook, disconnect, focus };
}

/** A row's first control: Pause, Resume or Stop. */
const primaryOf = (row: TimerDockRow | undefined) => {
    if (row === undefined) {
        throw new Error('There is no row.');
    }

    if (row.kind === 'running') {
        return row.pause;
    }

    return row.kind === 'paused' ? row.resume : row.stop;
};

/** A row's Cancel; a done row has none. */
const cancelOf = (row: TimerDockRow | undefined) => (row !== undefined && row.kind !== 'done' ? row.cancel : undefined);

/** The id of the one timer a test started. */
const timerId = (real: TimerStore): string => {
    const first = real.getSnapshot().timers.at(0);

    if (first === undefined) {
        throw new Error('No timer is live.');
    }

    return first.id;
};

/** Presses a control. A missing one fails the row, so a row never passes by pressing nothing. */
const press = (control: { readonly onPress: () => void } | undefined): void => {
    if (control === undefined) {
        throw new Error('The row has no such control.');
    }

    const { onPress } = control;

    act(() => {
        onPress();
    });
};

describe('useCookingTimerDock: the offer', () => {
    it('shows the offer while no timer is live, and hides it once one runs', () => {
        const { dock } = setup();

        expect(dock().offer?.label).toBe('Time 20 min');
        expect(dock().rows).toEqual([]);

        press(dock().offer);

        expect(dock().offer).toBeUndefined();
        expect(dock().rows).toHaveLength(1);
    });

    it('shows no offer when the step has no length', () => {
        expect(setup({ offerMs: undefined }).dock().offer).toBeUndefined();
    });

    it('primes the alarm sound inside the tap, BEFORE the timer starts', () => {
        const { dock, log } = setup();

        press(dock().offer);

        expect(log).toEqual(['prime', 'start']);
    });

    it('starts the timer on this step with the step length, as an offered timer', () => {
        const { dock, real } = setup();

        press(dock().offer);

        expect(real.getSnapshot().timers[0]).toMatchObject({
            kind: 'running',
            recipeId: 'r1',
            stepIndex: 1,
            durationMs: 20 * MINUTE,
            origin: { kind: 'offer', lineIndex: null },
        });
    });

    it('stores the digest of the step it starts on, so a blank step before it cannot shift the match', () => {
        const { dock, real } = setup();

        press(dock().offer);
        const timer = real.getSnapshot().timers.at(0);

        if (timer === undefined) {
            throw new Error('The offer started no timer.');
        }

        expect(timer.stepDigest).toBe(stepDigestsOf(recipe.steps)[1]);
        expect(timerStepOf(timer, recipe)).toEqual({ number: 2, lines: ['Roast 20 minutes.'] });
    });

    it('asks for focus on the new row’s primary control, and the request stands until a control settles it', () => {
        const { dock, real, focus } = setup();

        press(dock().offer);
        const primary = timerPrimaryFocusId(timerId(real));

        expect(focus.isPending(primary)).toBe(true);
        expect(primaryOf(dock().rows[0]).focusId).toBe(primary);

        focus.settle(primary);

        expect(focus.isPending(primary)).toBe(false);
    });
});

describe('useCookingTimerDock: the row controls', () => {
    const started = () => {
        const made = setup();

        press(made.dock().offer);
        made.log.length = 0;

        return made;
    };

    it('pauses and resumes the timer, sending only this timer’s id and run, and primes before a resume', () => {
        const { dock, real, log } = started();

        press(primaryOf(dock().rows[0]));

        expect(real.getSnapshot().timers[0]?.kind).toBe('paused');

        press(primaryOf(dock().rows[0]));

        expect(real.getSnapshot().timers[0]?.kind).toBe('running');
        expect(log).toEqual(['pause', 'prime', 'resume']);
    });

    it('Pause and Resume each ask for focus on their own row’s primary id (the next row takes it on mount)', () => {
        const { dock, real, focus } = started();
        const primary = timerPrimaryFocusId(timerId(real));
        focus.settle(primary);

        press(primaryOf(dock().rows[0]));

        expect(focus.isPending(primary)).toBe(true);

        focus.settle(primary);
        press(primaryOf(dock().rows[0]));

        expect(focus.isPending(primary)).toBe(true);
    });

    it('Stop ends a ringing timer and takes it out of the list', () => {
        const { dock, real } = started();

        act(() => {
            vi.advanceTimersByTime(21 * MINUTE);
        });

        expect(dock().rows[0]?.kind).toBe('done');

        press(primaryOf(dock().rows[0]));

        expect(real.getSnapshot().timers).toEqual([]);
        expect(dock().rows).toEqual([]);
    });

    it('gives each row its own actions: Pause and Cancel, Resume and Cancel, then Stop alone', () => {
        const { dock, real } = started();
        const id = timerId(real);
        const running = dock().rows[0];

        expect(running).toMatchObject({
            kind: 'running',
            pause: { label: 'Pause Step\u00a02 timer', focusId: timerPrimaryFocusId(id) },
            cancel: { label: 'Cancel Step\u00a02 timer', focusId: timerCancelFocusId(id) },
        });

        press(primaryOf(running));

        const paused = dock().rows[0];

        expect(paused).toMatchObject({ kind: 'paused', resume: { label: 'Resume Step\u00a02 timer' } });
        expect(paused).not.toHaveProperty('pause');

        press(primaryOf(paused));
        act(() => {
            vi.advanceTimersByTime(21 * MINUTE);
        });

        const done = dock().rows[0];

        expect(done).toMatchObject({
            kind: 'done',
            stop: { label: 'Stop Step\u00a02 timer', focusId: timerPrimaryFocusId(id) },
        });
        expect(done).not.toHaveProperty('cancel');
    });

    it('counts the time left down once a second', () => {
        const { dock } = started();

        expect(dock().rows[0]?.summary.figure).toBe('20:00');

        act(() => {
            vi.advanceTimersByTime(3000);
        });

        expect(dock().rows[0]?.summary.figure).toBe('19:57');
    });
});

describe('useCookingTimerDock: Cancel and Undo', () => {
    const cancelled = () => {
        const made = setup();

        press(made.dock().offer);
        made.log.length = 0;
        press(cancelOf(made.dock().rows[0]));

        return made;
    };

    it('cancels the timer and says so in a snackbar with Undo', () => {
        const { real } = cancelled();

        expect(real.getSnapshot().timers).toEqual([]);
        expect(real.getSnapshot().undo?.kind).toBe('running');
        expect(screen.getByText('Step 2 timer cancelled')).toBeTruthy();
        expect(screen.getByRole('button', { name: 'Undo' })).toBeTruthy();
    });

    it('Undo brings the timer back, primes the sound first, and focuses the restored primary control', () => {
        const { real, focus, log } = cancelled();

        act(() => {
            fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
        });

        expect(log).toEqual(['cancel', 'prime', 'restore']);
        expect(real.getSnapshot().timers).toHaveLength(1);
        expect(focus.isPending(timerPrimaryFocusId(timerId(real)))).toBe(true);
    });

    it('lets the cancel commit when the snackbar times out: the held Undo timer is discarded', () => {
        const { real } = cancelled();

        act(() => {
            vi.advanceTimersByTime(60_000);
        });

        expect(real.getSnapshot().undo).toBeUndefined();
    });

    it('sends focus to the offer that comes back, never to Undo', () => {
        const { dock, focus } = cancelled();

        expect(focus.isPending(TIMER_OFFER_FOCUS_ID)).toBe(true);
        expect(focus.isPending(COOKING_FORWARD_FOCUS_ID)).toBe(false);
        expect(dock().offer?.focusId).toBe(TIMER_OFFER_FOCUS_ID);
    });

    it('leaves no focus request pending when the session is finished (Done has no Next and no offer)', () => {
        const { dock, real, hook, focus } = setup({ finished: true });

        act(() => {
            real.start({
                recipeId: 'r1',
                stepIndex: 1,
                stepDigest: stepDigestsOf(recipe.steps)[1] ?? '',
                label: undefined,
                origin: { kind: 'added' },
                durationMs: 5 * MINUTE,
            });
        });
        press(cancelOf(dock().rows[0]));
        hook.rerender();

        expect(focus.isPending(COOKING_FORWARD_FOCUS_ID)).toBe(false);
        expect(focus.isPending(TIMER_OFFER_FOCUS_ID)).toBe(false);
    });

    it('sends focus to the next forward control when there is no offer to return to', () => {
        const { dock, real, focus } = setup({ offerMs: undefined });

        act(() => {
            real.start({
                recipeId: 'r1',
                stepIndex: 1,
                stepDigest: stepDigestsOf(recipe.steps)[1] ?? '',
                label: undefined,
                origin: { kind: 'added' },
                durationMs: 5 * MINUTE,
            });
        });
        press(cancelOf(dock().rows[0]));

        expect(dock().offer).toBeUndefined();
        expect(focus.isPending(COOKING_FORWARD_FOCUS_ID)).toBe(true);
        // The offer is not showing, so it must not hold a request that would steal focus when it comes back later.
        expect(focus.isPending(TIMER_OFFER_FOCUS_ID)).toBe(false);
    });
});

describe('useCookingTimerDock: Stop on a step follows Cancel’s focus rule (designer, staff item 9)', () => {
    const ringing = (overrides: Partial<Omit<TimerDockInput, 'focus'>> = {}) => {
        const made = setup(overrides);

        act(() => {
            made.real.start({
                recipeId: 'r1',
                stepIndex: 1,
                stepDigest: stepDigestsOf(recipe.steps)[1] ?? '',
                label: undefined,
                origin: { kind: 'added' },
                durationMs: 5 * MINUTE,
            });
        });
        act(() => {
            vi.advanceTimersByTime(6 * MINUTE);
        });

        return made;
    };

    it('asks for the offer when no other timer stays live and the step has one', () => {
        const { dock, focus } = ringing();

        press(primaryOf(dock().rows[0]));

        expect(focus.isPending(TIMER_OFFER_FOCUS_ID)).toBe(true);
        expect(focus.isPending(COOKING_FORWARD_FOCUS_ID)).toBe(false);
    });

    it('asks for the forward control when the step has no offer', () => {
        const { dock, focus } = ringing({ offerMs: undefined });

        press(primaryOf(dock().rows[0]));

        expect(focus.isPending(COOKING_FORWARD_FOCUS_ID)).toBe(true);
        expect(focus.isPending(TIMER_OFFER_FOCUS_ID)).toBe(false);
    });

    it('asks for the Done title on Done, and for no control', () => {
        const { dock, focus } = ringing({ finished: true });

        press(primaryOf(dock().rows[0]));

        expect(focus.isPending(COOKING_FORWARD_FOCUS_ID)).toBe(false);
        expect(focus.isPending(TIMER_OFFER_FOCUS_ID)).toBe(false);
        expect(focus.isPending(COOKING_DONE_TITLE_FOCUS_ID)).toBe(true);
    });
});

describe('useCookingTimerDock: leaving', () => {
    it('withdraws the Undo snackbar and discards the held timer when the dock unmounts', () => {
        const { dock, hook, real } = setup();

        press(dock().offer);
        press(cancelOf(dock().rows[0]));
        hook.unmount();

        expect(real.getSnapshot().undo).toBeUndefined();
    });
});

describe('useCookingTimerDock: a screen', () => {
    it('renders from the hook’s rows', () => {
        function Probe(): ReactNode {
            const dock = useCookingTimerDock({
                recipe,
                stepIndex: 1,
                offerMs: 20 * MINUTE,
                locale: 'en',
                finished: false,
                focus: createFocusRequestStore(),
            });

            return <p>{dock.offer?.label ?? 'no offer'}</p>;
        }

        const store = createTimerStore();

        render(
            <TimerStoreContext value={store}>
                <SnackbarHost>
                    <Probe />
                </SnackbarHost>
            </TimerStoreContext>,
        );

        expect(screen.getByText('Time 20 min')).toBeTruthy();
    });
});

describe('useCookingTimerDock: the Done title request', () => {
    const started = (finished: boolean) => {
        const made = setup({ finished });

        press(made.dock().offer);

        return made;
    };

    it('asks for the title when Cancel is pressed on Done, and not before', () => {
        const { dock, focus } = started(true);

        expect(focus.isPending(COOKING_DONE_TITLE_FOCUS_ID)).toBe(false);

        press(cancelOf(dock().rows[0]));

        expect(focus.isPending(COOKING_DONE_TITLE_FOCUS_ID)).toBe(true);
    });

    it('asks for the title when Stop is pressed on a ringing row on Done', () => {
        const { dock, real, focus } = started(true);

        act(() => {
            vi.advanceTimersByTime(21 * MINUTE);
        });

        expect(real.getSnapshot().timers[0]?.kind).toBe('ringing');

        press(primaryOf(dock().rows[0]));

        expect(focus.isPending(COOKING_DONE_TITLE_FOCUS_ID)).toBe(true);
    });

    it('never asks for the title on a step, where Next takes focus', () => {
        const { dock, focus } = started(false);

        press(cancelOf(dock().rows[0]));

        expect(focus.isPending(COOKING_DONE_TITLE_FOCUS_ID)).toBe(false);
    });
});

describe('useCookingTimerDock: focus when a timer ends on its own (decisions/0138 section 10)', () => {
    const running = () => {
        const made = setup();

        press(made.dock().offer);
        const id = timerId(made.real);

        made.focus.settle(timerPrimaryFocusId(id));

        return { ...made, id };
    };

    const ring = (): void => {
        act(() => {
            vi.advanceTimersByTime(21 * MINUTE);
        });
    };

    it('(a) moves focus to Stop when the timer ends while its own Pause holds focus', () => {
        const { focus, id, dock } = running();
        act(() => {
            focus.reportFocus(timerPrimaryFocusId(id));
        });

        ring();

        expect(dock().rows[0]?.kind).toBe('done');
        expect(focus.isPending(timerPrimaryFocusId(id))).toBe(true);
    });

    it('(b) moves focus to Stop when the timer ends while its own Cancel holds focus', () => {
        const { focus, id } = running();
        act(() => {
            focus.reportFocus(timerCancelFocusId(id));
        });

        ring();

        expect(focus.isPending(timerPrimaryFocusId(id))).toBe(true);
    });

    it('(c) moves nothing when focus is on another control, or nowhere', () => {
        const { focus, id } = running();
        act(() => {
            focus.reportFocus(COOKING_FORWARD_FOCUS_ID);
        });

        ring();

        expect(focus.isPending(timerPrimaryFocusId(id))).toBe(false);
    });

    it('(c) moves nothing when ANOTHER timer’s Pause holds focus', () => {
        const { focus, id } = running();
        act(() => {
            focus.reportFocus(timerPrimaryFocusId('another-timer'));
        });

        ring();

        expect(focus.isPending(timerPrimaryFocusId(id))).toBe(false);
    });

    it('does not pull focus back to Stop once the cook has moved on from a ringing row', () => {
        const { focus, id } = running();

        ring();
        focus.settle(timerPrimaryFocusId(id));
        act(() => {
            focus.reportFocus(timerPrimaryFocusId(id));
        });
        act(() => {
            focus.reportFocus(COOKING_FORWARD_FOCUS_ID);
        });

        expect(focus.isPending(timerPrimaryFocusId(id))).toBe(false);
    });

    it('asks once: after the hand-off settles, a later render asks for nothing again', () => {
        const { focus, id, hook } = running();
        act(() => {
            focus.reportFocus(timerPrimaryFocusId(id));
        });
        ring();
        focus.settle(timerPrimaryFocusId(id));

        // A render the hand-off did not cause, with nothing about the rows or focus changed.
        hook.rerender();

        expect(focus.isPending(timerPrimaryFocusId(id))).toBe(false);
    });

    it('(c) moves nothing when nothing holds focus', () => {
        const { focus, id } = running();

        ring();

        expect(focus.isPending(timerPrimaryFocusId(id))).toBe(false);
    });

    it('decides from where focus was BEFORE the swap: a blur that lands as the row changes cannot cancel it', () => {
        const { focus, id } = running();
        act(() => {
            focus.reportFocus(timerPrimaryFocusId(id));
        });

        act(() => {
            vi.advanceTimersByTime(21 * MINUTE);
            focus.reportBlur(timerPrimaryFocusId(id));
        });

        expect(focus.isPending(timerPrimaryFocusId(id))).toBe(true);
    });
});

/**
 * qse round 1 (surviving mutants): the second tick beside a paused timer, the Undo snackbar on leaving, a Cancel the
 * store refuses, the timer a Cancel names, and mounting over a timer that is already ringing.
 */
describe('useCookingTimerDock: qse round 1', () => {
    const START = {
        recipeId: 'r1',
        stepIndex: 1,
        label: undefined,
        origin: { kind: 'added' },
        durationMs: 5 * MINUTE,
    } as const;
    const digest = stepDigestsOf(recipe.steps)[1] ?? '';
    const timerBase = {
        run: 1,
        recipeId: 'r1',
        label: undefined,
        origin: { kind: 'added' },
        durationMs: 5 * MINUTE,
    } as const;
    /** A running timer on step 2 and a paused one on step 1: the shape a later release (more than one timer) allows. */
    const twoTimers = (): TimerState => ({
        undo: undefined,
        timers: [
            {
                ...timerBase,
                kind: 'running',
                id: 'a',
                stepIndex: 1,
                stepDigest: digest,
                ordinal: 1,
                endsAt: Date.now() + 5 * MINUTE,
            },
            {
                ...timerBase,
                kind: 'paused',
                id: 'b',
                stepIndex: 0,
                stepDigest: stepDigestsOf(recipe.steps)[0] ?? '',
                ordinal: 1,
                remainingMs: 2 * MINUTE,
            },
        ],
    });

    it('keeps counting down a running timer while another timer is paused', () => {
        const { dock } = setup({}, undefined, twoTimers());
        expect(dock().rows[0]?.summary.figure).toBe('5:00');

        act(() => {
            vi.advanceTimersByTime(3000);
        });

        expect(dock().rows[0]?.kind).toBe('running');
        expect(dock().rows[0]?.summary.figure).toBe('4:57');
    });

    it('takes the Undo snackbar down when the dock goes away, while its host stays', () => {
        const log: string[] = [];
        const real = createTimerStore();
        const disconnect = real.connect();
        const sound: AlarmSound = {
            prime: () => log.push('prime'),
            play: () => log.push('play'),
            stop: () => log.push('stop'),
        };
        const seen: { current: TimerDock | undefined } = { current: undefined };

        const Dock = () => {
            const dock = useCookingTimerDock({
                recipe,
                stepIndex: 1,
                offerMs: 20 * MINUTE,
                locale: 'en',
                finished: false,
                focus: createFocusRequestStore(),
            });

            // Hands the hook's latest result to the test, which sits outside the render and cannot read it otherwise.
            useEffect(() => {
                seen.current = dock;
            });

            return null;
        };

        const App = ({ show }: { readonly show: boolean }) => (
            <TimerStoreContext value={real}>
                <AlarmSoundContext value={sound}>
                    <SnackbarHost>{show ? <Dock /> : null}</SnackbarHost>
                </AlarmSoundContext>
            </TimerStoreContext>
        );
        const { rerender } = render(<App show />);

        try {
            act(() => {
                seen.current?.offer?.onPress();
            });
            press(cancelOf(seen.current?.rows[0]));
            expect(screen.getByText('Step 2 timer cancelled')).toBeTruthy();

            rerender(<App show={false} />);

            expect(screen.queryByText('Step 2 timer cancelled')).toBeNull();
        } finally {
            disconnect();
        }
    });

    it('shows no snackbar and no Undo for a Cancel the store refuses (a stale run)', () => {
        const { dock, real } = setup();

        act(() => {
            real.start({ ...START, stepDigest: digest });
        });
        const stale = cancelOf(dock().rows[0]);

        act(() => {
            vi.advanceTimersByTime(6 * MINUTE);
        });
        act(() => {
            real.command({ kind: 'addTime', id: timerId(real), run: 1, addMs: MINUTE });
        });
        press(stale);

        expect(screen.queryByText('Step 2 timer cancelled')).toBeNull();
        expect(real.getSnapshot().timers).toHaveLength(1);
        expect(real.getSnapshot().undo).toBeUndefined();
    });

    it('names the timer whose Cancel was pressed, not the first one in the list', () => {
        const { dock } = setup({}, undefined, twoTimers());

        press(cancelOf(dock().rows[1]));

        expect(screen.getByText('Step 1 timer cancelled')).toBeTruthy();
    });

    it('renders a Stop row for a timer that was already ringing when the dock mounted', () => {
        const { dock } = setup({}, (real) => {
            real.start({ ...START, stepDigest: digest });
            vi.advanceTimersByTime(6 * MINUTE);
        });

        expect(dock().rows[0]?.kind).toBe('done');
    });
});
