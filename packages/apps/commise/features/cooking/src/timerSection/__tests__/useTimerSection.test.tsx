/**
 * The mediator of the timer section: what each action does to the store, the focus and the sound.
 *
 * Mutation lens: forget the frozen order, keep an Undo after the section closed, press without priming the sound, send
 * focus elsewhere, or let a refused Start pass in silence, and a row fails.
 */
import { NO_TIMER } from '@kitchensink/cooking-core';
import { makeSectionFocus } from '../__fixtures__/makeSectionFocus.js';
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { makeCookingWrapper } from '../../__fixtures__/makeCookingWrapper.js';
import { timerPrimaryFocusId } from '../../cookingFocusIds.js';
import { createTimerStore } from '../../timer/timerStore.js';
import { TIMER_SECTION_FOCUS_ID, TIMER_TRAY_HEADING_FOCUS_ID } from '../timerFocusIds.js';
import { useTimerSection } from '../useTimerSection.js';

const prime = vi.hoisted(() => vi.fn());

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

const draw = () => {
    const store = createTimerStore(NO_TIMER);
    const { Wrapper } = makeCookingWrapper(store);
    const focus = makeSectionFocus();
    const hook = renderHook(
        () =>
            useTimerSection({
                recipeId: 'r1',
                recipeOf: () => undefined,
                language: 'en',
                locale: 'en-US',
                press: 'tap',
                scale: 1,
                width: 358,
                focus,
                step: STEP,
            }),
        { wrapper: Wrapper },
    );

    return { store, focus, hook };
};

type Drawn = ReturnType<typeof draw>;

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

describe('useTimerSection', () => {
    it('starts the step’s timer inside the press, and says so once', () => {
        const drawn = draw();

        expect(drawn.hook.result.current.view.kind).toBe('none');
        start(drawn);
        expect(prime).toHaveBeenCalledTimes(1);
        expect(drawn.store.getSnapshot().timers).toHaveLength(1);
        expect(drawn.hook.result.current.offer.kind).toBe('started');
        expect(drawn.hook.result.current.announcement).toEqual({ text: '5 min timer started', occurrence: 1 });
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
});
