/**
 * The mediator of the timer section: what each action does to the store, the focus and the sound.
 *
 * Mutation lens: forget the frozen order, keep an Undo after the section closed, press without priming the sound, send
 * focus elsewhere, or let a refused Start pass in silence, and a row fails.
 */
import { NO_TIMER, reduceTimer, type TimerState } from '@kitchensink/cooking-core';
import { makeSectionFocus } from '../__fixtures__/makeSectionFocus.js';
import { makeEndedAway, makePaused, makeRunning, makeRinging } from '../__fixtures__/makeSectionTimers.js';
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { makeKeptStore } from '../../__fixtures__/makeKeptStore.js';
import { settle as settleKept } from '../../__fixtures__/settleKept.js';
import { makeCookingWrapper } from '../../__fixtures__/makeCookingWrapper.js';
import { timerPrimaryFocusId } from '../../cookingFocusIds.js';
import { createTimerStore, type TimerStore } from '../../timer/timerStore.js';
import {
    TIMER_SECTION_FOCUS_ID,
    TIMER_START_FOCUS_ID,
    TIMER_STARTED_FOCUS_ID,
    TIMER_TRAY_HEADING_FOCUS_ID,
} from '../timerFocusIds.js';
import { trayRows } from '../trayRows.js';
import { useTimerSection } from '../useTimerSection.js';
import { CookingHintContext } from '../hintContext.js';

const prime = vi.hoisted(() => vi.fn());

vi.mock('../trayRows.js', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../trayRows.js')>();

    return { ...actual, trayRows: vi.fn(actual.trayRows) };
});

vi.mock('../../timer/alarmSound.js', () => ({ useAlarmSound: () => ({ prime, ring: vi.fn(), silence: vi.fn() }) }));

beforeEach(() => {
    vi.useFakeTimers({ now: 1_000_000 });
    prime.mockClear();
});

afterEach(() => {
    cleanup();
    vi.useRealTimers();
});

const STEP = { stepIndex: 0, lines: ['Bring the water to the boil for 5 min.'], timerSeconds: 300, stepDigest: 'd' };

/** Nine long timers of another recipe, so one more fills the list of ten. */
const nineOthers = () =>
    Array.from({ length: 9 }, (_, n) => ({
        ...makeRunning({ id: `other${String(n)}`, endsAt: Date.now() + 3_600_000 }),
        recipeId: 'other',
    }));

const makeHint = (shown = false) => ({
    wasShown: vi.fn(async () => Promise.resolve(shown)),
    markShown: vi.fn(async () => Promise.resolve()),
});

const draw = ({
    scale = 1,
    room = undefined as { width: number; height: number; scale: number } | undefined,
    shown = false,
    state = NO_TIMER,
    press = 'tap' as 'tap' | 'click',
    store: given = undefined as TimerStore | undefined,
} = {}) => {
    const hint = makeHint(shown);
    const store = given ?? createTimerStore(state);
    const { Wrapper } = makeCookingWrapper(store);
    const focus = makeSectionFocus();
    const focusAfterGone = vi.fn();
    const page = { step: STEP };
    const hook = renderHook(
        () =>
            useTimerSection({
                recipeId: 'r1',
                recipeOf: () => undefined,
                language: 'en',
                locale: 'en-US',
                press,
                room: room ?? { width: 390, height: 844, scale },
                focus,
                focusAfterGone,
                step: page.step,
            }),
        {
            wrapper: ({ children }) => (
                <CookingHintContext value={hint}>
                    <Wrapper>{children}</Wrapper>
                </CookingHintContext>
            ),
        },
    );

    return { store, focus, focusAfterGone, hook, hint, page };
};

type Drawn = ReturnType<typeof draw>;

/** The hint's record is read when the page opens. */
const settle = async (): Promise<void> => {
    await act(async () => Promise.resolve());
};

const start = ({ hook }: Drawn) => {
    act(() => {
        hook.result.current.start();
    });
};

const row = ({ hook }: Drawn, index = 0) => {
    const { view } = hook.result.current;
    const found = view.kind === 'open' ? view.rows[index] : undefined;

    if (found === undefined) {
        throw new Error('no row');
    }

    return found;
};

