import { describe, expect, it } from 'vitest';

import { makeEndedAway, makePaused, makeRinging, makeRunning, NOW } from '../__fixtures__/makeSectionTimers.js';
import { makeViewInput } from '../__fixtures__/makeViewInput.js';
import { sectionView } from '../sectionView.js';
import { timerSectionMessages } from '../timerSectionMessages.js';
import type { SectionViewInput } from '../sectionView.js';
import type { ActiveTimer } from '@kitchensink/cooking-core';

const view = (timers: ActiveTimer[], overrides: Partial<SectionViewInput> = {}) =>
    sectionView({ ...makeViewInput({ state: { timers, undo: [] } }), open: false, press: 'tap', ...overrides });

const bar = (timers: ActiveTimer[], overrides: Partial<SectionViewInput> = {}) => {
    const result = view(timers, overrides);

    if (result.kind !== 'closed') {
        throw new Error(`expected a closed section, got ${result.kind}`);
    }

    return result.bar;
};

const water = makeRunning({ id: 'w', label: { kind: 'typed', text: 'Water' }, endsAt: NOW + 192_000 });
const roast = makeRunning({ id: 'r', label: { kind: 'typed', text: 'Roast' }, endsAt: NOW + 1_100_000 });

describe('the closed timer section', () => {
    it('is nothing without a timer (R10)', () => {
        expect(view([])).toEqual({ kind: 'none' });
    });

    it('shows one timer without a count (R11, AE7)', () => {
        expect(bar([roast])).toMatchObject({ kind: 'counting', time: '19 min', count: undefined });
    });

    it('shows the timer that rings next and the count (AE7)', () => {
        expect(bar([roast, water])).toMatchObject({
            time: '3:12',
            name: ['Water', 'Step\u00a01'],
            count: { n: 2, words: '2 timers' },
            spoken: 'Timers. Water, 3 minutes 12 seconds left. 2 running. Open.',
        });
    });

    it('lets a running timer lead over a paused one, however short (R11)', () => {
        const paused = makePaused({ id: 'p', remainingMs: 1000 });

        expect(bar([paused, roast])).toMatchObject({ time: '19 min', pausedWord: undefined });
    });

    it('leads with the timer paused last when all are paused', () => {
        const first = makePaused({ id: 'a', remainingMs: 60_000, pausedAt: NOW - 5000 });
        const last = makePaused({ id: 'b', remainingMs: 120_000, pausedAt: NOW - 1000 });

        expect(bar([first, last])).toMatchObject({ time: '2:00', pausedWord: 'paused' });
    });

    it('gives a name of "Step n" no second form', () => {
        const unnamed = makeRunning({ stepIndex: 2, origin: { kind: 'offer', lineIndex: null } });

        expect(bar([unnamed])).toMatchObject({ name: ['Step\u00a03'] });
    });

    it('lets a silenced done timer lead over a running one, and keeps the count (AE42)', () => {
        const done = makeEndedAway({ id: 'd', label: { kind: 'typed', text: 'Roast' } });

        expect(bar([water, done])).toMatchObject({
            kind: 'done',
            name: ['Roast', 'Step\u00a01'],
            lines: {
                plain: { before: undefined, inline: 'Tap to open' },
                withAgo: { before: '2 min ago', inline: '2 min ago. Tap to open' },
            },
            action: 'Tap to open',
            shortLine: undefined,
            count: { n: 2, words: '2 timers' },
        });
    });

    it('says "Just now" in the first minute', () => {
        expect(bar([makeEndedAway({ endedAt: NOW - 59_000 })])).toMatchObject({
            lines: { withAgo: { before: 'Just now' } },
        });
    });

    it('rings while any done timer sounds, and names both (R26)', () => {
        const garlic = makeRinging({ id: 'g', label: { kind: 'typed', text: 'Garlic' }, endedAt: NOW - 1000 });
        const silenced = makeEndedAway({ id: 'w', label: { kind: 'typed', text: 'Water' }, endedAt: NOW - 90_000 });

        expect(bar([garlic, silenced], { press: 'click' })).toMatchObject({
            kind: 'ringing',
            name: ['Water, Garlic'],
            doneWord: 'done',
            action: 'Click to silence',
            lines: {
                plain: { before: 'done', inline: 'done. Click to silence' },
                withAgo: { before: 'done. Just now', inline: 'done. Just now. Click to silence' },
            },
            shortLine: 'done. Silence',
            spoken: 'Timers. Water, Garlic done. 2 timers. Silence and open.',
        });
    });

    it('names the other recipe in the name of its running timer, never "Step n" for it (R32)', () => {
        const custard = makeRunning({ recipeId: 'r2', label: { kind: 'typed', text: 'Custard' } });

        expect(bar([custard])).toMatchObject({ name: ['Custard, Apple crumble', 'Custard'] });
    });

    it('gives the other recipe of one waiting timer beside its one name', () => {
        const custard = makeEndedAway({ recipeId: 'r2', label: { kind: 'typed', text: 'Custard' } });

        expect(bar([custard])).toMatchObject({
            name: ['Custard'],
            waiting: undefined,
            lines: {
                plain: { before: 'Apple crumble', inline: 'Apple crumble. Tap to open' },
                withAgo: { before: '2 min ago. Apple crumble' },
            },
        });
    });

    it('shows no recipe for two waiting, says each name with its own, and counts the waiting (R26)', () => {
        const custard = makeRinging({ id: 'c', recipeId: 'r2', label: { kind: 'typed', text: 'Custard' } });
        const garlic = makeRinging({ id: 'g', label: { kind: 'typed', text: 'Garlic' }, endedAt: NOW - 500 });
        const result = bar([custard, garlic, water]);

        expect(result).toMatchObject({
            waiting: '2 timers',
            count: { n: 3 },
            lines: { plain: { before: 'done' } },
        });
        expect(result.spoken).toBe('Timers. Custard done. Apple crumble. Garlic done. 3 timers. Silence and open.');
    });
});

