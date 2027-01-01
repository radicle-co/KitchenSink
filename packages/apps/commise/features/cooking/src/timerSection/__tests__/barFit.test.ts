import { labelWidth } from '@commise/ui/label-fit';
import { gapFor } from '@commise/ui/gap';
import { describe, expect, it } from 'vitest';

import { barFit as fit, type BarSpace } from '../barFit.js';
import type { SectionBar } from '../sectionView.js';

const counting = (overrides: Partial<Extract<SectionBar, { kind: 'counting' }>> = {}): SectionBar => ({
    kind: 'counting',
    time: '3:12',
    name: ['Water', 'Step\u00a03'],
    fraction: 0.5,
    pausedWord: undefined,
    count: { n: 2, words: '2 timers' },
    spoken: '',
    ...overrides,
});

type Waiting = Extract<SectionBar, { kind: 'done' | 'ringing' }>;

/** A done or ringing bar with its lines as the English section view draws them. */
const waiting = (kind: 'done' | 'ringing', { recipe, ...overrides }: Partial<Waiting> & { recipe?: string } = {}) => {
    const action = kind === 'done' ? 'Tap to open' : 'Tap to silence';
    const lead = overrides.waiting === undefined ? recipe : 'done';
    const ago = overrides.waiting === undefined ? ['2 min ago', recipe] : ['done', '2 min ago'];
    const join = (...parts: readonly (string | undefined)[]) => parts.filter((part) => part !== undefined).join('. ');

    return {
        kind,
        name: ['Roast', 'Step\u00a02'],
        doneWord: 'done',
        action,
        lines: {
            plain: { before: lead, inline: join(lead, action) },
            withAgo: { before: join(...ago), inline: join(...ago, action) },
        },
        shortLine: kind === 'done' ? undefined : join(lead, 'Silence'),
        count: undefined,
        waiting: undefined,
        spoken: '',
        ...overrides,
    } satisfies SectionBar;
};

/** A bar on a 390 px phone page unless a case says otherwise. */
const barFit = (bar: SectionBar, space: Omit<BarSpace, 'pageWidth'> & { pageWidth?: number }) =>
    fit(bar, { pageWidth: 390, ...space });

const LONG = 'Caramelised onions for the topping';

describe('barFit, the running bar (R15, spec 8)', () => {
    it('shows everything on one line on a phone', () => {
        expect(barFit(counting(), { width: 358, scale: 1 })).toMatchObject({ count: 'words', name: 'inline' });
    });

    it('turns the count into the clock before it moves the name', () => {
        expect(barFit(counting(), { width: 200, scale: 1 })).toMatchObject({ count: 'clock', name: 'inline' });
    });

    it('gives a long name its own line at normal text', () => {
        expect(barFit(counting({ name: ['Roast the chicken', 'Step\u00a02'] }), { width: 220, scale: 1 }).name).toBe(
            'ownRow',
        );
    });

    it('takes the name out of the bar at large text', () => {
        expect(barFit(counting({ name: ['Roast the chicken', 'Step\u00a02'] }), { width: 288, scale: 2 }).name).toBe(
            'none',
        );
    });

    it('never gives a name a row too narrow for it, at any width', () => {
        for (let width = 120; width <= 640; width += 1) {
            const { name } = barFit(counting({ name: [LONG, 'Step\u00a03'] }), { width, scale: 1 });

            if (name === 'inline' || name === 'ownRow') {
                expect(labelWidth(LONG, 'manropeSemibold', 18)).toBeLessThanOrEqual(width);
            }
        }
    });

    it('says "Step 3" for a name that fits no line at 247 (667x375 sideways)', () => {
        expect(barFit(counting({ name: [LONG, 'Step\u00a03'] }), { width: 247, scale: 1 }).name).toBe('short');
    });
});

