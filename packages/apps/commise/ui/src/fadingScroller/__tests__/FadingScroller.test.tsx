/**
 * The web `FadingScroller`. jsdom lays nothing out, so a test states the scroller's box and the rects of each text
 * (`Range.getClientRects`, one rect per inline box), in content coordinates, and the box of each
 * area (`getBoundingClientRect`).
 */
import type { ReactNode } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FOCUS_RING_CLASS } from '../../focusRing/focusRingClass.js';
import { stubBoundingRects } from '../../testing/boundingRects.js';
import { reportResize, reportResizeOf, resizeObserver } from '../../testing/resizeObserver.js';
import { fadeLengthCss } from '../edges.js';
import { FadingScroller } from '../FadingScroller.js';
import { ScrollerArea } from '../ScrollerArea.js';
import { ScrollerControl } from '../ScrollerControl.js';

interface Box {
    viewport: number;
    content: number;
    scrollTop: number;
    /** Text → its inline boxes as [top, bottom] in the content. */
    rects: Record<string, readonly (readonly [number, number])[]>;
}

let box: Box;
let restoreRects: () => void;

/** The two areas: the first ends at 150 of the content. */
const AREA_BOXES: Readonly<Partial<Record<string, readonly [number, number]>>> = {
    readingGround: [0, 150],
    paperRaised: [150, 300],
};
let areaBoxes = AREA_BOXES;
let controlBox: readonly [number, number] = [0, 0];
const originals = {
    clientHeight: Object.getOwnPropertyDescriptor(Element.prototype, 'clientHeight'),
    scrollHeight: Object.getOwnPropertyDescriptor(Element.prototype, 'scrollHeight'),
    scrollTop: Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop'),
    rects: Object.getOwnPropertyDescriptor(Range.prototype, 'getClientRects'),
};

beforeEach(() => {
    areaBoxes = AREA_BOXES;
    box = { viewport: 100, content: 300, scrollTop: 0, rects: {} };
    Object.defineProperty(Element.prototype, 'clientHeight', { configurable: true, get: () => box.viewport });
    Object.defineProperty(Element.prototype, 'scrollHeight', { configurable: true, get: () => box.content });
    Object.defineProperty(Element.prototype, 'scrollTop', { configurable: true, get: () => box.scrollTop });

    Range.prototype.getClientRects = function rects(this: Range) {
        const found = box.rects[this.startContainer.textContent ?? ''] ?? [];
        const list = found.map(([top, bottom]) => new DOMRect(0, top - box.scrollTop, 10, bottom - top));

        return Object.assign(list, { item: (index: number) => list[index] ?? null });
    };

    restoreRects = stubBoundingRects((element) => {
        const found = element.hasAttribute('data-control')
            ? controlBox
            : areaBoxes[element.getAttribute('data-ground') ?? ''];

        if (found !== undefined) {
            return { width: 10, top: found[0] - box.scrollTop, height: found[1] - found[0] };
        }

        // Every other element has a box of its own; Tailwind's `sr-only` draws one of 1 px.
        return { width: 10, height: element.classList.contains('sr-only') ? 1 : 20 };
    });
});