/** The section open over `state`. A held Undo is one the cook cancelled in it: a closed section holds none. */
const openWith = ({ timers, undo }: TimerState) => {
    const drawn = draw({ state: { timers: [...timers, ...undo], undo: [] } });
    act(() => {
        drawn.hook.result.current.open();
    });
    act(() => {
        for (const { id, run } of undo) {
            drawn.store.command({ kind: 'cancel', id, run });
        }
    });

    return drawn;
};

describe('useTimerSection', () => {
    it('starts the step’s timer inside the press, and takes the focus to the line in Start’s place', () => {
        const drawn = draw();

        expect(drawn.hook.result.current.view.kind).toBe('none');
        start(drawn);
        expect(prime).toHaveBeenCalledTimes(1);
        expect(drawn.store.getSnapshot().timers).toHaveLength(1);
        expect(drawn.hook.result.current.offer.kind).toBe('started');
        expect(drawn.focus.request).toHaveBeenLastCalledWith(TIMER_STARTED_FOCUS_ID);
        expect(drawn.hook.result.current.offer).toMatchObject({ spoken: '5 minute timer started' });
        expect(drawn.hook.result.current.view.kind).toBe('closed');
    });

    it('opens to its heading and closes to the section', () => {
        const drawn = draw();
        start(drawn);

        act(() => {
            drawn.hook.result.current.open();
        });
        expect(drawn.hook.result.current.view.kind).toBe('open');
        expect(drawn.focus.request).toHaveBeenLastCalledWith(TIMER_TRAY_HEADING_FOCUS_ID);
        act(() => {
            drawn.hook.result.current.close();
        });
        expect(drawn.hook.result.current.view.kind).toBe('closed');
        expect(drawn.focus.request).toHaveBeenLastCalledWith(TIMER_SECTION_FOCUS_ID);
    });

    it('pauses and resumes a row, priming the sound for the resume', () => {
        const drawn = draw();
        start(drawn);
        act(() => {
            drawn.hook.result.current.open();
        });
        const id = row(drawn).id;

        act(() => {
            drawn.hook.result.current.pause(row(drawn));
        });
        expect(row(drawn).kind).toBe('paused');
        expect(drawn.focus.request).toHaveBeenLastCalledWith(timerPrimaryFocusId(id));
        prime.mockClear();
        act(() => {
            drawn.hook.result.current.resume(row(drawn));
        });
        expect(row(drawn).kind).toBe('running');
        expect(prime).toHaveBeenCalledTimes(1);
        expect(drawn.focus.request).toHaveBeenLastCalledWith(timerPrimaryFocusId(id));
    });

    it('keeps a cancelled row in its place with its Undo, and drops the Undo when the section closes', () => {
        const drawn = draw();
        start(drawn);
        act(() => {
            drawn.hook.result.current.open();
        });
        const id = row(drawn).id;

        act(() => {
            drawn.hook.result.current.cancel(row(drawn));
        });
        expect(row(drawn).kind).toBe('cancelled');
        expect(drawn.focus.request).toHaveBeenLastCalledWith(timerPrimaryFocusId(id));
        act(() => {
            drawn.hook.result.current.undo(row(drawn));
        });
        expect(row(drawn).kind).toBe('running');
        act(() => {
            drawn.hook.result.current.cancel(row(drawn));
        });
        act(() => {
            drawn.hook.result.current.close();
        });
        expect(drawn.store.getSnapshot().undo).toHaveLength(0);
    });

    it('shows the hint once, and takes it away when the section opens', async () => {
        const drawn = draw();
        await settle();
        start(drawn);

        expect(drawn.hook.result.current.hint).toBe('Tap it below to pause or cancel.');
        expect(drawn.hint.markShown).toHaveBeenCalledTimes(1);
        act(() => {
            drawn.hook.result.current.open();
        });
        act(() => {
            drawn.hook.result.current.close();
        });
        expect(drawn.hook.result.current.hint).toBeUndefined();
    });

    it('takes the hint away for good when the cook moves to another step', async () => {
        const drawn = draw();
        await settle();
        start(drawn);

        drawn.page.step = { ...STEP, stepIndex: 1 };
        drawn.hook.rerender();
        drawn.page.step = STEP;
        drawn.hook.rerender();

        expect(drawn.hook.result.current.hint).toBeUndefined();
    });

    it.each([
        ['it was shown before', { shown: true }],
        ['the text is at 200% on a phone', { scale: 2 }],
    ])('shows and records no hint when %s', async (_, options) => {
        const drawn = draw(options);
        await settle();
        start(drawn);

        expect(drawn.hook.result.current.hint).toBeUndefined();
        expect(drawn.hint.markShown).not.toHaveBeenCalled();
    });

    it('shows and records no hint while the record is not read yet', async () => {
        const drawn = draw();
        start(drawn);
        await settle();

        expect(drawn.hint.wasShown).toHaveBeenCalledTimes(1);
        expect(drawn.hook.result.current.hint).toBeUndefined();
        expect(drawn.hint.markShown).not.toHaveBeenCalled();
    });

    it('takes the hint away for good when a timer rings', async () => {
        const drawn = draw();
        drawn.store.connect();
        await settle();
        start(drawn);
        expect(drawn.hook.result.current.hint).toBeDefined();

        act(() => {
            vi.advanceTimersByTime(300_000);
        });

        expect(drawn.store.getSnapshot().timers[0]?.kind).toBe('ringing');
        expect(drawn.hook.result.current.hint).toBeUndefined();
    });
});

