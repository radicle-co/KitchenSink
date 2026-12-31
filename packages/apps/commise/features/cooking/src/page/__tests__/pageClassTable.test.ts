/**
 * The web classes, read as a browser reads them: for each window, the media conditions that hold and the value that wins.
 * The numbers are typed from the pictures and designer2's tables, never read from the module.
 *
 * Mutation lens: change a pad, a pull, a breakpoint or the dock's direction in a web class, and its window fails.
 */
import { describe, expect, it } from 'vitest';

import { pageClass, PAGE_CLASS } from '../pageLayout.js';

interface Window {
    readonly width: number;
    readonly height: number;
    readonly scale: number;
}

const px = (value: string, { width, scale }: Window): number => {
    const call = /^(calc|max|min)\((.*)\)$/.exec(value);

    if (call !== null) {
        const parts = (call[2] ?? '').split(',').map((part) => sum(part, { width, scale, height: 0 }));

        return call[1] === 'min' ? Math.min(...parts) : Math.max(...parts);
    }

    return sum(value, { width, scale, height: 0 });
};

/** `a+b-c` of px, rem and % of the width. */
const sum = (expression: string, { width, scale }: Window): number =>
    [...expression.matchAll(/([+-]?)([\d.]+)(px|rem|%)?/g)].reduce((total, [, sign, amount, unit]) => {
        const size = unit === '%' ? (Number(amount) * width) / 100 : Number(amount) * (unit === 'rem' ? 16 * scale : 1);

        return total + (sign === '-' ? -size : size);
    }, 0);

const holds = (query: string, window: Window): boolean =>
    query.split('_and_').every((part) => {
        const [, bound, side, amount] = /\((min|max)-(width|height):([\d.]+(?:px|rem))\)/.exec(part) ?? [];
        const limit = px(amount ?? '', window);
        const size = side === 'width' ? window.width : window.height;

        return bound === 'min' ? size >= limit : size <= limit;
    });

/** The value a utility has in this window: an important class wins, then a class with a condition. */
const winnerOf = (classes: string, utility: string, window: Window) => {
    let best: { rank: number; value: string } | undefined;

    for (const name of classes.split(' ')) {
        const conditions = [...name.matchAll(/\[@media([^\]]+)\]:|min-\[([\d.]+(?:px|rem))\]:/g)];
        const rest = name.replace(/\[@media[^\]]+\]:|min-\[[\d.]+(?:px|rem)\]:/g, '');
        const match = new RegExp(`^(-?)${utility}(?:-(?:\\[(.+)\\]|(0)))?(!?)$`).exec(rest);

        const applies = conditions.every(([, query, from]) =>
            query === undefined ? window.width >= px(from ?? '', window) : holds(query, window),
        );

        if (match !== null && applies) {
            const [, minus, amount, zero, important] = match;
            const rank = (important === '!' ? 2 : 0) + (conditions.length > 0 ? 1 : 0);

            if (best === undefined || rank >= best.rank) {
                best = { rank, value: `${minus ?? ''}${amount ?? zero ?? ''}` };
            }
        }
    }

    return best;
};

const valueOf = (classes: string, utility: string, window: Window): string | undefined =>
    winnerOf(classes, utility, window)?.value;

const numberOf = (classes: string, utility: string, window: Window): number => {
    const value = valueOf(classes, utility, window) ?? '0';

    return value.startsWith('-') && value.length > 1 ? -px(value.slice(1), window) : px(value, window);
};

/** The side class a browser takes: a conditional one first, then the longest name, `ps` over `px` over `p`. */
const pad = (classes: string, side: 's' | 'e' | 't' | 'b', window: Window): number => {
    const names = [`p${side}`, side === 's' || side === 'e' ? 'px' : 'py', 'p'];
    const rankOf = (utility: string): number => winnerOf(classes, utility, window)?.rank ?? -1;
    const [first = 'p'] = [...names].sort((a, b) => rankOf(b) - rankOf(a));

    return rankOf(first) < 0 ? 0 : numberOf(classes, first, window);
};

const has = (classes: string, utility: string, window: Window): boolean =>
    valueOf(classes, utility, window) !== undefined;

/** Window, then: step start and end, tick row's start, number's place, the dock in one row. */
const STEP = [
    ['a phone', 390, 844, 1, 48, 16, -32, 16, false],
    ['the smallest phone at 200%', 320, 568, 2, 16, 16, 0, undefined, false],
    ['a small phone sideways', 667, 375, 1, 56, 24, -32, 24, true],
    ['a small phone sideways at 150%', 667, 375, 1.5, 16, 16, 0, undefined, true],
    ['a phone sideways at 200%', 844, 390, 2, 16, 16, 0, undefined, true],
    ['a tablet upright', 820, 1180, 1, 40, 0, -40, 0, false],
    ['the narrowest desktop', 1024, 768, 1, 80, 32, -48, 32, true],
    ['a desktop', 1280, 800, 1, 80, 32, -48, 32, true],
    ['a desktop at 200%', 1280, 800, 2, 40, 0, -40, 0, false],
] as const;