describe('barFit, the done and ringing bar (spec 7, R50)', () => {
    it('drops "2 min ago" first at 320x568 and 200% and keeps "Tap to open"', () => {
        expect(barFit(waiting('done'), { width: 288, scale: 2 })).toMatchObject({
            ago: false,
            action: 'inline',
            name: 'inline',
        });
    });

    it('keeps "2 min ago" on a phone at normal text', () => {
        expect(barFit(waiting('done'), { width: 358, scale: 1 }).ago).toBe(true);
    });

    it.each([
        [358, 'inline'],
        [150, 'short'],
        [100, 'ownRow'],
    ] as const)('at width %i the action of a ringing bar is %s', (width, action) => {
        expect(barFit(waiting('ringing'), { width, scale: 1 }).action).toBe(action);
    });

    it('keeps the name of one timer, or "Step 2", whatever the width (spec 7)', () => {
        const long = waiting('done', { name: [LONG, 'Step\u00a02'] });

        expect(barFit(long, { width: 288, scale: 1 }).name).toBe('short');
        expect(barFit(waiting('done', { name: [LONG] }), { width: 288, scale: 1 }).name).toBe('inline');
    });

    it('gives up two names that do not fit, for the count', () => {
        const two = waiting('ringing', {
            name: ['Roast the chicken, Caramelised onions'],
            waiting: '2 timers',
            count: { n: 2, words: '2 timers' },
        });

        expect(barFit(two, { width: 288, scale: 1 })).toMatchObject({ name: 'none', count: 'none' });
    });
});

// The widths below are added from the font's widths and the sizes of spec 4 and 8, so each case stands on a boundary.
const figure = (text: string, scale = 1) => labelWidth(text, 'manropeSemibold', 28 * scale);
const small = (text: string, size = 16) => labelWidth(text, 'interSemibold', size);
const nameAt = (text: string, size = 18) => labelWidth(text, 'manropeSemibold', size);
const gap = gapFor('between', 36);
const countWords = small('2 timers', 14);
const countClock = 14 + 8 + small('2', 14);
const HAIR = 0.01;

describe('barFit on the boundary of each form, counting', () => {
    const time = figure('3:12');
    const line = time + gap + nameAt('Water') + gap;

    it.each([
        [line + countWords, { count: 'words', name: 'inline' }],
        [line + countWords - HAIR, { count: 'clock', name: 'inline' }],
        [line + countClock, { count: 'clock', name: 'inline' }],
        [line + countClock - HAIR, { count: 'words', name: 'ownRow' }],
        [time + gap + countWords, { count: 'words', name: 'ownRow' }],
        [time + gap + countWords - HAIR, { count: 'clock', name: 'ownRow' }],
        [time + gap + countClock - HAIR, { count: 'none', name: 'ownRow' }],
    ])('at %f px', (width, form) => {
        expect(barFit(counting(), { width, scale: 1 })).toMatchObject(form);
    });

    it('counts the word "paused" beside the time', () => {
        const paused = counting({ pausedWord: 'paused' });
        const whole = line + gap + small('paused') + countWords;

        expect(barFit(paused, { width: whole, scale: 1 })).toMatchObject({ count: 'words', name: 'inline' });
        expect(barFit(paused, { width: whole - HAIR, scale: 1 })).toMatchObject({ count: 'clock' });
    });

    it('keeps one timer beside its time while it fits', () => {
        const one = counting({ count: undefined });
        const whole = time + gap + nameAt('Water');

        expect(barFit(one, { width: whole, scale: 1 })).toMatchObject({ count: 'none', name: 'inline' });
        expect(barFit(one, { width: whole - HAIR, scale: 1 })).toMatchObject({ count: 'none', name: 'ownRow' });
    });

    it('puts "Step 3" beside the time, with the clock, when it fits there', () => {
        const long = counting({ name: [LONG, 'Step\u00a03'] });
        const step = time + gap + nameAt('Step\u00a03');

        expect(barFit(long, { width: step + gap + countClock, scale: 1 })).toMatchObject({
            count: 'clock',
            name: 'short',
        });
        expect(barFit(long, { width: step, scale: 1 })).toMatchObject({ count: 'none', name: 'short' });
        expect(barFit(long, { width: step - HAIR, scale: 1 })).toMatchObject({ name: 'none' });
    });

    it.each([
        [1.4, 'ownRow'],
        [1.5, 'none'],
        [3, 'none'],
    ])('at scale %s a name that does not fit beside is %s', (scale, name) => {
        const roast = counting({ name: ['Roast the chicken', 'Step\u00a02'] });
        // Room for the name on a row of its own, not beside the time.
        const width = nameAt('Roast the chicken', 18 * scale) + 4;

        expect(barFit(roast, { width, scale }).name).toBe(name);
    });
});

