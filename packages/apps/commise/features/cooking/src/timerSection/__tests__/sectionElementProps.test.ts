/**
 * What each part of the section is drawn with.
 *
 * Mutation lens: take the long name where the fit asked for the short one, drop "ago" or the other recipe from the lines,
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
    names: [['Garlic', 'Step 3']],
    recipe: 'Crumble',
    waiting: undefined,
    ago: '2 min ago',
    doneWord: 'done',
    action: ['Tap to silence', 'Silence'],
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
    it('names the timer with "done", and joins the other recipe and the action', () => {
        expect(doneBarTextOf(done, form)).toEqual({
            name: 'Garlic',
            nameRole: 'timerName',
            doneWord: 'done',
            lines: ['Crumble. Tap to silence'],
        });
    });

    it('puts the action on its own row, and takes its short form', () => {
        expect(doneBarTextOf(done, { ...form, action: 'ownRow' }).lines).toEqual(['Crumble', 'Tap to silence']);
        expect(doneBarTextOf(done, { ...form, action: 'short' }).lines).toEqual(['Crumble. Silence']);
    });

    it('says how long ago first for one ended timer, only when the fit keeps it', () => {
        const ended = { ...done, kind: 'done', action: ['Tap to open'] } as const;

        expect(doneBarTextOf(ended, { ...form, ago: true }).lines).toEqual(['2 min ago. Crumble. Tap to open']);
        expect(doneBarTextOf(ended, form).lines).toEqual(['Crumble. Tap to open']);
    });

    it('puts "done" before "ago" for several, and gives the count for names that do not fit', () => {
        const several = {
            ...done,
            kind: 'done',
            names: [['Garlic'], ['Rice']],
            recipe: undefined,
            waiting: '2 timers',
            action: ['Tap to open'],
        } as const;

        expect(doneBarTextOf(several, { ...form, ago: true })).toEqual({
            name: 'Garlic, Rice',
            nameRole: 'timerName',
            doneWord: undefined,
            lines: ['done. 2 min ago. Tap to open'],
        });
        expect(doneBarTextOf(several, { ...form, name: 'none' }).name).toBe('2 timers');
    });
});