describe('the order of the rows', () => {
    it('keeps the place of each row when a pause changes which rings next (R20)', () => {
        const timers = [
            makeRunning({ id: 'a', endsAt: Date.now() + 60_000 }),
            makeRunning({ id: 'b', endsAt: Date.now() + 120_000 }),
        ];
        const drawn = draw({ state: { timers, undo: [] } });
        act(() => {
            drawn.hook.result.current.open();
        });

        const ids = () => {
            const { view } = drawn.hook.result.current;

            return view.kind === 'open' ? view.rows.map(({ id }) => id) : [];
        };

        expect(ids()).toEqual(['a', 'b']);
        act(() => {
            drawn.hook.result.current.pause(row(drawn));
        });
        expect(ids()).toEqual(['a', 'b']);
    });
});

describe('the actions that end or lengthen a timer', () => {
    const done = (id: string) => makeEndedAway({ id, endedAt: Date.now() - 60_000 });
    const running = (id: string) => makeRunning({ id, endsAt: Date.now() + 60_000 });

    it('closes the section with its last row, so the next Start shows the closed bar', () => {
        const drawn = openWith({ timers: [done('a')], undo: [] });

        act(() => {
            drawn.hook.result.current.stop(row(drawn));
        });
        expect(drawn.focusAfterGone).toHaveBeenCalledTimes(1);
        start(drawn);
        expect(drawn.hook.result.current.view.kind).toBe('closed');
    });

    it('keeps the focus in the section after a Stop that leaves rows', () => {
        const drawn = openWith({ timers: [done('a'), done('b')], undo: [] });

        act(() => {
            drawn.hook.result.current.stop(row(drawn));
        });
        expect(drawn.focus.request).toHaveBeenLastCalledWith(TIMER_TRAY_HEADING_FOCUS_ID);
    });

    it('adds five minutes to a done timer and goes to its pause button', () => {
        const drawn = openWith({ timers: [done('a')], undo: [] });

        act(() => {
            drawn.hook.result.current.add(row(drawn));
        });
        expect(row(drawn)).toMatchObject({ kind: 'running', time: '5:00' });
        expect(prime).toHaveBeenCalledTimes(1);
        expect(drawn.focus.request).toHaveBeenLastCalledWith(timerPrimaryFocusId('a'));
    });

    it('ends running and done timers alike on "Stop all", and keeps no Undo', () => {
        const drawn = draw({ state: { timers: [running('a'), done('b')], undo: [] } });

        act(() => {
            drawn.hook.result.current.stopAll();
        });
        expect(drawn.store.getSnapshot()).toMatchObject({ timers: [], undo: [] });
    });

    it('forgets a refused Undo once the timer is back', () => {
        const drawn = openWith({ timers: [running('b'), ...nineOthers()], undo: [running('a')] });

        const rowOf = (id: string) => {
            const { view } = drawn.hook.result.current;
            const found = view.kind === 'open' ? view.rows.find((one) => one.id === id) : undefined;

            if (found === undefined) {
                throw new Error(`no row ${id}`);
            }

            return found;
        };

        act(() => {
            drawn.hook.result.current.undo(rowOf('a'));
        });
        expect(rowOf('a')).toMatchObject({ kind: 'cancelled', refusal: expect.any(String) });
        act(() => {
            drawn.hook.result.current.cancel(rowOf('b'));
        });
        act(() => {
            drawn.hook.result.current.undo(rowOf('a'));
        });
        act(() => {
            drawn.hook.result.current.cancel(rowOf('a'));
        });
        expect(rowOf('a')).toMatchObject({ kind: 'cancelled', refusal: undefined });
    });

    it('says the refusal of a Start past the limit', () => {
        const drawn = draw({ state: { timers: [{ ...running('a'), recipeId: 'other' }, ...nineOthers()], undo: [] } });

        start(drawn);

        expect(drawn.hook.result.current.offer).toMatchObject({ kind: 'start', refusal: expect.any(String) });
        expect(drawn.store.getSnapshot().timers).toHaveLength(10);

        act(() => {
            drawn.store.command({ kind: 'cancel', id: 'a', run: 1 });
        });
        expect(drawn.hook.result.current.offer).toMatchObject({ kind: 'start', refusal: undefined });
    });
});