describe('the words of one timer', () => {
    it('heads one open row with "1 timer"', () => {
        expect(view([roast], { open: true })).toMatchObject({ heading: '1 timer' });
    });

    it('asks a mouse to click to open', () => {
        expect(bar([makeEndedAway()], { press: 'click' })).toMatchObject({ action: 'Click to open' });
    });
});

describe('what the closed bar says aloud', () => {
    it('says how long ago the done timers ended, or "Just now"', () => {
        expect(bar([makeEndedAway({ label: { kind: 'typed', text: 'Roast' } })]).spoken).toBe(
            'Timers. Roast done, 2 min ago. Open.',
        );
        expect(bar([makeEndedAway({ label: { kind: 'typed', text: 'Roast' }, endedAt: NOW - 1000 })]).spoken).toBe(
            'Timers. Roast done, Just now. Open.',
        );
    });

    it('says the other recipe after the running timer and after the one done timer (R32)', () => {
        const label = { kind: 'typed', text: 'Custard' } as const;

        expect(bar([makeRunning({ recipeId: 'r2', label })]).spoken).toBe(
            'Timers. Custard, 3 minutes 12 seconds left. Apple crumble. Open.',
        );
        expect(bar([makeEndedAway({ recipeId: 'r2', label })]).spoken).toBe(
            'Timers. Custard done, 2 min ago. Apple crumble. Open.',
        );
    });

    it('says how long ago after the names of several ended timers, one of another recipe', () => {
        const custard = makeEndedAway({ id: 'c', recipeId: 'r2', label: { kind: 'typed', text: 'Custard' } });
        const garlic = makeEndedAway({ id: 'g', label: { kind: 'typed', text: 'Garlic' }, endedAt: NOW - 60_000 });

        expect(bar([custard, garlic]).spoken).toBe(
            'Timers. Custard done. Apple crumble. Garlic done. 2 min ago. 2 timers. Open.',
        );
    });

    it('says a paused lead is paused, and counts no paused timer as running', () => {
        const paused = makePaused({ id: 'p', label: { kind: 'typed', text: 'Rice' } });

        expect(bar([paused]).spoken).toBe('Timers. Rice, paused, 3 minutes 12 seconds left. Open.');
        expect(bar([water, paused]).spoken).toBe('Timers. Water, 3 minutes 12 seconds left. Open.');
    });

    it('is nothing when only an Undo is held and the section is closed', () => {
        expect(view([], { state: { timers: [], undo: [water] } })).toEqual({ kind: 'none' });
    });
});

describe('the separators come from the messages and the locale', () => {
    const copy = timerSectionMessages.en;
    const marked: SectionViewInput['copy'] = {
        ...copy,
        bar: {
            ...copy.bar,
            nameWithRecipe: '{name} + {recipe}',
            sentences: '{first} / {next}',
            lastSentence: '{words} #',
        },
    };
    const custard = makeEndedAway({ id: 'c', recipeId: 'r2', label: { kind: 'typed', text: 'Custard' } });
    const garlic = makeRinging({ id: 'g', label: { kind: 'typed', text: 'Garlic' }, endedAt: NOW - 500 });
    const running = makeRunning({ recipeId: 'r2', label: { kind: 'typed', text: 'Custard' } });
    const japanese = new Intl.ListFormat('ja', { type: 'unit', style: 'short' }).format(['Custard', 'Garlic']);

    it('leaves no English comma or full stop in a ringing bar', () => {
        const result = bar([custard, garlic], { copy: marked, locale: 'ja' });

        expect(result).toMatchObject({
            name: [japanese],
            lines: { withAgo: { inline: 'done / Just now / Tap to silence' } },
            shortLine: 'done / Silence',
            spoken: 'Timers / Custard done / Apple crumble / Garlic done / 2 timers / Silence and open #',
        });
        expect(japanese).not.toContain(',');
    });

    it('joins a running name with its recipe by the message', () => {
        expect(bar([running], { copy: marked })).toMatchObject({
            name: ['Custard + Apple crumble', 'Custard'],
            spoken: 'Timers / Custard, 3 minutes 12 seconds left / Apple crumble / Open #',
        });
    });
});

describe('the open timer section', () => {
    const open = (timers: ActiveTimer[], undo: SectionViewInput['state']['undo'] = []) =>
        view(timers, { open: true, state: { timers, undo } });

    it('counts live timers in its heading', () => {
        expect(open([water, roast])).toMatchObject({ kind: 'open', heading: '2 timers' });
    });

    it('says "No timers" when only an Undo is left (R21)', () => {
        expect(open([], [water])).toMatchObject({ kind: 'open', heading: 'No timers' });
    });

    it('is nothing without a row', () => {
        expect(open([])).toEqual({ kind: 'none' });
    });
});
