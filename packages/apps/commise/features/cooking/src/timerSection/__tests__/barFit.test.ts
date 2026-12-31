import { labelWidth } from '@commise/ui/label-fit';
import { describe, expect, it } from 'vitest';

import { barFit } from '../barFit.js';
import type { SectionBar } from '../sectionView.js';

const counting = (overrides: Partial<Extract<SectionBar, { kind: 'counting' }>> = {}): SectionBar => ({
    kind: 'counting',
    time: '3:12',
    name: ['Water', 'Step\u00a03'],
    fraction: 0.5,
    pausedWord: undefined,
    count: { n: 2, words: '2 timers' },
    recipe: undefined,
    spoken: '',
    ...overrides,
});

const waiting = (kind: 'done' | 'ringing', overrides: Partial<Extract<SectionBar, { names: unknown }>> = {}) =>
    ({
        kind,
        names: [['Roast', 'Step\u00a02']],
        ago: '2 min ago',
        doneWord: 'done',
        action: kind === 'done' ? ['Tap to open'] : ['Tap to silence', 'Silence'],
        count: undefined,
        recipe: undefined,
        spoken: '',
        ...overrides,
    }) satisfies SectionBar;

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
        expect(barFit(counting({ name: [LONG, 'Step\u00a03'] }), { width: 247, scale: 1 }).name).toBe('step');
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
        const long = waiting('done', { names: [[LONG, 'Step\u00a02']] });

        expect(barFit(long, { width: 288, scale: 1 }).name).toBe('step');
        expect(barFit(waiting('done', { names: [[LONG]] }), { width: 288, scale: 1 }).name).toBe('inline');
    });

    it('gives up two names that do not fit, for the count', () => {
        const two = waiting('ringing', {
            names: [['Roast the chicken'], ['Caramelised onions']],
            count: { n: 2, words: '2 timers' },
        });

        expect(barFit(two, { width: 288, scale: 1 })).toMatchObject({ name: 'none', count: 'words' });
    });
});
