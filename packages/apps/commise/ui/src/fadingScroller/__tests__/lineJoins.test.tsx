/**
 * The web `FadingScroller`: which boxes make one line, where the edges stand, and when they are read again. The
 * scroller's box is 100 px over 300 px of content; each text states its rects as [top, bottom] in the content.
 */
import type { ReactNode } from 'react';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { stubBoundingRects } from '../../testing/boundingRects.js';
import { reportResize } from '../../testing/resizeObserver.js';
import { FadingScroller } from '../FadingScroller.js';
import { ScrollerArea } from '../ScrollerArea.js';

/** The other colour where a row needs two. */
const FIRST = 'paper';

let scrollTop = 0;
let rects: Record<string, readonly (readonly [number, number])[]> = {};
let areaBoxes: Partial<Record<string, readonly [number, number]>> = {};
let restoreRects: () => void;
const originals = {
    clientHeight: Object.getOwnPropertyDescriptor(Element.prototype, 'clientHeight'),
    scrollHeight: Object.getOwnPropertyDescriptor(Element.prototype, 'scrollHeight'),
    scrollTop: Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop'),
    rects: Object.getOwnPropertyDescriptor(Range.prototype, 'getClientRects'),
};

beforeEach(() => {
    scrollTop = 0;
    rects = {};
    areaBoxes = { paperRaised: [0, 300] };
    Object.defineProperty(Element.prototype, 'clientHeight', { configurable: true, get: () => 100 });
    Object.defineProperty(Element.prototype, 'scrollHeight', { configurable: true, get: () => 300 });
    Object.defineProperty(Element.prototype, 'scrollTop', { configurable: true, get: () => scrollTop });

    Range.prototype.getClientRects = function stubbed(this: Range) {
        const found = rects[this.startContainer.textContent ?? ''] ?? [];
        const list = found.map(([top, bottom]) => new DOMRect(0, top - scrollTop, 10, bottom - top));

        return Object.assign(list, { item: (index: number) => list[index] ?? null });
    };

    restoreRects = stubBoundingRects((element) => {
        const found = areaBoxes[element.getAttribute('data-ground') ?? ''];

        return found === undefined
            ? { width: 10, height: 20 }
            : { width: 10, top: found[0] - scrollTop, height: found[1] - found[0] };
    });
});

afterEach(() => {
    cleanup();
    restoreRects();
    vi.restoreAllMocks();

    if (originals.rects === undefined) {
        Reflect.deleteProperty(Range.prototype, 'getClientRects');
    } else {
        Object.defineProperty(Range.prototype, 'getClientRects', originals.rects);
    }

    for (const name of ['clientHeight', 'scrollHeight', 'scrollTop'] as const) {
        const original = originals[name];

        if (original !== undefined) {
            Object.defineProperty(Element.prototype, name, original);
        }
    }
});

const page = (children: ReactNode) => (
    <FadingScroller label="Step">
        <ScrollerArea ground="paperRaised">{children}</ScrollerArea>
    </FadingScroller>
);

const mount = (
    children: ReactNode = (
        <p>
            Simmer <span>5 min</span>
        </p>
    ),
) => render(page(children));

const scrollerOf = (container: HTMLElement): Element => {
    const found = container.firstElementChild?.firstElementChild;

    if (!found) {
        throw new Error('no scroller was rendered');
    }

    return found;
};

const scrollTo = (container: HTMLElement, top: number): void => {
    scrollTop = top;
    fireEvent.scroll(scrollerOf(container));
};

const layers = (container: HTMLElement, side: 'top' | 'bottom'): HTMLElement[] => [
    ...container.querySelectorAll<HTMLElement>(`[data-edge="${side}"], [data-edge="${side}"] > :last-child`),
];

const coverOf = (container: HTMLElement, side: 'top' | 'bottom'): string | undefined =>
    layers(container, side)[1]?.style.height;

