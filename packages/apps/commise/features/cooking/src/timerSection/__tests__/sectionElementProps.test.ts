/**
 * What each part of the section is drawn with.
 *
 * Mutation lens: take the long name where the fit asked for the short one, take the line without "ago" where the fit kept it,
 * join a line the fit put on its own row, or lose the count's form, and a row fails.
 */
import { describe, expect, it } from 'vitest';

import { countingPropsOf, doneBarTextOf } from '../sectionElementProps.js';
import type { SectionBar } from '../sectionView.js';

const count = { n: 2, words: '2 timers' };

const counting: Extract<SectionBar, { kind: 'counting' }> = {
    kind: 'counting',
    time: '3:12',
    name: ['Water', 'Step 1'],
    fraction: 0.5,
    pausedWord: undefined,
    count,
    spoken: 's',
};

const done: Extract<SectionBar, { kind: 'done' | 'ringing' }> = {
    kind: 'ringing',
    name: ['Garlic', 'Step 3'],
    waiting: undefined,
    doneWord: 'done',
    action: 'Tap to silence',
    lines: {
        plain: { before: 'Crumble', inline: 'Crumble. Tap to silence' },
        withAgo: { before: '2 min ago. Crumble', inline: '2 min ago. Crumble. Tap to silence' },
    },
    shortLine: 'Crumble. Silence',
    count,
    spoken: 's',
};

const form = { count: 'words', name: 'inline', nameRole: 'timerName', action: 'inline', ago: false } as const;

describe('countingPropsOf', () => {
    it.each([
        ['inline', 'Water'],
        ['ownRow', 'Water'],
        ['short', 'Step 1'],
        ['none', undefined],
    ] as const)('takes the name as the fit says: %s', (name, text) => {
        expect(countingPropsOf(counting, { ...form, name })).toMatchObject({ name: text });
    });

    it.each([
        [undefined, 'ink', 'progressFill'],
        ['paused', 'inkSoft', 'lineControl'],
    ] as const)('draws the time and the line of a timer that is %s', (pausedWord, timeInk, fill) => {
        expect(countingPropsOf({ ...counting, pausedWord }, form)).toMatchObject({ pausedWord, timeInk, fill });
    });
});

describe('doneBarTextOf', () => {
    it('names the timer with "done", and draws the joined line', () => {
        expect(doneBarTextOf(done, form)).toEqual({
            name: 'Garlic',
            nameRole: 'timerName',
            doneWord: 'done',
            lines: ['Crumble. Tap to silence'],
        });
    });

    it('takes the short name, and the first where there is no short one', () => {
        expect(doneBarTextOf(done, { ...form, name: 'short' }).name).toBe('Step 3');
        expect(doneBarTextOf({ ...done, name: ['Garlic'] }, { ...form, name: 'short' }).name).toBe('Garlic');
    });

    it('puts the action on its own row, and takes the short line', () => {
        expect(doneBarTextOf(done, { ...form, action: 'ownRow' }).lines).toEqual(['Crumble', 'Tap to silence']);
        expect(doneBarTextOf(done, { ...form, action: 'short' }).lines).toEqual(['Crumble. Silence']);
    });

    it('says how long ago only when the fit keeps it', () => {
        expect(doneBarTextOf(done, { ...form, ago: true }).lines).toEqual(['2 min ago. Crumble. Tap to silence']);
    });

    it('leaves the row before the action out when nothing stands there', () => {
        const bare = { ...done, lines: { ...done.lines, plain: { before: undefined, inline: 'Tap to silence' } } };

        expect(doneBarTextOf(bare, { ...form, action: 'ownRow' }).lines).toEqual(['Tap to silence']);
    });

    it('drops "done" for several, and gives the count for names that do not fit', () => {
        const several = { ...done, name: ['Garlic, Rice'] as const, waiting: '2 timers' };

        expect(doneBarTextOf(several, form)).toMatchObject({ name: 'Garlic, Rice', doneWord: undefined });
        expect(doneBarTextOf(several, { ...form, name: 'none' }).name).toBe('2 timers');
    });
});
