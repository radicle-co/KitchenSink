/**
 * The web classes, read as a browser reads them: for each window, the media conditions that hold and the value that wins.
 * The numbers are typed from the pictures and designer2's tables, never read from the module.
 *
 * Mutation lens: change a pad, a pull, a breakpoint or the dock's direction in a web class, and its window fails.
 */
import { describe, expect, it } from 'vitest';

import { gapCss } from '@commise/ui/gap';

import { pageClass, PAGE_CLASS } from '../pageLayout.js';

interface Window {
    readonly width: number;
    readonly height: number;
    readonly scale: number;
}

const px = (value: string, { width, scale }: Window): number => {
    const call = /^(calc|max|min)\((.*)\)$/.exec(value);

    if (call !== null) {
        const parts = call[2].split(',').map((part) => sum(part, { width, scale, height: 0 }));

        return call[1] === 'min' ? Math.min(...parts) : Math.max(...parts);
    }

    return sum(value, { width, scale, height: 0 });
};

/** `a+b-c` of px, rem and % of the width. */
const sum = (expression: string, { width, scale }: Window): number =>
    [...expression.matchAll(/([+-]?)([\d.]+)(px|rem|%)?/g)].reduce((total, [, sign, amount, unit]) => {
        const scaled = Number(amount) * (unit === 'rem' ? 16 * scale : 1);
        const size = unit === '%' ? (Number(amount) * width) / 100 : scaled;

        return total + (sign === '-' ? -size : size);
    }, 0);

const holds = (query: string, window: Window): boolean =>
    query.split('_and_').every((part) => {
        const [, bound, side, amount] = /\((min|max)-(width|height):([\d.]+(?:px|rem))\)/.exec(part) ?? [];
        const limit = px(amount, window);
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
            !query ? window.width >= px(from, window) : holds(query, window),
        );

        if (match !== null && applies) {
            const [, minus, amount, zero, important] = match;
            const rank = (important === '!' ? 2 : 0) + (conditions.length > 0 ? 1 : 0);

            if (best === undefined || rank >= best.rank) {
                best = { rank, value: `${minus}${[amount, zero].find(Boolean) ?? ''}` };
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

/** `hidden`, `flex` or `block`, as the winning class says. */
const displayOf = (classes: string, window: Window): string => {
    let best: { rank: number; name: string } = { rank: -1, name: 'block' };

    for (const name of ['hidden', 'flex', 'block']) {
        const winner = winnerOf(classes, name, window);

        if (winner !== undefined && winner.rank >= best.rank) {
            best = { rank: winner.rank, name };
        }
    }

    return best.name;
};

const has = (classes: string, utility: string, window: Window): boolean =>
    valueOf(classes, utility, window) !== undefined;

/** Window, then: step start and end, tick row's start, number's place, the dock in one row. */
const STEP = [
    ['a phone', 390, 844, 1, 48, 16, -32, 16, false],
    ['the smallest phone at 200%', 320, 568, 2, 16, 16, 0, undefined, false],
    ['a small phone sideways', 667, 375, 1, 56, 24, -32, 24, true],
    ['a small phone sideways at 150%', 667, 375, 1.5, 24, 24, 0, undefined, true],
    ['a phone sideways at 200%', 844, 390, 2, 24, 24, 0, undefined, true],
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
        expect(has(PAGE_CLASS.dockBody, 'flex-row', window) || has(PAGE_CLASS.dockBody, 'grid', window)).toBe(oneRow);
    });

    it.each([
        ['a phone', 390, 844, 1, 60, -44],
        ['a tablet upright', 820, 1180, 1, 44, -44],
        ['a phone sideways', 844, 390, 1, 68, -44],
        ['a desktop', 1280, 800, 1, 80, -48],
        ['a phone at 150%, without the number', 390, 844, 1.5, 16, 0],
        ['the smallest phone, without the number', 320, 568, 1, 16, 0],
        ['a small window sideways at 200%, without the number', 640, 360, 2, 24, 0],
    ] as const)('widen the margin of twelve steps on %s', (_name, width, height, scale, start, tick) => {
        const window = { width, height, scale };

        expect(pad(pageClass(12).now, 's', window)).toBe(start);
        expect(numberOf(pageClass(12).tickRow, 'ms', window)).toBe(tick);
    });
});