describe('the clock, Close and leaving', () => {
    const running = (id: string) => makeRunning({ id, endsAt: Date.now() + 60_000 });

    it('lets "Done just now" move on when no timer runs', () => {
        const drawn = openWith({ timers: [makeEndedAway({ id: 'a', endedAt: Date.now() })], undo: [] });

        expect(row(drawn)).toMatchObject({ ago: 'Done just now' });
        act(() => {
            vi.advanceTimersByTime(120_000);
        });
        expect(row(drawn)).toMatchObject({ ago: 'Done 2 min ago' });
    });

    it('does nothing when a closed section is closed', () => {
        const drawn = draw({ state: { timers: [running('a')], undo: [] } });

        act(() => {
            drawn.hook.result.current.close();
        });

        expect(drawn.focus.request).not.toHaveBeenCalled();
    });

    it('asks for the forward control when only cancelled rows were left', () => {
        const drawn = openWith({ timers: [], undo: [running('a')] });

        act(() => {
            drawn.hook.result.current.close();
        });

        expect(drawn.focusAfterGone).toHaveBeenCalledTimes(1);
    });

    it('drops the held Undos when the page is left', () => {
        const drawn = openWith({ timers: [], undo: [running('a')] });

        drawn.hook.unmount();

        expect(drawn.store.getSnapshot().undo).toHaveLength(0);
    });

    it('gives a timer that appears while open the last place, which a pause does not move', () => {
        // The limit holds the commands to one timer, so a second one is put into the list, as a kept record can.
        let snapshot: TimerState = { timers: [running('b')], undo: [] };
        const listeners = new Set<() => void>();

        const publish = (next: TimerState): void => {
            snapshot = next;
            listeners.forEach((listener) => {
                listener();
            });
        };

        const drawn = draw({
            store: {
                ...createTimerStore(),
                getSnapshot: () => snapshot,
                subscribe: (listener) => {
                    listeners.add(listener);

                    return () => listeners.delete(listener);
                },
                command: (call) => {
                    if (call.kind === 'pause') {
                        publish(reduceTimer(snapshot, { ...call, nowMs: Date.now() }).state);
                    }
                },
            },
        });

        const ids = () => {
            const { view } = drawn.hook.result.current;

            return view.kind === 'open' ? view.rows.map(({ id }) => id) : [];
        };

        act(() => {
            drawn.hook.result.current.open();
        });

        act(() => {
            // Rings first, yet takes the last place.
            publish({ timers: [...snapshot.timers, makeRunning({ id: 'a', endsAt: Date.now() + 1000 })], undo: [] });
        });
        expect(ids()).toEqual(['b', 'a']);
        act(() => {
            drawn.hook.result.current.pause(row(drawn, 1));
        });
        expect(row(drawn, 1).kind).toBe('paused');
        expect(ids()).toEqual(['b', 'a']);
    });

    it('leaves the timer of another recipe be on "Stop all"', () => {
        const drawn = openWith({ timers: [{ ...running('a'), recipeId: 'other' }], undo: [] });

        act(() => {
            drawn.hook.result.current.stopAll();
        });

        expect(drawn.store.getSnapshot().timers.map(({ id }) => id)).toEqual(['a']);
    });

    it('primes the sound for an Undo and goes to the row’s pause button', () => {
        const drawn = openWith({ timers: [], undo: [running('a')] });

        act(() => {
            drawn.hook.result.current.undo(row(drawn));
        });

        expect(prime).toHaveBeenCalledTimes(1);
        expect(drawn.focus.request).toHaveBeenLastCalledWith(timerPrimaryFocusId('a'));
    });
});