describe('barFit on the boundary of each form, done and ringing', () => {
    const done = () => gap / 2 + small('done');
    // 48 px of bell and 12 px of gap stand beside the name and the action.
    const bar = (room: number) => ({ width: room + 60, scale: 1 });

    // The page is 32 px wider than the bar, so these two stand on either side of 240 px at scale 1.
    it.each([
        [240, 'body'],
        [241, 'timerFigure'],
    ] as const)('on a page of %i px sets a done name as %s (the narrow page ends at 240)', (pageWidth, nameRole) => {
        const done = waiting('done', { name: ['Roast the big chicken', 'Step\u00a02'] });

        expect(barFit(done, { width: pageWidth - 32, scale: 1, pageWidth }).nameRole).toBe(nameRole);
    });

    it('takes "Step 2" for a name that is a hair too wide', () => {
        const room = nameAt('Caramelised onions', 28) + done();
        const long = waiting('done', { name: ['Caramelised onions', 'Step\u00a02'] });

        expect(barFit(long, bar(room)).name).toBe('inline');
        expect(barFit(long, bar(room - HAIR)).name).toBe('short');
    });

    it('steps the count of a done bar down from words to the clock to nothing', () => {
        const two = waiting('done', { count: { n: 2, words: '2 timers' } });
        const name = nameAt('Roast', 28) + done() + gap;

        expect(barFit(two, bar(name + countWords)).count).toBe('words');
        expect(barFit(two, bar(name + countWords - HAIR)).count).toBe('clock');
        expect(barFit(two, bar(name + countClock - HAIR)).count).toBe('none');
    });

    it('holds "2 min ago" and the action on a line only while both fit', () => {
        const open = small('Tap to open');
        const both = small('2 min ago. Tap to open');

        expect(barFit(waiting('done'), bar(both))).toMatchObject({ ago: true, action: 'inline' });
        expect(barFit(waiting('done'), bar(both - HAIR))).toMatchObject({ ago: false, action: 'inline' });
        expect(barFit(waiting('done'), bar(open))).toMatchObject({ action: 'inline' });
        expect(barFit(waiting('done'), bar(open - HAIR))).toMatchObject({ action: 'ownRow' });
    });

    it('shortens the action of a ringing bar, then gives it a row, and never says "ago"', () => {
        const ringing = waiting('ringing');

        expect(barFit(ringing, bar(small('Tap to silence')))).toMatchObject({ action: 'inline', ago: false });
        expect(barFit(ringing, bar(small('Silence') + HAIR)).action).toBe('short');
        expect(barFit(ringing, bar(small('Silence') - HAIR)).action).toBe('ownRow');
    });

    it('says "done." before the action for two timers', () => {
        const two = waiting('ringing', { name: ['Roast, Water'], waiting: '2 timers' });

        expect(barFit(two, bar(small('done. Tap to silence'))).action).toBe('inline');
        expect(barFit(two, bar(small('done. Tap to silence') - HAIR)).action).toBe('short');
    });
});

describe('barFit, the page decides the size of the name (spec 7)', () => {
    it.each([
        [844, 2, 'timerFigure'],
        [456, 2, 'body'],
        [480, 2, 'body'],
        [481, 2, 'timerFigure'],
    ] as const)('on a page of %i px at scale %s a done name is set as %s', (pageWidth, scale, nameRole) => {
        expect(barFit(waiting('done'), { width: 424, scale, pageWidth }).nameRole).toBe(nameRole);
    });

    it('sets a running name as timerName, and as body on the narrow page', () => {
        expect(barFit(counting(), { width: 358, scale: 1 }).nameRole).toBe('timerName');
        expect(barFit(counting(), { width: 208, scale: 1, pageWidth: 240 }).nameRole).toBe('body');
    });
});

