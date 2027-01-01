import { TIMER_LIMIT } from '@kitchensink/cooking-core';
import { describe, expect, it } from 'vitest';

import { makeEndedAway, makePaused, makeRunning, NOW } from '../__fixtures__/makeSectionTimers.js';
import { makeViewInput } from '../__fixtures__/makeViewInput.js';
import { timerSectionMessages } from '../timerSectionMessages.js';
import { trayRows } from '../trayRows.js';
import type { TrayRowsInput } from '../trayRows.js';

const typed = (text: string) => ({ kind: 'typed', text }) as const;
const rows = (overrides: Partial<TrayRowsInput>) => trayRows(makeViewInput(overrides));
const roast = makeRunning({ id: 'roast', label: typed('Roast'), endsAt: NOW + 1_100_000 });
const water = makeRunning({ id: 'water', label: typed('Water'), endsAt: NOW + 192_000 });
const done = makeEndedAway({ id: 'done', label: typed('Garlic') });

describe('the order of the rows (R20, KTD10)', () => {
    it('puts done first, then the next to ring', () => {
        expect(rows({ state: { timers: [roast, water, done], undo: [] } }).map((row) => row.id)).toEqual([
            'done',
            'water',
            'roast',
        ]);
    });

    it('keeps the order it opened with, a cancelled row in its place and a new timer last', () => {
        const late = makeRunning({ id: 'new', endsAt: NOW + 5000 });
        const result = rows({ state: { timers: [roast, late], undo: [water] }, order: ['water', 'roast'] });

        expect(result.map((row) => [row.id, row.kind])).toEqual([
            ['water', 'cancelled'],
            ['roast', 'running'],
            ['new', 'running'],
        ]);
    });
});

describe('what a row says aloud', () => {
    it.each([
        [
            'paused',
            { timers: [makePaused({ label: typed('Rice') })], undo: [] },
            'Rice, paused, 3 minutes 12 seconds left, step\u00a01',
        ],
        ['done', { timers: [done], undo: [] }, 'Garlic timer done, step\u00a01'],
        ['cancelled', { timers: [], undo: [water] }, 'Water timer cancelled, step\u00a01'],
    ])('for a %s row', (_, state, spoken) => {
        expect(rows({ state })[0]?.spoken).toBe(spoken);
    });
});

describe('the step after what a row says', () => {
    it('is joined by the message', () => {
        const copy = timerSectionMessages.en;
        const marked = { ...copy, tray: { ...copy.tray, spokenPlace: '{words} | {place}' } };

        expect(rows({ copy: marked, locale: 'ja', state: { timers: [done], undo: [] } })[0]?.spoken).toBe(
            'Garlic timer done | step\u00a01',
        );
    });
});

describe('who a row is about', () => {
    it('reads the name of an offered timer from its step', () => {
        const offered = makeRunning({ stepIndex: 1 });

        expect(rows({ state: { timers: [offered], undo: [] } })[0]?.name).toBe('Roast');
    });

    it('places a timer named by its step at that step', () => {
        const unnamed = makeRunning({ stepIndex: 2, origin: { kind: 'offer', lineIndex: null } });

        expect(rows({ state: { timers: [unnamed], undo: [] } })[0]?.place).toEqual({
            kind: 'step',
            label: undefined,
            step: 3,
        });
    });
});

describe('what a row says', () => {
    it('gives a running row its time, share and step', () => {
        expect(rows({ state: { timers: [water], undo: [] } })[0]).toMatchObject({
            time: '3:12',
            fraction: 0.32,
            place: { kind: 'step', label: 'Step\u00a01', step: 1 },
            spoken: 'Water, 3 minutes 12 seconds left, step\u00a01',
        });
    });

    it('says "Paused, step 3" (R18)', () => {
        const paused = makePaused({ stepIndex: 2, label: typed('Water') });

        expect(rows({ state: { timers: [paused], undo: [] } })[0]).toMatchObject({
            place: { label: 'Paused, step\u00a03' },
        });
    });

    it('says only "Paused" when the name is "Step 3", and never the step twice', () => {
        const origin = { kind: 'offer', lineIndex: null } as const;
        const paused = makePaused({ id: 'p', stepIndex: 2, origin });
        const running = makeRunning({ id: 'r', stepIndex: 2, origin, ordinal: 2 });
        const [first, second] = rows({ state: { timers: [running, paused], undo: [] } });

        expect(first).toMatchObject({ name: 'Step\u00a03', place: { label: undefined, step: 3 } });
        expect(first).toMatchObject({ spoken: 'Step\u00a03, 3 minutes 12 seconds left' });
        expect(second).toMatchObject({ place: { label: 'Paused' } });
    });

    it('names another recipe, and keeps the word "Paused" there (spec 17)', () => {
        const paused = makePaused({ recipeId: 'r2' });

        expect(rows({ state: { timers: [paused], undo: [] } })[0]).toMatchObject({
            place: { kind: 'recipe', label: 'Paused, Apple crumble', recipeId: 'r2' },
        });
    });

    it.each([
        ['r2', 'Apple crumble'],
        ['gone', 'Another recipe'],
    ])('says aloud the recipe of a running row of recipe %s (R32)', (recipeId, recipe) => {
        const custard = makeRunning({ recipeId, run: 2, label: typed('Custard') });

        expect(rows({ state: { timers: [custard], undo: [] } })[0]).toMatchObject({
            run: 2,
            spoken: `Custard, 3 minutes 12 seconds left, ${recipe}`,
        });
    });

    it('says "Another recipe", with no words of the step, when the recipe cannot be read (R32)', () => {
        const gone = makeEndedAway({ recipeId: 'gone', stepIndex: 2 });

        expect(rows({ state: { timers: [gone], undo: [] } })[0]).toMatchObject({
            name: 'Step\u00a03',
            place: { label: 'Another recipe' },
            words: { lines: [], range: undefined },
        });
    });

    it.each([
        [30_000, 'Done just now'],
        [120_000, 'Done 2 min ago'],
        [3_900_000, 'Done 1 h 05 min ago'],
    ])('says how long ago a done timer ended: %i ms', (elapsed, ago) => {
        const timer = makeEndedAway({ endedAt: NOW - elapsed });

        expect(rows({ state: { timers: [timer], undo: [] } })[0]).toMatchObject({ kind: 'done', ago });
    });

    it('says the limit only on the row whose Undo was refused', () => {
        const result = rows({ state: { timers: [], undo: [water, roast] }, refused: new Set(['roast']) });

        expect(result.map((row) => row.kind === 'cancelled' && row.refusal)).toEqual([
            undefined,
            `You can run ${String(TIMER_LIMIT)} timers at once. Stop one, then press Undo.`,
        ]);
    });
});