describe('the first timer’s hint by how the cook presses', () => {
    it('is shown to a mouse cook at 200%, who has no tap target problem', async () => {
        const drawn = draw({ scale: 2, press: 'click' });
        await settle();
        start(drawn);

        expect(drawn.hook.result.current.hint).toBeDefined();
    });
});

describe('a refusal comes back only with a press', () => {
    const other = { recipeId: 'other', stepDigest: 'e', label: undefined, durationMs: 60_000 };

    const startOther = (drawn: Drawn) => {
        act(() => {
            drawn.store.start({ ...other, stepIndex: 0, origin: { kind: 'added' } });
        });
    };

    const clear = (drawn: Drawn, id: string) => {
        act(() => {
            drawn.store.command({ kind: 'cancel', id, run: 1 });
            drawn.store.command({ kind: 'discardUndo', id });
        });
    };

    it('closes the open section for a refused Start too, the press being the same (R20)', () => {
        const full = [{ ...makeRunning({ id: 'a' }), recipeId: 'other' }, ...nineOthers()];
        const drawn = draw({ state: { timers: full, undo: [] } });
        act(() => {
            drawn.hook.result.current.open();
        });

        start(drawn);

        expect(drawn.hook.result.current.view.kind).toBe('closed');
    });

    it('drops the refused Start once a place frees', () => {
        const full = [{ ...makeRunning({ id: 'a' }), recipeId: 'other' }, ...nineOthers()];
        const drawn = draw({ state: { timers: full, undo: [] } });
        start(drawn);
        clear(drawn, 'a');
        startOther(drawn);

        expect(drawn.hook.result.current.offer).toMatchObject({ kind: 'start', refusal: undefined });
    });

    it('drops the refused Undo once a place frees', () => {
        const drawn = openWith({
            timers: [makeRunning({ id: 'b' }), ...nineOthers()],
            undo: [makeRunning({ id: 'a' })],
        });

        const refusalOf = () => {
            const { view } = drawn.hook.result.current;
            const found = view.kind === 'open' ? view.rows.find(({ id }) => id === 'a') : undefined;

            return found?.kind === 'cancelled' ? found.refusal : 'no row';
        };

        act(() => {
            drawn.hook.result.current.undo({ id: 'a', run: 1 });
        });
        expect(refusalOf()).toBeDefined();

        // The place frees, and the other cancelled timer takes it again: nobody pressed the refused Undo since.
        act(() => {
            drawn.store.command({ kind: 'cancel', id: 'b', run: 1 });
        });
        act(() => {
            drawn.store.command({ kind: 'restore', id: 'b' });
        });

        expect(refusalOf()).toBeUndefined();
    });
});