describe('FadingScroller (web): the boxes of one line', () => {
    it('reads lines in their order on the page', () => {
        rects = {
            'Simmer ': [
                [90, 120],
                [0, 30],
            ],
        };
        const { container } = mount();

        scrollTo(container, 20);

        expect(coverOf(container, 'top')).toBe('10px');
    });

    it('keeps two boxes that share exactly half apart', () => {
        rects = {
            'Simmer ': [
                [80, 110],
                [95, 125],
            ],
        };

        expect(coverOf(mount().container, 'bottom')).toBe('5px');
    });

    it('joins a box inside a taller one to it', () => {
        rects = {
            'Simmer ': [
                [80, 110],
                [90, 150],
            ],
        };
        const { container } = mount();

        scrollTo(container, 96);

        expect(coverOf(container, 'top')).toBe('0px');
    });

    it('keeps the taller box’s bottom when a box inside it joins', () => {
        rects = {
            'Simmer ': [
                [90, 150],
                [95, 120],
            ],
        };
        const { container } = mount();

        scrollTo(container, 110);

        expect(coverOf(container, 'top')).toBe('0px');
    });

    it('gives the joined line the lower bottom, and measures the sizes as heights', () => {
        rects = { 'Simmer ': [[90, 110]], '5 min': [[92, 130]] };
        const { container } = mount();

        expect(coverOf(container, 'bottom')).toBe('10px');

        scrollTo(container, 102);
        expect(coverOf(container, 'top')).toBe('0px');

        scrollTo(container, 105);
        expect(coverOf(container, 'top')).toBe('0px');
    });

    it('lets the smaller height decide', () => {
        rects = { 'Simmer ': [[90, 130]], '5 min': [[115, 133]] };
        const { container } = mount();

        scrollTo(container, 10);

        expect(coverOf(container, 'bottom')).toBe('20px');
    });

    it('does not take a `display: contents` element for a block', () => {
        rects = { '12:00': [[60, 120]], Eggs: [[90, 125]] };
        const { container } = mount(
            <div>
                <div style={{ display: 'contents' }}>12:00</div>
                <div style={{ display: 'contents' }}>Eggs</div>
            </div>,
        );

        expect(coverOf(container, 'bottom')).toBe('0px');
    });

    it('takes a box of no height for no line', () => {
        rects = {
            'Simmer ': [
                [90, 110],
                [91, 91],
            ],
            '5 min': [[92, 130]],
        };
        const { container } = mount();

        scrollTo(container, 102);

        expect(coverOf(container, 'top')).toBe('0px');
    });
});

describe('FadingScroller (web): measuring', () => {
    it('measures a line in the content’s own places after a scroll', () => {
        rects = { 'Simmer ': [[90, 150]] };
        const { container } = mount();

        scrollTo(container, 110);
        act(() => {
            reportResize();
        });

        expect(coverOf(container, 'top')).toBe('0px');
    });

    it('covers by that place too, after a scroll', () => {
        rects = { 'Simmer ': [[90, 150]] };
        const { container } = mount();

        scrollTo(container, 130);
        act(() => {
            reportResize();
        });

        expect(coverOf(container, 'top')).toBe('20px');
    });

    it('measures an area in the content’s own places after a scroll', () => {
        areaBoxes = { [FIRST]: [0, 100], paperRaised: [150, 300] };
        const { container } = render(
            <FadingScroller label="Step">
                <ScrollerArea ground={FIRST}>One</ScrollerArea>
                <ScrollerArea ground="paperRaised">Two</ScrollerArea>
            </FadingScroller>,
        );

        scrollTo(container, 110);
        act(() => {
            reportResize();
        });

        expect(layers(container, 'top')).toEqual([]);
    });

    it('stops watching for changes when it goes', () => {
        const disconnect = vi.spyOn(MutationObserver.prototype, 'disconnect');
        const resize = vi.spyOn(ResizeObserver.prototype, 'disconnect');
        const { unmount } = mount();

        unmount();

        expect(disconnect).toHaveBeenCalled();
        expect(resize).toHaveBeenCalled();
    });
});

describe('FadingScroller (web): where the edges stand', () => {
    it('stands the bottom layer and its cover at the bottom, and the top ones at the top', () => {
        const { container } = mount();
        const [bottom, bottomCover] = layers(container, 'bottom');

        expect(bottom?.classList.contains('bottom-0')).toBe(true);
        expect(bottomCover?.className).toBe('absolute inset-x-0 bottom-0');

        scrollTo(container, 200);
        const [top, topCover] = layers(container, 'top');

        expect(top?.classList.contains('top-0')).toBe(true);
        expect(topCover?.className).toBe('absolute inset-x-0 top-0');
    });

    it('takes the colour of the top area once a scroll passes a line of it', () => {
        const { container } = mount();

        scrollTo(container, 40);

        expect(layers(container, 'top')[0]?.firstElementChild?.getAttribute('style')).toContain(
            'var(--color-paper-raised)',
        );
    });

    it('is a tab stop while it overflows, even with no area to colour an edge', () => {
        const { container } = render(<FadingScroller label="Step">Alone</FadingScroller>);

        expect(scrollerOf(container).getAttribute('tabindex')).toBe('0');
    });

    it('is no tab stop in the server’s markup', () => {
        expect(renderToString(page('Alone'))).not.toContain('tabindex');
    });
});