/** Window, steps, then the gap after a tick box: the margin less the box's column, at least 8. */
const TICK_GAP = [
    ['a phone', 390, 844, 1, 6, 8],
    ['a narrow tablet at 125%', 640, 900, 1.25, 6, 10],
    ['a narrow tablet at 150%, twelve steps', 640, 900, 1.5, 12, 26],
    ['a tablet at 200%', 820, 1180, 2, 6, 8],
    ['a desktop', 1280, 800, 1, 6, 24],
    ['a desktop, twelve steps', 1280, 800, 1, 12, 24],
    ['a small phone sideways at 150%, twelve steps and no margin', 667, 375, 1.5, 12, 8],
    ['a phone sideways at 200%, twelve steps and no margin', 844, 390, 2, 12, 8],
] as const;

describe('the web classes of a tick row and the step before', () => {
    it.each(TICK_GAP)('give %s its gap', (_name, width, height, scale, steps, gap) => {
        expect(numberOf(pageClass(steps).tickRow, 'gap', { width, height, scale })).toBe(gap);
    });

    it('start the step before where the step’s words start on a desktop', () => {
        const window = { width: 1280, height: 800, scale: 1 };

        for (const steps of [6, 12]) {
            const { previous, now } = pageClass(steps);

            expect([pad(previous, 's', window), pad(previous, 'e', window)]).toEqual([
                pad(now, 's', window),
                pad(now, 'e', window),
            ]);
        }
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
        const { header, dockBody, dockFoot, end } = PAGE_CLASS;
        // One row, the body has the pads; else the foot around the buttons has them.
        const dock = has(dockBody, 'flex-row', window) || has(dockBody, 'grid', window) ? dockBody : dockFoot;

        expect([pad(header, 't', window), pad(header, 's', window)]).toEqual([top, side]);
        expect([pad(dock, 't', window), pad(dock, 's', window), pad(dock, 'b', window)]).toEqual([
            dockTop,
            dockSide,
            dockBottom,
        ]);
        expect(pad(end, 's', window)).toBe(side);
    });
});

/** Window, then: the body's direction, the step column's width, and whether the coming steps stand beside. */
const BODY = [
    ['a phone', 390, 844, 1, false, undefined, false],
    ['a tablet upright', 820, 1180, 1, false, undefined, false],
    ['a small phone sideways', 667, 375, 1, true, '62%', true],
    ['a small phone sideways at 150%', 667, 375, 1.5, false, undefined, false],
    ['a phone sideways at 200%', 844, 390, 2, false, undefined, false],
    ['a short desktop window', 1280, 400, 1, true, '704px', false],
    ['a desktop', 1280, 800, 1, true, '704px', false],
    ['a desktop at 200%', 1280, 800, 2, false, undefined, false],
] as const;

describe('the web classes of the body', () => {
    it.each(BODY)('lays out %s', (_name, width, height, scale, row, column, beside) => {
        const window = { width, height, scale };
        const shown = (classes: string) => displayOf(classes, window) !== 'hidden';

        expect(has(PAGE_CLASS.body, 'flex-row', window)).toBe(row);
        expect(valueOf(PAGE_CLASS.reading, 'w', window)).toBe(column);
        // Exactly one of the two places draws the coming steps.
        expect([shown(PAGE_CLASS.beside), shown(PAGE_CLASS.below)]).toEqual([beside, !beside]);
        // A column that keeps its width, and a block under the step that lets a calm ground reach the dock.
        expect(has(PAGE_CLASS.reading, 'flex-none', window)).toBe(column !== undefined);
        expect([displayOf(PAGE_CLASS.below, window), has(PAGE_CLASS.below, 'grow', window)]).toEqual([
            beside ? 'hidden' : 'flex',
            true,
        ]);
    });

    it('leaves the space above the step that grows with the text', () => {
        expect(PAGE_CLASS.aboveStep).toContain(`pt-[${gapCss('between', 'stepText').replace(/ /g, '')}]`);
    });
});

