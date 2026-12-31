/**
 * The sound and the one announcement of a ringing timer (R23, R58; AE14, AE16, AE40). Mutation lens: a second
 * announcement as time passes, a later or a simultaneous timer left unsaid, a text rebuilt during the ring, and a sound
 * with no Stop on screen each fail a row here.
 */
import type { TimerState } from '@kitchensink/cooking-core';
import { act, cleanup, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AlarmSoundContext, type AlarmSound } from '../../../timer/alarmSound.js';
import { TimerStoreContext } from '../../../timer/timerContext.js';
import { createTimerStore, type TimerStore } from '../../../timer/timerStore.js';
import { NOW, makeRinging, makeRunning } from '../../__fixtures__/makeSectionTimers.js';
import { CRUMBLE, SOUP } from '../../__fixtures__/makeViewInput.js';
import type { TimerRecipe } from '../../trayRows.js';
import { useRinging, type RingingInput } from '../useRinging.js';

const sound = { prime: vi.fn(), play: vi.fn(), stop: vi.fn() } satisfies AlarmSound;

const garlic = makeRinging({ id: 'g', stepIndex: 2, label: { kind: 'typed', text: 'Garlic' } });
const water = makeRinging({ id: 'w', label: { kind: 'typed', text: 'Water' } });
const lateWater = makeRunning({ id: 'w', label: { kind: 'typed', text: 'Water' }, endsAt: NOW + 5_000 });

const recipeOf = (id: string): TimerRecipe | undefined => (id === 'r1' ? SOUP : id === 'r2' ? CRUMBLE : undefined);

const INPUT: RingingInput = { sectionShown: true, recipeId: 'r1', recipeOf };

beforeEach(() => {
    vi.useFakeTimers({ now: NOW });
    sound.play.mockClear();
    sound.stop.mockClear();
});

afterEach(() => {
    cleanup();
    vi.useRealTimers();
});

function mount(store: TimerStore, input: RingingInput = INPUT) {
    const wrapper = ({ children }: { readonly children: ReactNode }): ReactNode => (
        <AlarmSoundContext value={sound}>
            <TimerStoreContext value={store}>{children}</TimerStoreContext>
        </AlarmSoundContext>
    );
    const heard: string[] = [];
    let last = 0;
    const view = renderHook(
        (props: RingingInput) => {
            const ringing = useRinging(props);

            if (ringing.occurrence !== last) {
                last = ringing.occurrence;
                heard.push(ringing.announcement);
            }

            return ringing;
        },
        { wrapper, initialProps: input },
    );

    return { view, heard };
}

const storeOf = (...timers: TimerState['timers']) => createTimerStore({ timers, undo: [] });

describe('useRinging: the announcement', () => {
    it('says the name and the step once, however long the ring lasts', () => {
        const { heard, view } = mount(storeOf(garlic));

        act(() => {
            vi.advanceTimersByTime(120_000);
        });
        view.rerender(INPUT);

        expect(heard).toEqual(['Garlic done. Step\u00a03.']);
    });

    it('says nothing while nothing rings', () => {
        const { heard, view } = mount(storeOf(lateWater));

        expect(heard).toEqual([]);
        expect(view.result.current.announcement).toBe('');
    });

    it('says a timer that ends while another rings, at once', () => {
        const store = storeOf(garlic, lateWater);
        const disconnect = store.connect();
        const { heard } = mount(store);

        act(() => {
            vi.advanceTimersByTime(5_000);
        });
        disconnect();

        expect(heard).toEqual(['Garlic done. Step\u00a03.', 'Water done. Step\u00a01.']);
    });

    it('says two timers that ring together in one announcement, and nothing again when one is stopped', () => {
        const store = storeOf(garlic, water);
        const { heard } = mount(store);

        act(() => {
            store.command({ kind: 'stop', id: 'g', run: 1 });
        });

        expect(heard).toEqual(['Garlic done. Step\u00a03. Water done. Step\u00a01.']);
    });

    it('says the same words again for a new run', () => {
        const store = storeOf(garlic);
        const disconnect = store.connect();
        const { heard } = mount(store);

        act(() => {
            store.command({ kind: 'addTime', id: 'g', run: 1, addMs: 5_000 });
        });
        act(() => {
            vi.advanceTimersByTime(5_000);
        });
        disconnect();

        expect(heard).toEqual(['Garlic done. Step\u00a03.', 'Garlic done. Step\u00a03.']);
    });

    it('does not say a ring again when the recipe read answers during it', () => {
        const other = makeRinging({ id: 'g', recipeId: 'r2', label: { kind: 'typed', text: 'Garlic' } });
        const { heard, view } = mount(storeOf(other), { ...INPUT, recipeOf: () => undefined });

        view.rerender(INPUT);

        expect(heard).toEqual(['Garlic done. Another recipe.']);
        expect(view.result.current.announcement).toBe('Garlic done. Another recipe.');
    });

    it('names the other recipe instead of a step', () => {
        const other = makeRinging({ id: 'g', recipeId: 'r2', label: { kind: 'typed', text: 'Garlic' } });
        const { heard } = mount(storeOf(other));

        expect(heard).toEqual(['Garlic done. Apple crumble.']);
    });

    it('says a step name once', () => {
        const unnamed = makeRinging({ stepIndex: 1, origin: { kind: 'added' } });
        const { heard } = mount(storeOf(unnamed));

        expect(heard).toEqual(['Step\u00a02 done.']);
    });
});

describe('useRinging: the sound', () => {
    it('sounds while a section with Stop is on screen, and keeps one ring through a re-render', () => {
        const { view } = mount(storeOf(garlic));

        view.rerender(INPUT);

        expect(sound.play).toHaveBeenCalledTimes(1);
        expect(sound.stop).not.toHaveBeenCalled();
    });

    it('never sounds without a section on screen, and stops when it leaves', () => {
        const { view } = mount(storeOf(garlic), { ...INPUT, sectionShown: false });

        expect(sound.play).not.toHaveBeenCalled();

        view.rerender(INPUT);
        view.rerender({ ...INPUT, sectionShown: false });

        expect(sound.play).toHaveBeenCalledTimes(1);
        expect(sound.stop).toHaveBeenCalledTimes(1);
    });

    it('stops when the last ringing timer is silenced', () => {
        const store = storeOf(garlic);
        mount(store);

        act(() => {
            store.command({ kind: 'silence', id: 'g', run: 1 });
        });

        expect(sound.stop).toHaveBeenCalledTimes(1);
    });
});