describe('barFit with a timer of another recipe (R32, AE19)', () => {
    const name = ['Custard, Apple crumble', 'Custard'] as const;
    const custard = counting({ name });

    it("takes the timer's own name when the recipe does not fit beside it", () => {
        const whole = figure('3:12') + gap + nameAt(name[0]) + gap + countClock;

        expect(barFit(custard, { width: whole, scale: 1 }).name).toBe('inline');
        expect(barFit(custard, { width: whole - HAIR, scale: 1 })).toMatchObject({ name: 'ownRow' });
        expect(barFit(custard, { width: nameAt(name[0]) - HAIR, scale: 1 }).name).toBe('short');
    });

    it('measures the recipe with the action and drops the time first', () => {
        const done = waiting('done', { name: ['Custard'], recipe: 'Apple crumble' });
        const room = (text: string) => ({ width: small(text) + 60, scale: 1 });

        expect(barFit(done, room('2 min ago. Apple crumble. Tap to open')).ago).toBe(true);
        expect(barFit(done, room('Apple crumble. Tap to open'))).toMatchObject({ ago: false, action: 'inline' });
        expect(barFit(done, room('Tap to open'))).toMatchObject({ action: 'ownRow' });
    });

    it('says "Silence" before the action takes its own line', () => {
        const ringing = waiting('ringing', { name: ['Custard'], recipe: 'Apple crumble' });
        const room = (text: string) => ({ width: small(text) + 60 + HAIR, scale: 1 });

        expect(barFit(ringing, room('Apple crumble. Silence')).action).toBe('short');
        expect(barFit(ringing, room('Silence')).action).toBe('ownRow');
    });
});

describe('barFit measures the line as it is drawn', () => {
    it('takes the width of the line, not of its parts', () => {
        const inline = 'Tap to open, written much wider than its parts';
        const drawn = waiting('done', {
            lines: { plain: { before: undefined, inline }, withAgo: { before: 'x', inline } },
        });
        const room = (text: string) => ({ width: small(text) + 60, scale: 1 });

        expect(barFit(drawn, room(inline))).toMatchObject({ action: 'inline', ago: true });
        expect(barFit(drawn, room(drawn.action))).toMatchObject({ action: 'ownRow', ago: false });
    });
});

describe('barFit, the edges of the running bar', () => {
    it('gives a name as wide as the bar its own line', () => {
        expect(barFit(counting(), { width: nameAt('Water'), scale: 1 }).name).toBe('ownRow');
    });

    it('drops a long name that has no short form', () => {
        expect(barFit(counting({ name: [LONG] }), { width: 200, scale: 1 }).name).toBe('none');
    });

    it('grows the gap with the text', () => {
        const one = counting({ count: undefined });
        const whole = figure('3:12', 1.4) + gapFor('between', 36 * 1.4) + nameAt('Water', 18 * 1.4);

        expect(barFit(one, { width: whole, scale: 1.4 }).name).toBe('inline');
        expect(barFit(one, { width: whole - HAIR, scale: 1.4 }).name).not.toBe('inline');
    });

    it('grows the clock of the count with the text', () => {
        const edge = figure('3:12', 1.5) + gapFor('between', 36 * 1.5) + 14 * 1.5 + 8 + small('2', 14 * 1.5);

        expect(barFit(counting(), { width: edge, scale: 1.5 })).toMatchObject({ count: 'clock', name: 'none' });
        expect(barFit(counting(), { width: edge - HAIR, scale: 1.5 }).count).toBe('none');
    });
});

describe('barFit, the edges of the done and ringing bar', () => {
    it('fits the count beside the short name', () => {
        const long = waiting('done', { name: [LONG, 'Step\u00a02'], count: { n: 2, words: '2 timers' } });
        const room = nameAt('Step\u00a02', 28) + gap / 2 + small('done') + gap + countWords;

        expect(barFit(long, { width: room + 60 + HAIR, scale: 1 })).toMatchObject({ name: 'short', count: 'words' });
    });

    it('gives the action its own row when there is no short line', () => {
        const ringing = waiting('ringing', { shortLine: undefined });

        expect(barFit(ringing, { width: 100, scale: 1 })).toMatchObject({ action: 'ownRow', ago: false });
    });
});
