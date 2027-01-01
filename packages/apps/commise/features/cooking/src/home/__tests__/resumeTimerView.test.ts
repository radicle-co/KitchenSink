import { describe, expect, it } from 'vitest';

import { cookingMessages } from '../../messages.js';
import { homeResumeMessages } from '../messages.js';
import { resumeTimerViewOf } from '../resumeTimerView.js';
import type { HomeTimerLine } from '../homeTimerLine.js';

const copy = { home: homeResumeMessages.en, duration: cookingMessages.en.duration, locale: 'en' };
const left = (
    over: Partial<{ minutes: number; label: string | undefined; more: number }> = {},
): Exclude<HomeTimerLine, { form: 'done' }> => ({
    form: 'left',
    minutes: 43,
    fraction: 0.5,
    more: 0,
    label: 'Roast',
    ...over,
});

describe('resumeTimerViewOf (plan 0006-r2, D2)', () => {
    it('shows the time first and says that it is what is left', () => {
        expect(resumeTimerViewOf(left(), copy)).toEqual({
            time: '43 min',
            beside: { name: 'Roast', note: undefined },
            below: undefined,
            count: undefined,
            spoken: 'Roast, 43 minutes left',
            paused: false,
            fraction: 0.5,
            fill: 'progressFill',
        });
    });

    it.each([
        [59, '59 min', '59 minutes'],
        [60, '1 h 00', '1 hour'],
        [65, '1 h 05', '1 hour 5 minutes'],
        [1, '1 min', '1 minute'],
    ])('writes %i minutes as "%s"', (minutes, time, said) => {
        expect(resumeTimerViewOf(left({ minutes }), copy)).toMatchObject({ time, spoken: `Roast, ${said} left` });
    });

    it('says "left" in the place of a name, and counts every timer', () => {
        expect(resumeTimerViewOf(left({ label: undefined, more: 1 }), copy)).toMatchObject({
            beside: { name: 'left', note: undefined },
            count: '2 timers',
            spoken: 'Timer, 43 minutes left. 2 timers',
        });
    });

    const ROAST = { name: 'Roast', note: undefined };

    it.each([
        ['a named first timer of two', 'Roast', 1, undefined, ROAST],
        ['a named timer alone', 'Roast', 0, ROAST, undefined],
        ['two done timers without a name', undefined, 1, undefined, undefined],
    ])('places the words of %s (D222)', (_case, label, more, beside, below) => {
        expect(resumeTimerViewOf({ form: 'done', more, label }, copy)).toMatchObject({ beside, below });
    });

    it('puts a named paused timer of two under the time, with its note (D222)', () => {
        expect(resumeTimerViewOf({ ...left({ more: 1 }), form: 'paused' }, copy)).toMatchObject({
            beside: undefined,
            below: { name: 'Roast', note: 'paused' },
        });
    });

    it.each([
        ['Roast', 'Roast', 'Roast, paused, 43 minutes left'],
        [undefined, undefined, 'Timer, paused, 43 minutes left'],
    ])('marks a paused timer named %s', (label, name, spoken) => {
        const view = resumeTimerViewOf({ ...left({ label }), form: 'paused' }, copy);

        expect(view).toMatchObject({ beside: { name, note: 'paused' }, spoken, paused: true, fill: 'lineControl' });
    });

    it.each([
        ['Roast', 'Roast is done'],
        [undefined, 'Timer is done'],
    ])('reads done for a timer named %s, with a full amber line', (label, spoken) => {
        expect(resumeTimerViewOf({ form: 'done', more: 0, label }, copy)).toMatchObject({
            time: 'Done',
            beside: label === undefined ? undefined : { name: label, note: undefined },
            spoken,
            fraction: 1,
            fill: 'ringing',
        });
    });
});