afterEach(() => {
    cleanup();
    restoreRects();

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

function mount(onPress: () => void = () => undefined) {
    return render(
        <FadingScroller label="Step">
            <ScrollerArea ground="readingGround">
                <p>
                    Simmer <span>5 min</span>
                </p>
                <button type="button" onClick={onPress}>
                    Start
                </button>
            </ScrollerArea>
            <ScrollerArea ground="paperRaised">
                <p>Then drain</p>
            </ScrollerArea>
        </FadingScroller>,
    );
}

const scrollerOf = (container: HTMLElement): HTMLElement =>
    container.firstElementChild?.firstElementChild as HTMLElement;

const edgeOf = (container: HTMLElement, side: 'top' | 'bottom'): HTMLElement | null =>
    container.querySelector<HTMLElement>(`[data-edge="${side}"]`);

const groundOf = (container: HTMLElement, side: 'top' | 'bottom'): string =>
    edgeOf(container, side)?.querySelector<HTMLElement>(':scope > :first-child')?.style.backgroundImage ?? '';

const coverOf = (container: HTMLElement, side: 'top' | 'bottom'): string =>
    edgeOf(container, side)?.querySelector<HTMLElement>(':scope > :last-child')?.style.height ?? '';

const scrollTo = (container: HTMLElement, top: number): void => {
    box.scrollTop = top;
    fireEvent.scroll(scrollerOf(container));
};

describe('FadingScroller (web)', () => {
    it('has no fade and no tab stop while the content fits', () => {
        box.content = 100;
        const { container } = mount();

        expect(container.querySelector('[data-edge]')).toBeNull();
        expect(screen.queryByRole('region')).toBeNull();
        expect(scrollerOf(container).hasAttribute('tabindex')).toBe(false);
    });

    it('is a named tab stop only while it overflows', () => {
        mount();

        expect(screen.getByRole('region', { name: 'Step' }).getAttribute('tabindex')).toBe('0');
    });

    it('fades only the bottom at rest and only the top at the end', () => {
        const { container } = mount();

        expect(edgeOf(container, 'top')).toBeNull();
        expect(groundOf(container, 'bottom')).toBe('linear-gradient(to top, var(--color-reading-ground), transparent)');

        scrollTo(container, 200);
        expect(edgeOf(container, 'bottom')).toBeNull();
        expect(groundOf(container, 'top')).toBe('linear-gradient(to bottom, var(--color-paper-raised), transparent)');
    });

    it('takes each edge’s colour from the area under it, and follows a scroll', () => {
        const { container } = mount();

        scrollTo(container, 40);
        expect(groundOf(container, 'bottom')).toBe('linear-gradient(to top, var(--color-reading-ground), transparent)');

        scrollTo(container, 100);
        expect(groundOf(container, 'top')).toBe('linear-gradient(to bottom, var(--color-reading-ground), transparent)');
        expect(groundOf(container, 'bottom')).toBe('linear-gradient(to top, var(--color-paper-raised), transparent)');
    });

    it('lies over the content without taking its taps', () => {
        const press = vi.fn();
        const { container } = mount(press);

        // jsdom hit-tests nothing: the class is the fact, and the browser case is the consumer's Playwright.
        expect(edgeOf(container, 'bottom')?.classList.contains('pointer-events-none')).toBe(true);
        expect(edgeOf(container, 'bottom')?.getAttribute('aria-hidden')).toBe('true');
        fireEvent.click(screen.getByRole('button', { name: 'Start' }));
        expect(press).toHaveBeenCalledOnce();
    });

    it('covers a line that shows less than half, at each edge', () => {
        // At rest the second line shows 100 - 90 = 10 of its 30 px.
        box.rects = { 'Simmer ': [[90, 120]] };
        const { container } = mount();

        expect(coverOf(container, 'bottom')).toBe('10px');

        // Scrolled to 110 it shows 10 px at the top.
        scrollTo(container, 110);
        expect(coverOf(container, 'top')).toBe('10px');
    });

    it('starts the fade where the cover ends, so that no hard line shows', () => {
        box.rects = { 'Simmer ': [[90, 120]] };
        const { container } = mount();
        const fade = edgeOf(container, 'bottom')?.querySelector<HTMLElement>(':scope > :first-child');

        expect(fade?.style.bottom).toBe('10px');
    });

    it('fades over 12 px after a covered line, so the last whole line stays easy to read', () => {
        const { container } = mount();
        const fade = () => edgeOf(container, 'bottom')?.firstElementChild as HTMLElement | null | undefined;

        // jsdom lays nothing out: the variable the height reads is the length.
        expect(fade()?.classList.contains('h-[var(--fade)]')).toBe(true);
        expect(fade()?.style.getPropertyValue('--fade')).toBe(fadeLengthCss(0));

        box.rects = { 'Simmer ': [[90, 120]] };
        act(() => {
            reportResize();
        });

        expect(fade()?.style.getPropertyValue('--fade')).toBe(fadeLengthCss(10));
    });

    it('reads the two inline boxes of one line as one line', () => {
        // Alone the second box shows 6 of 24 px; with the first it is one line of 30 px that shows 16: shown.
        box.rects = { 'Simmer ': [[84, 108]], '5 min': [[90, 114]] };
        const { container } = mount();

        expect(coverOf(container, 'bottom')).toBe('0px');
    });

    it('keeps two lines that overlap by a few px apart', () => {
        // Glyph boxes are taller than a tight line: as one line (60..118) it would show 40 of 58 px and stay.
        box.rects = { 'Simmer ': [[60, 92]], '5 min': [[88, 118]] };
        const { container } = mount();

        expect(coverOf(container, 'bottom')).toBe('12px');
    });

    it('measures the lines again when the text size changes', () => {
        box.rects = { 'Simmer ': [[40, 70]] };
        const { container } = mount();

        expect(coverOf(container, 'bottom')).toBe('0px');

        box.rects = { 'Simmer ': [[90, 150]] };
        act(() => {
            reportResize();
        });

        expect(coverOf(container, 'bottom')).toBe('10px');
    });

    it('measures the lines in the content while it is scrolled', () => {
        box.rects = { 'Simmer ': [[90, 120]] };
        const { container } = mount();

        scrollTo(container, 110);
        act(() => {
            reportResize();
        });

        expect(coverOf(container, 'top')).toBe('10px');
    });

    it('measures again when a text changes and no size does', async () => {
        box.rects = { Simmer: [[40, 70]], Drain: [[90, 120]] };
        const view = (text: string) => (
            <FadingScroller label="Step">
                <ScrollerArea ground="readingGround">
                    <p>{text}</p>
                </ScrollerArea>
            </FadingScroller>
        );
        const { container, rerender } = render(view('Simmer'));

        rerender(view('Drain'));

        await waitFor(() => {
            expect(coverOf(container, 'bottom')).toBe('10px');
        });
    });

    it('paints an amber area, and fades over it in amber', async () => {
        areaBoxes = { ringing: [0, 300] };
        const { container } = render(
            <FadingScroller label="Timers">
                <ScrollerArea ground="ringing">
                    <p>Done</p>
                </ScrollerArea>
            </FadingScroller>,
        );

        expect(container.querySelector<HTMLElement>('[data-ground="ringing"]')?.style.backgroundColor).toBe(
            'var(--color-ringing)',
        );
        await waitFor(() => {
            expect(groundOf(container, 'bottom')).toContain('var(--color-ringing)');
        });
    });

    it('paints the ground of an area with the role', () => {
        const { container } = mount();

        expect(container.querySelector<HTMLElement>('[data-ground="readingGround"]')?.style.backgroundColor).toBe(
            'var(--color-reading-ground)',
        );
    });

    it('draws the ring for its own focus only, never for a control inside it', () => {
        const { container } = mount();

        // `offset` is `focus-visible:`, the element itself; a ring on the box would answer to the button too.
        const ring = container.firstElementChild?.lastElementChild as HTMLElement;

        // The ring is a layer of its own after the edges, shown by the scroller's own focus: an edge covers a ring
        // drawn on the scroller's box.
        expect(scrollerOf(container).classList.contains('peer')).toBe(true);
        expect(ring.className).toContain(FOCUS_RING_CLASS.peer);
        expect(ring.getAttribute('aria-hidden')).toBe('true');
        expect(container.firstElementChild?.className).not.toContain('ring');
    });

    it('draws no fade or cover at an edge inside a control, and counts none of its text as a line', () => {
        const mountControl = () =>
            render(
                <FadingScroller label="Step">
                    <ScrollerArea ground="readingGround">
                        <ScrollerControl>
                            <button type="button">Start</button>
                        </ScrollerControl>
                    </ScrollerArea>
                </FadingScroller>,
            );
        areaBoxes = { readingGround: [0, 300] };
        box.rects = { Start: [[90, 130]] };

        controlBox = [80, 120];
        const inside = mountControl();

        expect(edgeOf(inside.container, 'bottom')).toBeNull();
        cleanup();

        controlBox = [0, 50];
        const outside = mountControl();

        expect(coverOf(outside.container, 'bottom')).toBe('0px');
    });

    it('keeps a control the browser scrolls to clear of the fade', () => {
        const { container } = mount();

        // jsdom scrolls nothing: the padding's class and variable are the fact; the browser case is the consumer's.
        expect(scrollerOf(container).classList.contains('scroll-py-[var(--fade)]')).toBe(true);
        expect(scrollerOf(container).style.getPropertyValue('--fade')).toBe(fadeLengthCss(0));
    });

    it('is a region the snackbar makes room in, and keeps a control above the bar', () => {
        const { container } = mount();
        const scroller = scrollerOf(container);

        expect(scroller.hasAttribute('data-snackbar-region')).toBe(true);
        expect(scroller.classList.contains('scroll-pb-[max(var(--fade),var(--snackbar-block,0px))]')).toBe(true);
    });

    it('takes the new colour when an area changes its ground', async () => {
        const view = (ground: 'readingGround' | 'paperRaised') => (
            <FadingScroller label="Step">
                <ScrollerArea ground={ground}>
                    <p>Simmer</p>
                </ScrollerArea>
            </FadingScroller>
        );
        // One area, at the same box in either colour: only the ground changes.
        areaBoxes = { readingGround: [0, 300], paperRaised: [0, 300] };
        const { container, rerender } = render(view('readingGround'));

        rerender(view('paperRaised'));

        await waitFor(() => {
            expect(groundOf(container, 'bottom')).toContain('--color-paper-raised');
        });
    });

    const inOneArea = (content: ReactNode) => (
        <FadingScroller label="Step">
            <ScrollerArea ground="readingGround">{content}</ScrollerArea>
        </FadingScroller>
    );

    it('measures again when a tick changes only classes', async () => {
        box.rects = { Flour: [[40, 70]] };
        const { container, rerender } = render(inOneArea(<p className="open">Flour</p>));

        box.rects = { Flour: [[90, 120]] };
        rerender(inOneArea(<p className="done">Flour</p>));

        await waitFor(() => {
            expect(coverOf(container, 'bottom')).toBe('10px');
        });
    });

    it('measures again when only a style changes', async () => {
        box.rects = { Flour: [[40, 70]] };
        const { container, rerender } = render(inOneArea(<p style={{ marginTop: 0 }}>Flour</p>));

        box.rects = { Flour: [[90, 120]] };
        rerender(inOneArea(<p style={{ marginTop: 50 }}>Flour</p>));

        await waitFor(() => {
            expect(coverOf(container, 'bottom')).toBe('10px');
        });
    });

    it('measures again when an element is added', async () => {
        box.rects = { Flour: [[90, 120]] };
        const { container, rerender } = render(inOneArea(null));

        expect(coverOf(container, 'bottom')).toBe('0px');

        rerender(inOneArea(<p>Flour</p>));

        await waitFor(() => {
            expect(coverOf(container, 'bottom')).toBe('10px');
        });
    });

    it.each([
        ['the scroller’s', (container: HTMLElement) => scrollerOf(container)],
        ['the content’s', (container: HTMLElement) => scrollerOf(container).firstElementChild as Element],
    ])('measures again when %s size changes', (_name, target) => {
        box.rects = { 'Simmer ': [[40, 70]] };
        const { container } = mount();

        box.rects = { 'Simmer ': [[90, 120]] };
        act(() => {
            reportResizeOf([target(container)]);
        });

        expect(coverOf(container, 'bottom')).toBe('10px');
    });

    it('stops watching when it goes', () => {
        const { container, unmount } = mount();
        const scroller = scrollerOf(container);
        const content = scroller.firstElementChild as Element;
        const removed = vi.spyOn(scroller, 'removeEventListener');

        unmount();

        expect([resizeObserver.observed.has(scroller), resizeObserver.observed.has(content)]).toEqual([false, false]);
        expect(removed).toHaveBeenCalledWith('scroll', expect.any(Function));
    });

    it('positions the scroller, so that text for screen readers scrolls with it', () => {
        const { container } = mount();

        expect(scrollerOf(container).classList.contains('relative')).toBe(true);
    });

    it('does not count text for screen readers only as a line', () => {
        box.rects = { Done: [[90, 120]] };
        const { container } = render(inOneArea(<span className="sr-only">Done</span>));

        expect(coverOf(container, 'bottom')).toBe('0px');
    });

    it('keeps the boxes of two blocks beside each other apart', () => {
        // As one line (84..114) they would show 16 of 30 and stay. Apart, the second shows 10 of 24 and is covered,
        // and then the first shows only 6 of 24 above the cover.
        box.rects = { '12:00': [[84, 108]], Eggs: [[90, 114]] };
        const { container } = render(
            inOneArea(
                <div>
                    <div>12:00</div>
                    <div>Eggs</div>
                </div>,
            ),
        );

        expect(coverOf(container, 'bottom')).toBe('16px');
    });

    it('ends a joined line at the lower of its two bottoms', () => {
        // One line 80..130 shows 20 of 50. Ended at 101 it would show 20 of 21 and stay.
        box.rects = { 'Simmer ': [[80, 130]], '5 min': [[85, 101]] };
        const { container } = mount();

        expect(coverOf(container, 'bottom')).toBe('20px');
    });

    it('starts the top fade where the top cover ends', () => {
        box.rects = { 'Simmer ': [[90, 120]] };
        const { container } = mount();

        scrollTo(container, 110);

        expect(edgeOf(container, 'top')?.querySelector<HTMLElement>(':scope > :first-child')?.style.top).toBe('10px');
    });
});

describe('FadingScroller (web): the content box', () => {
    it('is a column of at least the frame, and only the calm ground grows into its rest', () => {
        const { container } = render(
            <FadingScroller label="Recipe">
                <ScrollerArea ground="readingGround">one</ScrollerArea>
                <ScrollerArea ground="paperCalm">two</ScrollerArea>
            </FadingScroller>,
        );
        const [first, calm] = [...container.querySelectorAll('[data-ground]')];

        expect(calm.parentElement?.className).toBe('flex min-h-full flex-col');
        expect(calm.className).toBe('grow');
        expect(first.getAttribute('class')).toBeNull();
    });
});