describe('the web classes of the step', () => {
    it.each(STEP)('place %s', (_name, width, height, scale, start, end, tick, number, oneRow) => {
        const window = { width, height, scale };

        expect([pad(PAGE_CLASS.now, 's', window), pad(PAGE_CLASS.now, 'e', window)]).toEqual([start, end]);
        // The coming steps stand under the step, except beside it on a small phone sideways.
        expect([pad(PAGE_CLASS.coming, 's', window), pad(PAGE_CLASS.coming, 'e', window)]).toEqual(
            width === 667 && scale === 1 ? [24, 24] : [start, end],
        );
        expect(numberOf(PAGE_CLASS.tickRow, 'ms', window)).toBe(tick);
        expect(has(PAGE_CLASS.noNumber, 'hidden', window)).toBe(number === undefined);
        expect(number === undefined ? undefined : numberOf(PAGE_CLASS.number, 'start', window)).toBe(number);
        expect(has(PAGE_CLASS.dock, 'flex-row', window) || has(PAGE_CLASS.dock, 'grid', window)).toBe(oneRow);
    });

    it.each([
        ['a phone', 390, 844, 1, 60, -44],
        ['a tablet upright', 820, 1180, 1, 44, -44],
        ['a phone sideways', 844, 390, 1, 68, -44],
        ['a desktop', 1280, 800, 1, 80, -48],
        ['a phone at 150%, without the number', 390, 844, 1.5, 16, 0],
        ['the smallest phone, without the number', 320, 568, 1, 16, 0],
    ] as const)('widen the margin of twelve steps on %s', (_name, width, height, scale, start, tick) => {
        const window = { width, height, scale };

        expect(pad(pageClass(12).now, 's', window)).toBe(start);
        expect(numberOf(pageClass(12).tickRow, 'ms', window)).toBe(tick);
    });
});

/** Window, then the header's top and sides, and the dock's top, sides and bottom. */
const FRAME = [
    ['a phone', 390, 844, 1, 16, 16, 16, 16, 16],
    ['a tablet upright', 820, 1180, 1, 24, 90, 16, 90, 16],
    ['a narrow tablet', 660, 900, 1, 24, 24, 16, 24, 16],
    ['a phone sideways', 844, 390, 1, 12, 24, 24, 24, 12],
    ['a desktop', 1280, 800, 1, 24, 32, 24, 32, 24],
] as const;

describe('the web classes of the frame', () => {
    it.each(FRAME)('pad %s', (_name, width, height, scale, top, side, dockTop, dockSide, dockBottom) => {
        const window = { width, height, scale };
        const { header, dock, end } = PAGE_CLASS;

        expect([pad(header, 't', window), pad(header, 's', window)]).toEqual([top, side]);
        expect([pad(dock, 't', window), pad(dock, 's', window), pad(dock, 'b', window)]).toEqual([
            dockTop,
            dockSide,
            dockBottom,
        ]);
        expect(pad(end, 's', window)).toBe(side);
    });
});

/** Window, then: the body's direction and the step column's width. */
const BODY = [
    ['a phone', 390, 844, 1, false, undefined],
    ['a tablet upright', 820, 1180, 1, false, undefined],
    ['a small phone sideways', 667, 375, 1, true, '62%'],
    ['a small phone sideways at 150%', 667, 375, 1.5, false, undefined],
    ['a phone sideways at 200%', 844, 390, 2, false, undefined],
    ['a desktop', 1280, 800, 1, true, '704px'],
    ['a desktop at 200%', 1280, 800, 2, false, undefined],
] as const;

describe('the web classes of the body', () => {
    it.each(BODY)('lays out %s', (_name, width, height, scale, row, column) => {
        const window = { width, height, scale };

        expect(has(PAGE_CLASS.body, 'flex-row', window)).toBe(row);
        expect(valueOf(PAGE_CLASS.body, '\\[&>:first-child\\]:w', window)).toBe(column);
    });

    it('leaves the space above the step that grows with the text, and grows a calm ground to the dock', () => {
        expect(PAGE_CLASS.body).toContain('pt-[max(16px,round(up,1.125rem,4px))]');
        expect(PAGE_CLASS.body).toContain('[&_[data-ground=paperCalm]:last-child]:grow');
    });
});