describe('the web classes of a short desktop window', () => {
    it('keep the desktop’s column gap, and let the pair shrink into its column', () => {
        const window = { width: 1280, height: 400, scale: 1 };
        const rankOf = (utility: string) => winnerOf(PAGE_CLASS.dockBody, utility, window)?.rank ?? -1;

        expect(numberOf(PAGE_CLASS.dockBody, 'gap-x', window)).toBe(64);
        expect(rankOf('gap-x')).toBeGreaterThan(rankOf('gap'));
        expect(valueOf(PAGE_CLASS.pair, 'min-w', window)).toBe('0');
    });
});

describe('the parts one band alone shows', () => {
    const shown = (classes: string, window: Window): boolean => {
        const holding = classes.split(' ').filter((name) =>
            name
                .split(':')
                .slice(0, -1)
                .every((from) => window.width >= px(from.replace(/^min-\[|\]$/g, ''), window)),
        );

        return holding.at(-1)?.split(':').at(-1) !== 'hidden';
    };

    it.each([
        { width: 390, height: 844, scale: 1, desktop: false },
        { width: 1023, height: 768, scale: 1, desktop: false },
        { width: 1024, height: 768, scale: 1, desktop: true },
        { width: 1280, height: 800, scale: 2, desktop: false },
        { width: 1984, height: 900, scale: 2, desktop: true },
    ])('never shows or hides both at $width and $scale times the text', ({ desktop, ...window }) => {
        expect(shown(PAGE_CLASS.desktopOnly, window)).toBe(desktop);
        expect(shown(PAGE_CLASS.phoneOnlyAside, window)).toBe(!desktop);
    });
});

describe('the closed timer bar', () => {
    it.each([
        ['a phone upright', 390, 844, '8px', '12px', undefined],
        ['a phone sideways', 844, 390, '0', '0', '-16px'],
        ['a desktop', 1280, 800, '0', '0', '-16px'],
    ] as const)('stands as the dock of %s draws it', (_name, width, height, above, under, gripTop) => {
        const window = { width, height, scale: 1 };

        expect(valueOf(PAGE_CLASS.barAbove, 'pt', window)).toBe(above);
        expect(valueOf(PAGE_CLASS.barUnder, 'pb', window)).toBe(under);
        expect(valueOf(PAGE_CLASS.grip, 'top', window)).toBe(gripTop);
    });
});

describe('the side pads of the timer section', () => {
    it.each([
        ['a phone upright', 390, 844, 16],
        ['a tablet upright', 820, 1180, 90],
        ['a phone sideways', 844, 390, 0],
        ['a desktop', 1280, 800, 0],
    ] as const)('are those of %s', (_name, width, height, side) => {
        const window = { width, height, scale: 1 };

        expect([pad(PAGE_CLASS.section, 's', window), pad(PAGE_CLASS.section, 'e', window)]).toEqual([side, side]);
    });
});

describe('the open timer section', () => {
    it.each([
        ['a phone upright', 390, 844, [16, 16], '12px', '8px'],
        ['a tablet upright', 820, 1180, [90, 90], '12px', '8px'],
        ['a phone sideways', 844, 390, [24, 0], '8px', '8px'],
        ['a narrow phone sideways', 667, 375, [24, 24], '16px', '6px'],
        ['a desktop', 1280, 800, [32, 0], '12px', '8px'],
        ['a short desktop window', 1280, 400, [32, 0], '12px', '8px'],
    ] as const)('stands as %s draws it', (_name, width, height, sides, strip, bar) => {
        const window = { width, height, scale: 1 };

        expect([pad(PAGE_CLASS.openSection, 's', window), pad(PAGE_CLASS.openSection, 'e', window)]).toEqual(sides);
        expect(valueOf(PAGE_CLASS.openStrip, 'h', window)).toBe(strip);
        expect(valueOf(PAGE_CLASS.openStrip, 'pt', window)).toBe(bar);
    });
});
