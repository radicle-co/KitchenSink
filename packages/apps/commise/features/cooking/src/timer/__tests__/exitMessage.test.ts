/**
 * What cooking mode says on the way out about this recipe's timer. The first row types the whole running
 * sentence; the others fill theirs from the catalogue by the house helper. Each row names the mutant it kills.
 */
import { fillTemplate, resolveMessages } from '@commise/i18n';
import type { TimerState } from '@kitchensink/cooking-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { makeCookingRecipe } from '../../__fixtures__/makeCookingRecipe.js';
import { cookingMessages } from '../../messages.js';
import { createTimerStore } from '../timerStore.js';
import { EXIT_MESSAGE_MS, exitMessageOf } from '../exitMessage.js';

const en = resolveMessages(cookingMessages, 'en');
const MINUTE = 60_000;
const START = Date.parse('2026-11-20T10:00:00.000Z');
const STEP = { stepIndex: 2, stepDigest: 's1:0000000d', label: undefined, origin: { kind: 'added' } } as const;

beforeEach(() => {
    vi.useFakeTimers({ now: START });
});

afterEach(() => {
    vi.useRealTimers();
});

/** One timer of `recipeId` in the given state, made by the real store so its shape is the app's. */
function stateOf(
    kind: 'running' | 'paused' | 'ringing',
    overrides: { recipeId?: string; label?: { kind: 'typed'; text: string } } = {},
): TimerState {
    const store = createTimerStore();
    const disconnect = store.connect();
    const id = store.start({
        ...STEP,
        ...(overrides.label === undefined ? {} : { label: overrides.label }),
        recipeId: overrides.recipeId ?? 'r1',
        durationMs: 5 * MINUTE,
    });
    const run = store.getSnapshot().timers[0]?.run ?? 1;

    if (id === undefined) {
        throw new Error('the store refused the first timer');
    }

    if (kind === 'paused') {
        store.command({ kind: 'pause', id, run });
    }

    if (kind === 'ringing') {
        vi.advanceTimersByTime(6 * MINUTE);
    }

    const state = store.getSnapshot();
    disconnect();

    return state;
}

const message = (state: TimerState, overrides: { recipeId?: string; nowMs?: number; recipe?: false } = {}) =>
    exitMessageOf({
        state,
        recipeId: overrides.recipeId ?? 'r1',
        recipe: overrides.recipe === false ? undefined : makeCookingRecipe({ id: 'r1', title: 'Soup' }),
        copy: en,
        locale: 'en',
        nowMs: overrides.nowMs ?? START,
    });

describe('exitMessageOf', () => {
    it('says a running timer keeps running, named by its typed label', () => {
        const state = stateOf('running', { label: { kind: 'typed', text: 'Rice' } });

        expect(message(state)).toBe('Your Rice timer keeps running. It rings only in cooking mode.');
    });

    it('says a paused timer is paused (mutant: the running text for every live timer)', () => {
        const state = stateOf('paused', { label: { kind: 'typed', text: 'Rice' } });

        expect(message(state)).toBe(fillTemplate(en.exit.timerPaused, { label: 'Rice' }));
    });

    it('says nothing for a ringing timer, which already has the cook’s attention (mutant: any held timer)', () => {
        expect(message(stateOf('ringing'))).toBeUndefined();
    });

    it('says nothing for an ended-away timer', () => {
        const ringing = stateOf('ringing').timers.find((timer) => timer.kind === 'ringing');

        if (ringing === undefined) {
            throw new Error('the case needs a ringing timer');
        }

        const state: TimerState = { timers: [{ ...ringing, kind: 'endedAway' }], undo: [] };

        expect(message(state)).toBeUndefined();
    });

    it('says nothing with no timer', () => {
        expect(message({ timers: [], undo: [] })).toBeUndefined();
    });

    it('says nothing for a running timer with no time left, which rings now (mutant: no time-left check)', () => {
        const state = stateOf('running');

        expect(message(state, { nowMs: START + 5 * MINUTE })).toBeUndefined();
    });

    it('says nothing when only another recipe’s timer runs (mutant: no recipe id filter)', () => {
        const state = stateOf('running', { recipeId: 'other' });

        expect(message(state)).toBeUndefined();
    });

    it('names an unnamed timer by its step, in this recipe and while it loads, never by the recipe title', () => {
        const state = stateOf('running');
        const stepName = fillTemplate(en.timer.stepLabel, { n: 3 });

        expect(message(state, { recipe: false })).toBe(fillTemplate(en.exit.timerRunning, { label: stepName }));
        expect(message(state)).not.toContain('Soup');
    });
});

describe('exitMessageOf with several timers (R57)', () => {
    /** `running` timers with time left, then `paused` ones, all of one recipe. */
    function several(running: number, paused: number, recipeId = 'r1'): TimerState {
        const timers = Array.from({ length: running + paused }, (_, index) => {
            const one = stateOf(index < running ? 'running' : 'paused', { recipeId }).timers.at(0);

            if (one === undefined) {
                throw new Error('the case needs a timer');
            }

            return { ...one, id: `${recipeId}-${String(index)}`, ordinal: index + 1 };
        });

        return { timers, undo: [] };
    }

    it.each([
        [2, 0, '2 timers keep running. They ring only in cooking mode.'],
        [1, 1, '1 timer keeps running, and 1 is paused. It rings only in cooking mode.'],
        [2, 1, '2 timers keep running, and 1 is paused. They ring only in cooking mode.'],
        [1, 2, '1 timer keeps running, and 2 are paused. It rings only in cooking mode.'],
        [0, 2, 'Your 2 timers are paused. Open cooking mode to start them again.'],
    ])('counts %i running and %i paused', (running, paused, words) => {
        expect(message(several(running, paused))).toBe(words);
    });

    it('does not count a timer of another recipe (AE41)', () => {
        const mine = several(1, 0);
        const both = { ...mine, timers: [...mine.timers, ...several(1, 0, 'other').timers] };

        expect(message(both)).toBe(message(mine));
    });

    it('does not count a ringing timer or one with no time left', () => {
        const mine = several(1, 0);
        const ringing = stateOf('ringing').timers;

        expect(message({ ...mine, timers: [...mine.timers, ...ringing] })).toBe(message(mine));
        expect(message(several(2, 1), { nowMs: START + 60 * MINUTE })).toBe(message(several(0, 1)));
    });
});

describe('EXIT_MESSAGE_MS', () => {
    it('is longer than the 6 s of an Undo, so two sentences can be read', () => {
        expect(EXIT_MESSAGE_MS).toBe(8000);
    });
});