describe('the ends of the hint and of "Stop all"', () => {
    it('takes the hint away when no timer is left', async () => {
        const drawn = draw();
        await settle();
        start(drawn);
        const id = drawn.store.getSnapshot().timers[0]?.id ?? '';

        act(() => {
            drawn.store.command({ kind: 'cancel', id, run: 1 });
        });

        expect(drawn.hook.result.current.hint).toBeUndefined();
    });

    it('records no hint for a Start made while the section is open', async () => {
        const drawn = openWith({ timers: [], undo: [makeRunning({ id: 'a' })] });
        await settle();
        start(drawn);

        expect(drawn.store.getSnapshot().timers).toHaveLength(1);
        expect(drawn.hint.markShown).not.toHaveBeenCalled();
    });

    it('shows and records no hint for a Start while another timer rings', async () => {
        const ringing = createTimerStore({ timers: [makeRinging({ id: 'a', recipeId: 'other' })], undo: [] });
        // A store with a place left, as one with a higher limit has.
        const drawn = draw({ store: { ...ringing, start: () => 'new' } });
        await settle();
        start(drawn);

        expect(drawn.hint.markShown).not.toHaveBeenCalled();
        expect(drawn.hook.result.current.hint).toBeUndefined();
    });

    it('ends a timer that is past its end and has not rung yet', () => {
        const drawn = draw({ state: { timers: [makeRunning({ id: 'a', endsAt: Date.now() - 1000 })], undo: [] } });

        act(() => {
            drawn.hook.result.current.stopAll();
        });

        expect(drawn.store.getSnapshot()).toMatchObject({ timers: [], undo: [] });
    });
});

describe('the width a done row’s words are fitted to', () => {
    it.each([
        ['a phone, less the words’ inset', { width: 390, height: 844, scale: 1 }, 358 - 60],
        ['a narrow page, with no inset', { width: 320, height: 568, scale: 2 }, 288],
    ])('is the open section on %s', (_, room, width) => {
        const drawn = draw({ room, state: { timers: [makeEndedAway({ id: 'a' })], undo: [] } });
        vi.mocked(trayRows).mockClear();
        act(() => {
            drawn.hook.result.current.open();
        });

        expect(vi.mocked(trayRows).mock.lastCall?.[0].space.width).toBe(width);
    });
});

/** A tab whose list is behind the record: another tab's tenth timer is kept, and this tab has not read it. */
const staleTab = async () => {
    const data = new Map<string, string>();

    const tab = async (): Promise<TimerStore> => {
        const { kept } = makeKeptStore(data);
        const store = createTimerStore(undefined, kept);

        store.connect();
        await kept.scope('A');
        await settleKept();

        return store;
    };

    const one = await tab();

    // Nine of the ten places are taken before the second tab reads the record.
    for (const { recipeId, stepIndex, stepDigest, origin } of nineOthers()) {
        one.start({ recipeId, stepIndex, stepDigest, origin, label: undefined, durationMs: 3_600_000 });
    }

    await settleKept();
    const two = await tab();

    const other = () => {
        two.start({
            recipeId: 'r1',
            stepIndex: 5,
            stepDigest: 'e',
            label: undefined,
            origin: { kind: 'added' },
            durationMs: 60_000,
        });
    };

    return { one, other };
};

const press = async (drawn: Drawn, action: (model: Drawn['hook']['result']['current']) => void) => {
    await settleKept(() => {
        action(drawn.hook.result.current);
    });
};

describe('a refusal that arrives late', () => {
    it('shows the words at Start when the record refuses the start, and puts the focus back on Start', async () => {
        const { one, other } = await staleTab();
        const drawn = draw({ store: one });

        await settleKept(other);
        await press(drawn, (model) => {
            model.start();
        });

        expect(drawn.hook.result.current.offer).toMatchObject({ kind: 'start', refusal: expect.any(String) });
        // The started line took the focus at the press, and the refusal takes the line away.
        expect(drawn.focus.request).toHaveBeenLastCalledWith(TIMER_START_FOCUS_ID);
    });

    /** A cancelled row of this tab, while the record's last place is taken by another tab's timer. */
    const cancelledBehind = async () => {
        const { one, other } = await staleTab();
        const drawn = draw({ store: one });

        await press(drawn, (model) => {
            model.start();
        });
        await press(drawn, (model) => {
            model.open();
        });
        await press(drawn, (model) => {
            model.cancel(row(drawn));
        });
        await settleKept(other);

        return drawn;
    };

    it('shows the words in the row when the record refuses its Undo', async () => {
        const drawn = await cancelledBehind();

        await press(drawn, (model) => {
            model.undo(row(drawn));
        });

        expect(row(drawn)).toMatchObject({ kind: 'cancelled', refusal: expect.any(String) });
    });

    it('leaves the focus on the control the cook pressed since, when a refusal comes late', async () => {
        const drawn = await cancelledBehind();
        const { id } = row(drawn);
        drawn.focus.focusedId.mockReturnValue(timerPrimaryFocusId('another-row'));
        drawn.focus.request.mockClear();

        await press(drawn, (model) => {
            model.undo(row(drawn));
        });

        expect(row(drawn)).toMatchObject({ id, refusal: expect.any(String) });
        // The press asked once. The refusal asks for nothing.
        expect(drawn.focus.request).toHaveBeenCalledTimes(1);
    });

    it('puts the focus back on the row’s Undo when the record refuses it', async () => {
        const drawn = await cancelledBehind();
        const { id } = row(drawn);

        act(() => {
            drawn.hook.result.current.undo(row(drawn));
        });
        drawn.focus.request.mockClear();
        await settleKept();

        expect(drawn.focus.request).toHaveBeenLastCalledWith(timerPrimaryFocusId(id));
    });

    it('holds no Undo when the refusal arrives after the section closed', async () => {
        const drawn = await cancelledBehind();

        act(() => {
            drawn.hook.result.current.undo(row(drawn));
        });
        await press(drawn, (model) => {
            model.close();
        });

        expect(drawn.store.getSnapshot().undo).toEqual([]);
    });
});

describe('closing and the focus', () => {
    it('brings the timer back on every Undo: cancel, Undo, cancel, Undo (#822)', () => {
        const drawn = draw();
        start(drawn);
        act(() => {
            drawn.hook.result.current.open();
        });

        for (const turn of [1, 2]) {
            act(() => {
                drawn.hook.result.current.cancel(row(drawn));
            });
            act(() => {
                drawn.hook.result.current.undo(row(drawn));
            });

            expect(row(drawn).kind, `turn ${String(turn)}`).toBe('running');
        }
    });

    it('closes without a focus request when the cook presses something else, and lets the Undo go', () => {
        const drawn = draw();
        start(drawn);
        act(() => {
            drawn.hook.result.current.open();
        });
        act(() => {
            drawn.hook.result.current.cancel(row(drawn));
        });
        drawn.focus.request.mockClear();

        act(() => {
            drawn.hook.result.current.closeQuietly();
        });

        expect(drawn.hook.result.current.view.kind).toBe('none');
        expect(drawn.store.getSnapshot().undo).toEqual([]);
        expect(drawn.focus.request).not.toHaveBeenCalled();
        expect(drawn.focusAfterGone).not.toHaveBeenCalled();
    });
});

describe('the rows follow the store', () => {
    const minute = (id: string) => makeRunning({ id, endsAt: Date.now() + 60_000 });

    it('counts a running timer down while another is paused', () => {
        const drawn = openWith({ timers: [makePaused({ id: 'a' }), minute('b')], undo: [] });

        const timeOfRunning = () => {
            const { view } = drawn.hook.result.current;

            return view.kind === 'open' ? view.rows.flatMap((one) => (one.kind === 'running' ? [one.time] : [])) : [];
        };

        expect(timeOfRunning()).toEqual(['1:00']);
        act(() => {
            vi.advanceTimersByTime(1000);
        });
        expect(timeOfRunning()).toEqual(['0:59']);
    });

    it('cancels the row it was pressed on, and the first still runs', () => {
        const drawn = openWith({ timers: [minute('a'), minute('b')], undo: [] });

        act(() => {
            drawn.hook.result.current.cancel(row(drawn, 1));
        });

        expect([row(drawn).kind, row(drawn, 1).kind]).toEqual(['running', 'cancelled']);
    });

    it('leaves the rows as they are when the store refuses a Cancel', () => {
        const drawn = openWith({ timers: [minute('a')], undo: [] });

        act(() => {
            drawn.hook.result.current.cancel({ id: 'a', run: 99 });
        });

        expect(row(drawn).kind).toBe('running');
        expect(drawn.store.getSnapshot().undo).toEqual([]);
    });

    it('rings when the page opens while a timer rings already', () => {
        const drawn = draw({ state: { timers: [makeRinging({ id: 'a' })], undo: [] } });
        const { view } = drawn.hook.result.current;

        expect(view).toMatchObject({ kind: 'closed', bar: { kind: 'ringing' } });
    });
});
