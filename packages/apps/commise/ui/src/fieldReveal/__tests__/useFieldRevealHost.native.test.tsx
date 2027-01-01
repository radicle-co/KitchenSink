/**
 * The scroller host's side of the field reveal (`docs/design/rowEditorOpenDecisions.md` E1): it checks the fit when a
 * request arrives and on each change of the visible area while armed, lays out the space that gives a scroll room, and
 * scrolls once per opening. The Adapter (`measureField.native.ts`) is the seam: react-native-web has no native layout,
 * so the field's measured place is scripted here, and the scroll is recorded.
 */
import { act, renderHook } from '@testing-library/react';
import type { LayoutChangeEvent } from 'react-native';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { keyboardListeners } from '../../testing/keyboardListeners.native.js';
import { withPlatformOs } from '../../testing/platformOs.native.js';
import type { RevealRequest, RevealTarget } from '../fieldRevealContext.js';
import type { FieldMeasure, RevealScroller } from '../measureField.native.js';

const seam = vi.hoisted(() => ({
    measures: [] as (FieldMeasure | null)[],
    measured: 0,
    order: [] as string[],
    scrolls: [] as { readonly y: number; readonly animated: boolean }[],
    reduceMotion: false as boolean | undefined,
    /** While set, every measurement answers only after this promise settles (a measurement still in flight). */
    gate: null as Promise<void> | null,
    /** When set, a measurement waits here until the test answers it. */
    held: null as ((measure: FieldMeasure | null) => void)[] | null,
}));

vi.mock('../measureField.native.js', () => ({
    measureField: (): Promise<FieldMeasure | null> => {
        seam.measured += 1;

        if (seam.held !== null) {
            const held = seam.held;

            return new Promise<FieldMeasure | null>((resolve) => {
                held.push(resolve);
            });
        }

        const answer = seam.measures.shift() ?? null;

        return seam.gate === null ? Promise.resolve(answer) : seam.gate.then(() => answer);
    },
    scrollContentTo: (_scroller: RevealScroller, y: number, animated: boolean): void => {
        seam.scrolls.push({ y, animated });
        seam.order.push('scroll');
    },
}));
vi.mock('../../motion/useReduceMotion.native.js', () => ({ useReduceMotion: () => seam.reduceMotion }));

import { useFieldRevealHost } from '../useFieldRevealHost.native.js';

/** Three option rows and the list's margin and padding: the Combobox leaf's budget. */
const BELOW = 152;
/** E1's observed editor: about 295 dp of scroller between the header and the pinned bar, keyboard up. */
const VIEWPORT = 295;

const layout = (y: number, height: number): LayoutChangeEvent =>
    ({ nativeEvent: { layout: { x: 0, y, width: 360, height } } }) as LayoutChangeEvent;

const field: RevealTarget = { measureLayout: () => undefined };
const scroller: RevealScroller = { getNativeScrollRef: () => null, scrollTo: () => undefined };

/** The host, with its visible area laid out at `viewport`. */
function host(viewport = VIEWPORT) {
    const rendered = renderHook(() => useFieldRevealHost({ current: scroller }));

    act(() => {
        rendered.result.current.onViewportLayout(layout(0, viewport));
    });

    return rendered;
}

/** Send a request and let its measurement answer. */
async function request(rendered: ReturnType<typeof host>): Promise<() => void> {
    let release: () => void = () => undefined;
    const ask: RevealRequest = { field, below: BELOW, kind: 'list' };

    await act(async () => {
        release = rendered.result.current.revealer(ask);
        await Promise.resolve();
    });

    return release;
}

/** Send a focus request and let its measurement answer. */
async function focusOn(rendered: ReturnType<typeof host>): Promise<() => void> {
    let release: () => void = () => undefined;

    await act(async () => {
        release = rendered.result.current.revealer({ kind: 'focus', field });
        await Promise.resolve();
    });

    return release;
}

/** Resize the visible area and let the re-check answer. */
async function resize(rendered: ReturnType<typeof host>, height: number): Promise<void> {
    await act(async () => {
        rendered.result.current.onViewportLayout(layout(0, height));
        await Promise.resolve();
    });
}

/** Report the space's layout to the host. */
function layOutSpace(rendered: ReturnType<typeof host>, y: number): void {
    act(() => {
        rendered.result.current.spacer?.onLayout(layout(y, rendered.result.current.spacer.height));
    });
}

beforeEach(() => {
    seam.measures = [];
    seam.measured = 0;
    seam.scrolls = [];
    seam.order = [];
    seam.reduceMotion = false;
    seam.gate = null;
    seam.held = null;
});

afterEach(() => {
    vi.clearAllMocks();
});

describe('useFieldRevealHost', () => {
    it('leaves a field that fits where it is: no space, no scroll', async () => {
        const rendered = host(600);
        seam.measures = [{ top: 20, height: 48, offset: 0 }];

        await request(rendered);

        expect(seam.measured).toBe(1);
        expect(rendered.result.current.spacer).toBeNull();
        expect(seam.scrolls).toEqual([]);
    });

    it('makes room with the space, then scrolls ONCE to put the field at the top, 8 dp under it', async () => {
        const rendered = host();
        // The field near the end of the content: its top 240 dp down the visible area, 500 dp scrolled.
        seam.measures = [{ top: 240, height: 48, offset: 500 }];

        await request(rendered);
        // First frame: the space is laid out with nothing in it, so the host learns where it starts.
        expect(rendered.result.current.spacer?.height).toBe(0);
        layOutSpace(rendered, 900);
        expect(seam.scrolls).toEqual([]);

        // Then it is as tall as the scroll needs: the target, 732, plus the visible area, less where it starts.
        expect(rendered.result.current.spacer?.height).toBe(732 + VIEWPORT - 900);
        layOutSpace(rendered, 900);
        layOutSpace(rendered, 900);

        expect(seam.scrolls).toEqual([{ y: 732, animated: true }]);
    });

    it('shrinks the space by what the rows add above it, so the content end and the scroll stay put', async () => {
        const rendered = host();
        seam.measures = [{ top: 240, height: 48, offset: 500 }];
        await request(rendered);
        layOutSpace(rendered, 900);
        layOutSpace(rendered, 900);

        // A list frame adds 50 dp of rows above the space.
        layOutSpace(rendered, 950);

        expect(rendered.result.current.spacer?.height).toBe(732 + VIEWPORT - 950);
        expect(seam.scrolls).toHaveLength(1);
    });

    it('scrolls at once when the content below the field is already long enough', async () => {
        const rendered = host();
        seam.measures = [{ top: 240, height: 48, offset: 500 }];
        await request(rendered);

        layOutSpace(rendered, 2000);

        expect(rendered.result.current.spacer?.height).toBe(0);
        expect(seam.scrolls).toEqual([{ y: 732, animated: true }]);
    });

    it('on R7’s path, checks again when the keyboard shrinks the visible area, and scrolls once', async () => {
        const rendered = host(600);
        seam.measures = [{ top: 240, height: 48, offset: 500 }];
        await request(rendered);
        expect(rendered.result.current.spacer).toBeNull();

        // The keyboard rises after the request; the avoider shrinks the scroller.
        seam.measures = [{ top: 240, height: 48, offset: 500 }];
        await act(async () => {
            rendered.result.current.onViewportLayout(layout(0, VIEWPORT));
            await Promise.resolve();
        });
        layOutSpace(rendered, 900);
        layOutSpace(rendered, 900);

        expect(seam.measured).toBe(2);
        expect(seam.scrolls).toEqual([{ y: 732, animated: true }]);
    });

    it('never checks again once revealed, whatever the visible area does (P2)', async () => {
        const rendered = host();
        seam.measures = [{ top: 240, height: 48, offset: 500 }];
        await request(rendered);
        layOutSpace(rendered, 900);
        layOutSpace(rendered, 900);

        await act(async () => {
            rendered.result.current.onViewportLayout(layout(0, 400));
            await Promise.resolve();
        });

        expect(seam.measured).toBe(1);
        expect(seam.scrolls).toHaveLength(1);
    });

    it('does not check before the visible area is laid out', async () => {
        const rendered = renderHook(() => useFieldRevealHost({ current: scroller }));

        await act(async () => {
            rendered.result.current.revealer({ field, below: BELOW, kind: 'list' });
            await Promise.resolve();
        });

        expect(seam.measured).toBe(0);
    });

    it('removes the space when the list closes', async () => {
        const rendered = host();
        seam.measures = [{ top: 240, height: 48, offset: 500 }];
        const release = await request(rendered);
        expect(rendered.result.current.spacer).not.toBeNull();

        act(() => {
            release();
        });

        expect(rendered.result.current.spacer).toBeNull();
    });

    it('leaves an open list’s reveal as it is when the cook types', async () => {
        const rendered = host();
        seam.measures = [{ top: 240, height: 48, offset: 500 }];
        await request(rendered);

        act(() => {
            rendered.result.current.revealer({ kind: 'typed', field });
        });

        expect(rendered.result.current.spacer).not.toBeNull();
    });

    it.each([
        [true, false],
        [undefined, false],
    ] as const)('scrolls without animation while reduce motion is %s', async (reduceMotion, animated) => {
        seam.reduceMotion = reduceMotion;
        const rendered = host();
        seam.measures = [{ top: 240, height: 48, offset: 500 }];
        await request(rendered);

        layOutSpace(rendered, 2000);

        expect(seam.scrolls).toEqual([{ y: 732, animated }]);
    });

    it('hands every request the same revealer, so a field’s effect does not re-run on a host render', () => {
        const rendered = host();
        const first = rendered.result.current.revealer;

        rendered.rerender();

        expect(rendered.result.current.revealer).toBe(first);
    });
});

describe('useFieldRevealHost — an arrival (docs/design/uiOverhaul/ingredientArrival.md)', () => {
    /** The new row's top is this far over the field's top: a 60 dp row and a 28 dp label. */
    const ARRIVAL_ABOVE = 88;

    /** Send an arrival request and let its measurement answer. */
    async function arrive(rendered: ReturnType<typeof host>): Promise<() => void> {
        let release: () => void = () => undefined;

        await act(async () => {
            release = rendered.result.current.revealer({ field, kind: 'arrival', above: ARRIVAL_ABOVE });
            await Promise.resolve();
        });

        return release;
    }

    it('scrolls ONCE so the row and the field show together, and never lays out the blank space', async () => {
        const rendered = host();
        // The field's top is 250 dp down the visible area: the row's top is at 162 and the field's bottom at 298.
        seam.measures = [{ top: 250, height: 48, offset: 500 }];

        await arrive(rendered);

        // 298 dp and its 8 dp gap end 11 dp past the 295 dp bottom edge.
        expect(seam.scrolls).toEqual([{ y: 511, animated: true }]);
        expect(rendered.result.current.spacer).toBeNull();
    });

    it('scrolls nothing when the row and the field already show', async () => {
        const rendered = host(600);
        seam.measures = [{ top: 250, height: 48, offset: 500 }];

        await arrive(rendered);

        expect(seam.measured).toBe(1);
        expect(seam.scrolls).toEqual([]);
        expect(rendered.result.current.spacer).toBeNull();
    });

    it('a host render with a new scroller wrapper checks nothing: the cook scrolling away is not dragged back', async () => {
        const rendered = host(600);
        seam.measures = [{ top: 250, height: 48, offset: 500 }];
        await arrive(rendered);

        // The cook scrolls on, so the row and the field no longer show; scrolling re-renders the host's owner, which
        // hands it a fresh `{ current }` object each time.
        seam.measures = [{ top: 900, height: 48, offset: 1150 }];
        await act(async () => {
            rendered.rerender();
            await Promise.resolve();
        });

        expect(seam.measured).toBe(1);
        expect(seam.scrolls).toEqual([]);
    });

    it('checks again when the keyboard shrinks the visible area, and scrolls once', async () => {
        const rendered = host(600);
        seam.measures = [{ top: 250, height: 48, offset: 500 }];
        await arrive(rendered);
        expect(seam.scrolls).toEqual([]);

        seam.measures = [{ top: 250, height: 48, offset: 500 }];
        await act(async () => {
            rendered.result.current.onViewportLayout(layout(0, VIEWPORT));
            await Promise.resolve();
        });

        expect(seam.measured).toBe(2);
        expect(seam.scrolls).toEqual([{ y: 511, animated: true }]);
    });

    it('never checks again once it has scrolled, whatever the visible area does', async () => {
        const rendered = host();
        seam.measures = [{ top: 250, height: 48, offset: 500 }];
        await arrive(rendered);

        await act(async () => {
            rendered.result.current.onViewportLayout(layout(0, 200));
            await Promise.resolve();
        });

        expect(seam.measured).toBe(1);
        expect(seam.scrolls).toHaveLength(1);
    });

    it('does not check before the visible area is laid out', async () => {
        const rendered = renderHook(() => useFieldRevealHost({ current: scroller }));

        await act(async () => {
            rendered.result.current.revealer({ field, kind: 'arrival', above: ARRIVAL_ABOVE });
            await Promise.resolve();
        });

        expect(seam.measured).toBe(0);
    });

    it('scrolls nothing for an arrival released before its measurement answers', async () => {
        const rendered = host();
        seam.measures = [{ top: 250, height: 48, offset: 500 }];

        await act(async () => {
            const release = rendered.result.current.revealer({
                field,
                kind: 'arrival',
                above: ARRIVAL_ABOVE,
            });

            release();
            await Promise.resolve();
        });

        expect(seam.scrolls).toEqual([]);
    });

    it.each([
        [false, true],
        [true, false],
        [undefined, false],
    ] as const)('with reduce motion %s, animates: %s', async (reduceMotion, animated) => {
        seam.reduceMotion = reduceMotion;
        const rendered = host();
        seam.measures = [{ top: 250, height: 48, offset: 500 }];

        await arrive(rendered);

        expect(seam.scrolls).toEqual([{ y: 511, animated }]);
    });

    it('does not disturb a list opening on the same host', async () => {
        const rendered = host();
        seam.measures = [{ top: 250, height: 48, offset: 500 }];
        await arrive(rendered);
        seam.measures = [{ top: 240, height: 48, offset: 511 }];

        await request(rendered);

        expect(rendered.result.current.spacer).not.toBeNull();
    });
});

describe('useFieldRevealHost — a focus (specSharedSystem.md §16.3)', () => {
    it('a field that does not fit takes the smallest scroll that shows it, and lays out no space', async () => {
        const rendered = host();
        seam.measures = [{ top: 250, height: 48, offset: 500 }];

        await focusOn(rendered);

        // 298 dp and the 8 dp gap end 11 dp past the 295 dp bottom edge.
        expect(seam.scrolls).toEqual([{ y: 511, animated: true }]);
        expect(rendered.result.current.spacer).toBeNull();
    });

    it('a field that fits scrolls nothing', async () => {
        const rendered = host(600);
        seam.measures = [{ top: 250, height: 48, offset: 500 }];

        await focusOn(rendered);

        expect(seam.measured).toBe(1);
        expect(seam.scrolls).toEqual([]);
    });

    it('stays armed: each shorter visible area (the keyboard, then the pinned footer) is checked, and the field ends inside the last', async () => {
        const rendered = host(600);
        seam.measures = [{ top: 300, height: 48, offset: 100 }];
        await focusOn(rendered);

        // The keyboard rises: 356 dp still fits in 400.
        seam.measures = [{ top: 300, height: 48, offset: 100 }];
        await resize(rendered, 400);
        expect(seam.scrolls).toEqual([]);

        // The footer pins: 356 dp does not fit in 324, so it scrolls the 32 dp it needs.
        seam.measures = [{ top: 300, height: 48, offset: 100 }];
        await resize(rendered, 324);

        expect(seam.measured).toBe(3);
        expect(seam.scrolls).toEqual([{ y: 132, animated: true }]);
    });

    it('scrolls again on a later shorter visible area, not just once', async () => {
        const rendered = host(350);
        seam.measures = [{ top: 300, height: 48, offset: 100 }];
        await focusOn(rendered);
        seam.measures = [{ top: 280, height: 48, offset: 106 }];

        await resize(rendered, 324);

        expect(seam.scrolls).toEqual([
            { y: 106, animated: true },
            { y: 118, animated: true },
        ]);
    });

    it('does not check when the visible area gets taller', async () => {
        const rendered = host(324);
        seam.measures = [{ top: 100, height: 48, offset: 0 }];
        await focusOn(rendered);

        await resize(rendered, 600);

        expect(seam.measured).toBe(1);
    });

    it('does not check on a re-render, which is all a change of the content leaves the host', async () => {
        const rendered = host(324);
        seam.measures = [{ top: 100, height: 48, offset: 0 }];
        await focusOn(rendered);

        await act(async () => {
            rendered.rerender();
            await Promise.resolve();
        });

        expect(seam.measured).toBe(1);
    });

    /** A focus that also names the open row's end (its Done and Cancel); the host measures the field, then the end. */
    async function focusWithEnd(rendered: ReturnType<typeof host>): Promise<void> {
        await act(async () => {
            rendered.result.current.revealer({ kind: 'focus', field, end: { measureLayout: () => undefined } });
            await Promise.resolve();
        });
    }

    it('with an end, a keyboard that shrinks the area scrolls the field AND the end into view when both fit (Done and Cancel land one gap above the keyboard)', async () => {
        const rendered = host(600);
        // Field 200 to 240, the end's bottom at 400: all inside 600, so nothing moves yet.
        seam.measures = [
            { top: 200, height: 40, offset: 0 },
            { top: 360, height: 40, offset: 0 },
        ];
        await focusWithEnd(rendered);
        expect(seam.scrolls).toEqual([]);

        // The keyboard rises: 300 dp. The span 192 to 408 (216 dp) fits, so the end's bottom goes to 300 - 8.
        seam.measures = [
            { top: 200, height: 40, offset: 0 },
            { top: 360, height: 40, offset: 0 },
        ];
        await resize(rendered, 300);

        expect(seam.scrolls).toEqual([{ y: 108, animated: true }]);
    });

    it('with an end that does not fit with the field, the field wins: today’s field-only scroll', async () => {
        const rendered = host(700);
        seam.measures = [
            { top: 280, height: 40, offset: 0 },
            { top: 560, height: 40, offset: 0 },
        ];
        await focusWithEnd(rendered);
        expect(seam.scrolls).toEqual([]);

        // 300 dp: the span 272 to 608 (336 dp) is too tall, so the field's own bottom goes one gap above the edge.
        seam.measures = [
            { top: 280, height: 40, offset: 0 },
            { top: 560, height: 40, offset: 0 },
        ];
        await resize(rendered, 300);

        expect(seam.scrolls).toEqual([{ y: 28, animated: true }]);
    });

    it('with an end that cannot be measured, keeps the field-only scroll', async () => {
        const rendered = host(300);
        seam.measures = [{ top: 280, height: 40, offset: 0 }, null];

        await focusWithEnd(rendered);

        expect(seam.scrolls).toEqual([{ y: 28, animated: true }]);
    });

    // The sheet's footer is the end only while it is unpinned, so a focus can name an end that cannot be read yet: the footer unpins after the last shrink, and the area then GROWS.
    it('an end that could not be read is checked once more when the area next grows, and both then show', async () => {
        const rendered = host(300);
        // Focus while the footer is pinned: the end cannot be read, the field alone scrolls (355 - 300 = 55).
        seam.measures = [{ top: 300, height: 47, offset: 0 }, null];
        await focusWithEnd(rendered);
        // The keyboard rises: 231. Still no end; the field alone, 69 further.
        seam.measures = [{ top: 245, height: 47, offset: 55 }, null];
        await resize(rendered, 231);
        expect(seam.scrolls).toEqual([
            { y: 55, animated: true },
            { y: 124, animated: true },
        ]);

        // The footer unpins and the area grows to 416: the end reads now, and the span 176 to 410 lands one gap above the foot.
        seam.measures = [
            { top: 176, height: 47, offset: 124 },
            { top: 226, height: 184, offset: 124 },
        ];
        await resize(rendered, 416);

        expect(seam.scrolls.at(-1)).toEqual({ y: 126, animated: true });
    });

    it('an end that never reads is checked once on growth and never again: a second growth measures nothing', async () => {
        const rendered = host(300);
        seam.measures = [{ top: 100, height: 47, offset: 0 }, null];
        await focusWithEnd(rendered);
        seam.measures = [{ top: 100, height: 47, offset: 0 }, null];
        await resize(rendered, 416);
        const measured = seam.measured;

        await resize(rendered, 500);
        await resize(rendered, 600);

        expect(seam.measured).toBe(measured);
    });

    it('an armed re-check waits for the growth: the focus alone measures once and scrolls once', async () => {
        const rendered = host(300);
        seam.measures = [
            { top: 300, height: 47, offset: 0 },
            null,
            { top: 300, height: 47, offset: 0 },
            { top: 350, height: 40, offset: 0 },
        ];

        await focusWithEnd(rendered);
        await act(async () => {
            await Promise.resolve();
        });

        expect(seam.scrolls).toHaveLength(1);
        expect(seam.measured).toBe(2);
    });

    it('an arrival that replaces the focus ends its re-check: a growth checks only the arrival', async () => {
        const rendered = host(300);
        seam.measures = [{ top: 100, height: 47, offset: 0 }, null];
        await focusWithEnd(rendered);
        await act(async () => {
            rendered.result.current.revealer({ field, kind: 'arrival', above: 100 });
            await Promise.resolve();
        });

        const measured = seam.measured;
        const before = [...seam.scrolls];
        // The growth checks the arrival (no answer), and would then give a surviving re-check the field and its end.
        seam.measures = [null, { top: 400, height: 47, offset: 0 }, { top: 450, height: 40, offset: 0 }];

        await resize(rendered, 416);

        expect(seam.measured).toBe(measured + 1);
        expect(seam.scrolls).toEqual(before);
    });

    it('no re-check runs while a list is open', async () => {
        const rendered = host(300);
        seam.measures = [{ top: 400, height: 47, offset: 0 }, null];
        await focusWithEnd(rendered);
        await request(rendered);
        const before = [...seam.scrolls];
        // The growth first checks the open list (no answer), and would then give a re-check the field and its end.
        seam.measures = [null, { top: 400, height: 47, offset: 0 }, { top: 450, height: 40, offset: 0 }];

        await resize(rendered, 416);

        expect(seam.scrolls).toEqual(before);
    });

    it('an ordinary check that finishes first leaves a due re-check running', async () => {
        const rendered = host(300);
        seam.measures = [{ top: 100, height: 47, offset: 0 }, null];
        await focusWithEnd(rendered);
        let open: () => void = () => undefined;
        seam.gate = new Promise<void>((resolve) => {
            open = resolve;
        });
        // The growth starts the re-check, and its answer is held.
        seam.measures = [
            { top: 400, height: 47, offset: 0 },
            { top: 450, height: 40, offset: 0 },
        ];
        await resize(rendered, 416);
        seam.gate = null;
        // A shrink starts an ordinary check that cannot measure the field, and it answers first.
        seam.measures = [null, null];
        await resize(rendered, 350);
        await act(async () => {
            open();
            await Promise.resolve();
            await Promise.resolve();
        });

        expect(seam.scrolls.at(-1)).toEqual({ y: 148, animated: true });
    });

    it('a growth with the scroller gone checks nothing', async () => {
        const ref: { current: RevealScroller | null } = { current: scroller };
        const rendered = renderHook(() => useFieldRevealHost(ref));
        await resize(rendered, 300);
        seam.measures = [{ top: 100, height: 47, offset: 0 }, null];
        await focusWithEnd(rendered);
        const measured = seam.measured;
        ref.current = null;

        await resize(rendered, 416);

        expect(seam.measured).toBe(measured);
    });

    it('the check a growth starts scrolls only when the end reads now: the cook’s own scroll is not undone', async () => {
        const rendered = host(300);
        seam.measures = [{ top: 100, height: 47, offset: 0 }, null];
        await focusWithEnd(rendered);
        const before = seam.scrolls.length;
        // The cook scrolled the field out of view, and the end still cannot be read when the area grows.
        seam.measures = [{ top: 450, height: 47, offset: 0 }, null];
        await resize(rendered, 416);

        expect(seam.scrolls).toHaveLength(before);
    });

    it('a growth that lands while the first measurement is still in flight is not lost', async () => {
        const rendered = host(300);
        let open: () => void = () => undefined;
        seam.gate = new Promise<void>((resolve) => {
            open = resolve;
        });
        // The first check: the end cannot be read, and its answer is held.
        seam.measures = [{ top: 300, height: 47, offset: 0 }, null];
        await focusWithEnd(rendered);
        // The footer unpins and the area grows while the answer is held; this check will read the end.
        seam.measures = [
            { top: 245, height: 47, offset: 55 },
            { top: 295, height: 184, offset: 55 },
        ];
        await resize(rendered, 416);
        seam.gate = null;
        await act(async () => {
            open();
            await Promise.resolve();
            await Promise.resolve();
        });

        expect(seam.scrolls.at(-1)).toEqual({ y: 126, animated: true });
    });

    it('a measurement that answers after the area changed reads the area as it is now', async () => {
        const rendered = host(300);
        let open: () => void = () => undefined;
        seam.gate = new Promise<void>((resolve) => {
            open = resolve;
        });
        // At 300 dp the field (bottom 355 with its gap) would need a scroll; at 416 dp it fits.
        seam.measures = [{ top: 300, height: 47, offset: 0 }, null];
        await focusWithEnd(rendered);
        await resize(rendered, 416);
        seam.gate = null;
        await act(async () => {
            open();
            await Promise.resolve();
            await Promise.resolve();
        });

        expect(seam.scrolls).toEqual([]);
    });

    it('a check replaced by a new focus while its measurement is in flight never scrolls', async () => {
        const rendered = host(300);
        let open: () => void = () => undefined;
        seam.gate = new Promise<void>((resolve) => {
            open = resolve;
        });
        seam.measures = [{ top: 400, height: 47, offset: 0 }, null];
        await focusWithEnd(rendered);
        seam.measures = [{ top: 100, height: 47, offset: 0 }, null];
        await focusWithEnd(rendered);
        seam.gate = null;
        await act(async () => {
            open();
            await Promise.resolve();
            await Promise.resolve();
        });

        expect(seam.scrolls).toEqual([]);
    });

    it('a re-check cancelled in flight leaves nothing behind: a new focus with an unreadable end still scrolls', async () => {
        const rendered = host(300);
        seam.measures = [{ top: 100, height: 47, offset: 0 }, null];
        await focusWithEnd(rendered);
        let open: () => void = () => undefined;
        seam.gate = new Promise<void>((resolve) => {
            open = resolve;
        });
        // The growth starts the re-check, and its answer is held.
        seam.measures = [{ top: 100, height: 47, offset: 0 }, null];
        await resize(rendered, 416);
        // A second field takes focus meanwhile; its end cannot be read either.
        seam.measures = [{ top: 400, height: 47, offset: 0 }, null];
        await focusWithEnd(rendered);
        seam.gate = null;
        await act(async () => {
            open();
            await Promise.resolve();
            await Promise.resolve();
        });

        // 447 + the 8 dp gap, less the 416 visible.
        expect(seam.scrolls.at(-1)).toEqual({ y: 39, animated: true });
    });

    it('a re-check whose end reads is cancelled by a new focus: nothing scrolls for the field the cook left', async () => {
        const rendered = host(300);
        seam.measures = [{ top: 100, height: 47, offset: 0 }, null];
        await focusWithEnd(rendered);
        let open: () => void = () => undefined;
        seam.gate = new Promise<void>((resolve) => {
            open = resolve;
        });
        // The growth starts the re-check; the first field is now below the fold and its end reads, and its answer is held.
        seam.measures = [
            { top: 400, height: 47, offset: 0 },
            { top: 440, height: 40, offset: 0 },
        ];
        await resize(rendered, 416);
        // A second field takes focus meanwhile and is already in view.
        seam.measures = [{ top: 100, height: 47, offset: 0 }, null];
        await focusWithEnd(rendered);
        const before = seam.scrolls.length;
        seam.gate = null;
        await act(async () => {
            open();
            await Promise.resolve();
            await Promise.resolve();
        });

        expect(seam.scrolls).toHaveLength(before);
    });

    it('a re-check whose end reads is cancelled by a blur: nothing scrolls for the field the cook left', async () => {
        const rendered = host(300);
        seam.measures = [{ top: 100, height: 47, offset: 0 }, null];
        let release: () => void = () => undefined;
        await act(async () => {
            release = rendered.result.current.revealer({
                kind: 'focus',
                field,
                end: { measureLayout: () => undefined },
            });
            await Promise.resolve();
        });
        let open: () => void = () => undefined;
        seam.gate = new Promise<void>((resolve) => {
            open = resolve;
        });
        seam.measures = [
            { top: 400, height: 47, offset: 0 },
            { top: 440, height: 40, offset: 0 },
        ];
        await resize(rendered, 416);
        act(() => {
            release();
        });
        seam.gate = null;
        await act(async () => {
            open();
            await Promise.resolve();
            await Promise.resolve();
        });

        expect(seam.scrolls).toEqual([]);
    });

    it('a re-check belongs to its own focus: a later focus is checked once, not again as a re-check', async () => {
        const rendered = host(300);
        seam.measures = [{ top: 100, height: 47, offset: 0 }, null];
        await focusWithEnd(rendered);
        // The growth asks for the first field's re-check, which runs and finds the field in view.
        seam.measures = [{ top: 100, height: 47, offset: 0 }, null];
        await resize(rendered, 416);
        // A second field takes focus below the fold with a readable end; the answers are there for a second check too,
        // so a check that should not run would scroll again.
        const second = [
            { top: 400, height: 47, offset: 0 },
            { top: 440, height: 40, offset: 0 },
        ];
        seam.measures = [...second, ...second];
        await focusWithEnd(rendered);

        expect(seam.scrolls).toEqual([{ y: 72, animated: true }]);
    });

    it('a re-check that cannot measure the field leaves nothing behind: the next shrink still scrolls', async () => {
        const rendered = host(300);
        seam.measures = [{ top: 100, height: 47, offset: 0 }, null];
        await focusWithEnd(rendered);
        // The growth's re-check finds no field to measure and ends there.
        seam.measures = [null, null];
        await resize(rendered, 416);
        const before = seam.scrolls.length;
        // The keyboard rises: the field is below the fold and the end still cannot be read.
        seam.measures = [{ top: 300, height: 47, offset: 0 }, null];
        await resize(rendered, 231);

        expect(seam.scrolls).toHaveLength(before + 1);
    });

    it('a focus with no end at all checks nothing when the area grows', async () => {
        const rendered = host(300);
        seam.measures = [{ top: 300, height: 47, offset: 0 }];
        await focusOn(rendered);
        const measured = seam.measured;

        await resize(rendered, 416);

        expect(seam.measured).toBe(measured);
    });

    it('a focus whose end was read checks nothing when the area grows, so the cook’s scrolling stands', async () => {
        const rendered = host(300);
        seam.measures = [
            { top: 100, height: 47, offset: 0 },
            { top: 150, height: 40, offset: 0 },
        ];
        await focusWithEnd(rendered);
        const measured = seam.measured;

        await resize(rendered, 416);

        expect(seam.measured).toBe(measured);
    });

    it('is dropped while an arrival is pending', async () => {
        const rendered = host(600);
        seam.measures = [{ top: 250, height: 48, offset: 500 }];
        await act(async () => {
            rendered.result.current.revealer({ kind: 'arrival', field, above: 88 });
            await Promise.resolve();
        });
        expect(seam.measured).toBe(1);

        await focusOn(rendered);

        expect(seam.measured).toBe(1);
    });

    it('is replaced by an arrival, which scrolls once and leaves nothing holding the field', async () => {
        const rendered = host(600);
        seam.measures = [{ top: 250, height: 48, offset: 500 }];
        await focusOn(rendered);
        seam.measures = [{ top: 250, height: 48, offset: 500 }];

        await act(async () => {
            rendered.result.current.revealer({ kind: 'arrival', field, above: 88 });
            await Promise.resolve();
        });
        expect(seam.measured).toBe(2);

        seam.measures = [{ top: 250, height: 48, offset: 500 }];
        await resize(rendered, VIEWPORT);

        // The arrival's check at the shorter area scrolls, and then nothing holds the field any more.
        expect(seam.scrolls).toEqual([{ y: 511, animated: true }]);
        expect(seam.measured).toBe(3);
        await resize(rendered, 200);
        expect(seam.measured).toBe(3);
    });

    it('is skipped while a list is armed, and checked once the list closes', async () => {
        const rendered = host(600);
        seam.measures = [{ top: 20, height: 48, offset: 0 }];
        const releaseList = await request(rendered);
        expect(seam.measured).toBe(1);

        await focusOn(rendered);
        expect(seam.measured).toBe(1);

        seam.measures = [{ top: 20, height: 48, offset: 0 }];
        await act(async () => {
            releaseList();
            await Promise.resolve();
        });

        expect(seam.measured).toBe(2);
    });

    it('a release cancels a check still measuring', async () => {
        const rendered = host();
        seam.measures = [{ top: 250, height: 48, offset: 500 }];

        await act(async () => {
            const release = rendered.result.current.revealer({ kind: 'focus', field });

            release();
            await Promise.resolve();
        });

        expect(seam.scrolls).toEqual([]);
    });

    it('checks nothing once released, whatever the visible area does', async () => {
        const rendered = host(600);
        seam.measures = [{ top: 100, height: 48, offset: 0 }];
        const release = await focusOn(rendered);

        act(() => {
            release();
        });
        await resize(rendered, 324);

        expect(seam.measured).toBe(1);
    });

    it('does not check before the visible area is laid out', async () => {
        const rendered = renderHook(() => useFieldRevealHost({ current: scroller }));

        await act(async () => {
            rendered.result.current.revealer({ kind: 'focus', field });
            await Promise.resolve();
        });

        expect(seam.measured).toBe(0);
    });
});

describe('useFieldRevealHost — a target (specSharedSystem.md §16.3)', () => {
    /** Send a target request, recording `onShown` in the order of the scrolls. */
    async function aim(rendered: Pick<ReturnType<typeof host>, 'result'>): Promise<() => void> {
        let release: () => void = () => undefined;

        await act(async () => {
            release = rendered.result.current.revealer({
                kind: 'target',
                field,
                onShown: () => {
                    seam.order.push('shown');
                },
            });
            await Promise.resolve();
        });

        return release;
    }

    it('scrolls the field to the middle of the visible area, then tells it it was shown', async () => {
        const rendered = host(400);
        seam.measures = [{ top: 300, height: 48, offset: 100 }];

        await aim(rendered);

        expect(seam.scrolls).toEqual([{ y: 224, animated: true }]);
        expect(seam.order).toEqual(['scroll', 'shown']);
        expect(rendered.result.current.spacer).toBeNull();
    });

    it.each([
        [false, true],
        [true, false],
        [undefined, false],
    ] as const)('with reduce motion %s, animates: %s', async (reduceMotion, animated) => {
        seam.reduceMotion = reduceMotion;
        const rendered = host(400);
        seam.measures = [{ top: 300, height: 48, offset: 100 }];

        await aim(rendered);

        expect(seam.scrolls).toEqual([{ y: 224, animated }]);
    });

    it('tells the field it was shown even when nothing needs to scroll', async () => {
        const rendered = host(400);
        seam.measures = [{ top: 176, height: 48, offset: 100 }];

        await aim(rendered);

        expect(seam.scrolls).toEqual([]);
        expect(seam.order).toEqual(['shown']);
    });

    it('tells the field it was shown even when its place cannot be measured', async () => {
        const rendered = host(400);
        seam.measures = [null];

        await aim(rendered);

        expect(seam.scrolls).toEqual([]);
        expect(seam.order).toEqual(['shown']);
    });

    it('shows it once: a later change of the visible area measures nothing', async () => {
        const rendered = host(400);
        seam.measures = [{ top: 300, height: 48, offset: 100 }];
        await aim(rendered);

        await act(async () => {
            rendered.result.current.onViewportLayout(layout(0, 300));
            await Promise.resolve();
        });

        expect(seam.measured).toBe(1);
        expect(seam.order).toEqual(['scroll', 'shown']);
    });

    it('waits for the visible area to be laid out', async () => {
        const rendered = renderHook(() => useFieldRevealHost({ current: scroller }));
        seam.measures = [{ top: 300, height: 48, offset: 100 }];

        await aim(rendered);
        expect(seam.measured).toBe(0);
        expect(seam.order).toEqual([]);

        await act(async () => {
            rendered.result.current.onViewportLayout(layout(0, 400));
            await Promise.resolve();
        });

        expect(seam.order).toEqual(['scroll', 'shown']);
    });

    it('a newer target replaces an older one, which is never shown', async () => {
        const rendered = host(400);
        seam.measures = [{ top: 300, height: 48, offset: 100 }];
        const first = vi.fn();
        const second = vi.fn();

        await act(async () => {
            rendered.result.current.revealer({ kind: 'target', field, onShown: first });
            rendered.result.current.revealer({ kind: 'target', field, onShown: second });
            await Promise.resolve();
        });

        expect(first).not.toHaveBeenCalled();
        expect(second).toHaveBeenCalledOnce();
    });

    it('a release cancels a target still measuring', async () => {
        const rendered = host(400);
        seam.measures = [{ top: 300, height: 48, offset: 100 }];
        const onShown = vi.fn();

        await act(async () => {
            const release = rendered.result.current.revealer({ kind: 'target', field, onShown });

            release();
            await Promise.resolve();
        });

        expect(onShown).not.toHaveBeenCalled();
        expect(seam.scrolls).toEqual([]);
    });

    it('clears a held focus, so the focus check does not undo the centring', async () => {
        const rendered = host(600);
        seam.measures = [{ top: 100, height: 48, offset: 0 }];
        await act(async () => {
            rendered.result.current.revealer({ kind: 'focus', field });
            await Promise.resolve();
        });
        seam.measures = [{ top: 300, height: 48, offset: 0 }];
        await aim(rendered);
        const measured = seam.measured;

        await act(async () => {
            rendered.result.current.onViewportLayout(layout(0, 324));
            await Promise.resolve();
        });

        expect(seam.measured).toBe(measured);
    });
});

describe('useFieldRevealHost — a start (scrollToStart)', () => {
    async function aim(rendered: Pick<ReturnType<typeof host>, 'result'>): Promise<() => void> {
        let release: () => void = () => undefined;

        await act(async () => {
            release = rendered.result.current.revealer({ kind: 'start', field });
            await Promise.resolve();
        });

        return release;
    }

    it('scrolls the element’s top one gap below the top of the visible area, even when it already shows', async () => {
        const rendered = host(400);
        seam.measures = [{ top: 120, height: 48, offset: 100 }];

        await aim(rendered);

        expect(seam.scrolls).toEqual([{ y: 100 + 120 - 8, animated: true }]);
    });

    // The row and its editor are taller than the area: Done and Cancel (the row's end) win, one gap above the bottom edge.
    it('too tall to show whole: the end wins, one gap above the bottom edge, in ONE scroll', async () => {
        const rendered = host(400);
        seam.measures = [{ top: 100, height: 500, offset: 200 }];

        await aim(rendered);

        expect(seam.scrolls).toEqual([{ y: 200 + 600 + 8 - 400, animated: true }]);
    });

    it('moves nothing when it cannot be measured', async () => {
        const rendered = host(400);
        seam.measures = [null];

        await aim(rendered);

        expect(seam.scrolls).toEqual([]);
    });

    it('waits for the visible area to be laid out, then scrolls once', async () => {
        const rendered = renderHook(() => useFieldRevealHost({ current: scroller }));
        seam.measures = [{ top: 300, height: 48, offset: 100 }];

        await aim(rendered);
        expect(seam.measured).toBe(0);

        await act(async () => {
            rendered.result.current.onViewportLayout(layout(0, 400));
            await Promise.resolve();
        });

        expect(seam.scrolls).toEqual([{ y: 392, animated: true }]);
    });

    /** A `nearest` request: the smallest scroll that shows the element, and none when it already shows. */
    async function aimNearest(rendered: Pick<ReturnType<typeof host>, 'result'>): Promise<void> {
        await act(async () => {
            rendered.result.current.revealer({ kind: 'nearest', field });
            await Promise.resolve();
        });
    }

    it('a nearest request: an element fully in view scrolls nothing', async () => {
        const rendered = host(400);
        seam.measures = [{ top: 120, height: 48, offset: 100 }];

        await aimNearest(rendered);

        expect(seam.measured).toBe(1);
        expect(seam.scrolls).toEqual([]);
    });

    it('a nearest request: an element off the top lands its top one gap below the top edge', async () => {
        const rendered = host(400);
        seam.measures = [{ top: -60, height: 48, offset: 100 }];

        await aimNearest(rendered);

        expect(seam.scrolls).toEqual([{ y: 100 - 60 - 8, animated: true }]);
    });

    it('a nearest request: an element off the bottom lands its bottom one gap above the bottom edge', async () => {
        const rendered = host(400);
        seam.measures = [{ top: 380, height: 48, offset: 100 }];

        await aimNearest(rendered);

        expect(seam.scrolls).toEqual([{ y: 100 + 380 + 48 + 8 - 400, animated: true }]);
    });

    it('a nearest request: disarms after one check, even when nothing scrolled', async () => {
        const rendered = host(400);
        seam.measures = [{ top: 120, height: 48, offset: 100 }];
        await aimNearest(rendered);

        seam.measures = [{ top: 380, height: 48, offset: 100 }];
        await act(async () => {
            rendered.result.current.onViewportLayout(layout(0, 300));
            await Promise.resolve();
        });

        expect(seam.measured).toBe(1);
        expect(seam.scrolls).toEqual([]);
    });

    it('a release cancels a start still measuring', async () => {
        const rendered = host(400);
        seam.measures = [{ top: 300, height: 48, offset: 100 }];
        let release: () => void = () => undefined;

        await act(async () => {
            release = rendered.result.current.revealer({ kind: 'start', field });
            release();
            await Promise.resolve();
        });

        expect(seam.scrolls).toEqual([]);
    });
});

describe('useFieldRevealHost: a held focus checks once more when the iPhone keyboard is up (K1 to K8)', () => {
    const keys = keyboardListeners();

    beforeEach(() => {
        keys.install();
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    /** The host as the iPhone mounts it, its visible area laid out at `viewport`. */
    function iphone(viewport = 600) {
        return withPlatformOs('ios', () => host(viewport));
    }

    /** The keyboard has finished rising. */
    async function keyboardUp(): Promise<void> {
        await act(async () => {
            keys.fire('keyboardDidShow');
            await Promise.resolve();
        });
    }

    /** A focus held in a 600 dp area that the keyboard then shortens to 324: the one scroll the shrink makes. */
    async function heldThroughTheShrink(rendered: ReturnType<typeof host>): Promise<void> {
        seam.measures = [{ top: 300, height: 48, offset: 100 }];
        await focusOn(rendered);
        seam.measures = [{ top: 300, height: 48, offset: 100 }];
        await resize(rendered, 324);
    }

    it('K1: the field still has no gap when the keyboard is up, so it scrolls once more, to the place that gives 8', async () => {
        const rendered = iphone();
        await heldThroughTheShrink(rendered);
        expect(seam.scrolls).toEqual([{ y: 132, animated: true }]);

        // iOS stopped that scroll, so the field stays 400 down the content (100 + 300 before, 124 + 276 now) and ends on
        // the area's edge (276 + 48 = 324), gap 0.
        seam.measures = [{ top: 276, height: 48, offset: 124 }];
        await keyboardUp();

        expect(seam.scrolls).toEqual([
            { y: 132, animated: true },
            { y: 132, animated: true },
        ]);
    });

    it('K2: the field has its 8 dp, so it is measured again and nothing scrolls', async () => {
        const rendered = iphone();
        await heldThroughTheShrink(rendered);
        const measured = seam.measured;

        seam.measures = [{ top: 268, height: 48, offset: 132 }];
        await keyboardUp();

        expect(seam.measured).toBe(measured + 1);
        expect(seam.scrolls).toEqual([{ y: 132, animated: true }]);
    });

    it('K3: no focus is held, or it was released before the event: nothing is measured', async () => {
        const none = iphone();
        await resize(none, 324);
        await keyboardUp();
        expect(seam.measured).toBe(0);

        const rendered = iphone();
        seam.measures = [{ top: 300, height: 48, offset: 100 }];
        const release = await focusOn(rendered);
        const measured = seam.measured;

        act(() => {
            release();
        });
        await resize(rendered, 324);
        await keyboardUp();

        expect(seam.measured).toBe(measured);
    });

    it('K4: a list is open, so nothing is measured at the event, and the check comes when the list closes', async () => {
        const rendered = iphone();
        seam.measures = [{ top: 300, height: 48, offset: 100 }];
        await focusOn(rendered);
        seam.measures = [{ top: 240, height: 48, offset: 500 }];
        const close = await request(rendered);
        await resize(rendered, 324);
        const measured = seam.measured;

        await keyboardUp();
        expect(seam.measured).toBe(measured);

        seam.measures = [{ top: 276, height: 48, offset: 124 }];
        await act(async () => {
            close();
            await Promise.resolve();
        });

        expect(seam.measured).toBe(measured + 1);
    });

    it('K5: the area has not got shorter since the last event, so another event measures nothing, whatever the field shows', async () => {
        const rendered = iphone();
        await heldThroughTheShrink(rendered);
        seam.measures = [{ top: 268, height: 48, offset: 132 }];
        await keyboardUp();
        const measured = seam.measured;
        const scrolled = seam.scrolls.length;

        // The cook scrolled the field out of view, and the keyboard changes (emoji): the cook's scroll stands.
        seam.measures = [{ top: 500, height: 48, offset: 0 }];
        await keyboardUp();

        expect(seam.measured).toBe(measured);
        expect(seam.scrolls).toHaveLength(scrolled);
    });

    it('K5b: the keyboard goes down and comes up again, and the second rise is repaired too', async () => {
        const rendered = iphone();
        await heldThroughTheShrink(rendered);
        seam.measures = [{ top: 276, height: 48, offset: 124 }];
        await keyboardUp();

        // The area grows back (the keyboard went), then gets shorter again (it came up): a new shrink, a new event.
        await resize(rendered, 600);
        seam.measures = [{ top: 300, height: 48, offset: 100 }];
        await resize(rendered, 324);
        seam.measures = [{ top: 276, height: 48, offset: 124 }];
        await keyboardUp();

        expect(seam.scrolls).toEqual([
            { y: 132, animated: true },
            { y: 132, animated: true },
            { y: 132, animated: true },
            { y: 132, animated: true },
        ]);
    });

    it('K6: the listener is the iPhone keyboard\'s "did show", and unmounting removes it', () => {
        const rendered = iphone();

        expect(keys.listening()).toEqual(['keyboardDidShow']);

        rendered.unmount();

        expect(keys.listening()).toEqual([]);
    });

    it('K7: the event comes while the first measure is still out, and only the last measure scrolls', async () => {
        const rendered = iphone();
        seam.measures = [{ top: 300, height: 48, offset: 100 }];
        await focusOn(rendered);
        seam.held = [];
        await resize(rendered, 324);
        const [first] = seam.held;

        await keyboardUp();
        const [, second] = seam.held;

        await act(async () => {
            // The stale answer would scroll to 132. The field has since moved 12 dp down the content (a line of text
            // appeared above it), so only the last answer, 144, is right.
            first({ top: 300, height: 48, offset: 100 });
            second({ top: 288, height: 48, offset: 124 });
            await Promise.resolve();
        });

        expect(seam.scrolls).toEqual([{ y: 144, animated: true }]);
    });

    it('K8: on Android the shorter area is checked as before and nothing listens', async () => {
        const rendered = withPlatformOs('android', () => host(600));

        expect(keys.listening()).toEqual([]);

        await heldThroughTheShrink(rendered);

        expect(seam.scrolls).toEqual([{ y: 132, animated: true }]);
    });

    /** A focus with an end that reads only once the footer unpins, held through the keyboard's shrink to 300 dp. */
    async function heldWithPinnedFooter(rendered: ReturnType<typeof host>): Promise<void> {
        seam.measures = [{ top: 200, height: 47, offset: 0 }, null];
        await act(async () => {
            rendered.result.current.revealer({ kind: 'focus', field, end: { measureLayout: () => undefined } });
            await Promise.resolve();
        });
        seam.measures = [{ top: 300, height: 47, offset: 0 }, null];
        await resize(rendered, 300);
    }

    it('the footer unpins while the keyboard is still rising: the field and the end show together', async () => {
        const rendered = iphone();
        await heldWithPinnedFooter(rendered);
        seam.held = [];
        await resize(rendered, 416);
        await keyboardUp();

        await act(async () => {
            seam.held?.forEach((answer, index) => {
                answer(index % 2 === 0 ? { top: 245, height: 47, offset: 55 } : { top: 295, height: 184, offset: 55 });
            });
            await Promise.resolve();
        });

        expect(seam.scrolls.at(-1)).toEqual({ y: 126, animated: true });
    });

    it('a footer that stays pinned: after the keyboard is up, a growth does not undo the cook’s own scroll', async () => {
        const rendered = iphone();
        await heldWithPinnedFooter(rendered);
        seam.measures = [{ top: 245, height: 47, offset: 55 }, null];
        await keyboardUp();
        const before = seam.scrolls.length;
        // The cook scrolled the field out of view; the end still cannot be read.
        seam.measures = [{ top: 450, height: 47, offset: 0 }, null];
        await resize(rendered, 416);

        expect(seam.scrolls).toHaveLength(before);
    });
});

describe('useFieldRevealHost: a held focus the cook scrolled away from (#793)', () => {
    const IN_VIEW: FieldMeasure = { top: 240, height: 48, offset: 0 };
    const AWAY: FieldMeasure = { top: 770, height: 48, offset: 0 };

    afterEach(() => {
        vi.restoreAllMocks();
    });

    function drag(rendered: ReturnType<typeof host>): void {
        act(() => {
            rendered.result.current.onCookScroll();
        });
    }

    async function held(): Promise<ReturnType<typeof host>> {
        const rendered = host();
        seam.measures = [{ top: 20, height: 48, offset: 750 }];
        await focusOn(rendered);

        return rendered;
    }

    async function shrinkOver(rendered: ReturnType<typeof host>, height: number, measure: FieldMeasure): Promise<void> {
        seam.measures = [measure];
        await resize(rendered, height);
    }

    it('leaves the page where the cook dragged it when a taller header shortens the area', async () => {
        const rendered = await held();
        drag(rendered);

        await shrinkOver(rendered, 265, AWAY);

        expect(seam.scrolls).toEqual([]);
    });

    it('brings back a field that was still in view after a nudge and then got covered', async () => {
        const rendered = await held();
        drag(rendered);

        await shrinkOver(rendered, 265, IN_VIEW);

        expect(seam.scrolls).toEqual([{ y: 31, animated: true }]);
    });

    it('brings the field back once the cook has scrolled it into view again', async () => {
        const rendered = await held();
        drag(rendered);
        await shrinkOver(rendered, 265, AWAY);

        drag(rendered);
        await shrinkOver(rendered, 230, { top: 200, height: 48, offset: 0 });

        expect(seam.scrolls).toEqual([{ y: 26, animated: true }]);
    });

    it('follows a shrink in two steps after a nudge', async () => {
        const rendered = await held();
        drag(rendered);

        await shrinkOver(rendered, 265, IN_VIEW);
        await shrinkOver(rendered, 200, { top: 232, height: 48, offset: 0 });

        expect(seam.scrolls).toEqual([
            { y: 31, animated: true },
            { y: 88, animated: true },
        ]);
    });

    it('does not scroll again in the same gesture once its own scroll ran and the field is far away', async () => {
        const rendered = await held();
        drag(rendered);
        await shrinkOver(rendered, 265, IN_VIEW);
        await resize(rendered, VIEWPORT);

        await shrinkOver(rendered, 265, AWAY);

        expect(seam.scrolls).toEqual([{ y: 31, animated: true }]);
    });

    it('brings back the covered last line of a step taller than the area', async () => {
        const rendered = await held();
        drag(rendered);

        await shrinkOver(rendered, 265, { top: -28, height: 320, offset: 100 });

        expect(seam.scrolls).toEqual([{ y: 135, animated: true }]);
    });

    it('takes the tallest area from the latest drag, not from an earlier one', async () => {
        const rendered = host(600);
        seam.measures = [{ top: 20, height: 48, offset: 750 }];
        await focusOn(rendered);
        drag(rendered);
        await shrinkOver(rendered, 295, { top: 20, height: 48, offset: 0 });
        drag(rendered);

        await shrinkOver(rendered, 265, { top: 352, height: 48, offset: 0 });

        expect(seam.scrolls).toEqual([]);
    });

    it.each([
        { end: 'inside the area the cook saw', fieldTop: 40, endTop: 232, scrolls: [{ y: 23, animated: true }] },
        { end: 'below the area the cook saw', fieldTop: 60, endTop: 252, scrolls: [] },
        {
            end: 'already below the area, the field covered',
            fieldTop: 230,
            endTop: 250,
            scrolls: [{ y: 41, animated: true }],
        },
    ])('reads an end that was $end', async ({ fieldTop, endTop, scrolls }) => {
        const rendered = host();
        const measures = (): FieldMeasure[] => [
            { top: fieldTop, height: 48, offset: 0 },
            { top: endTop, height: 48, offset: 0 },
        ];
        seam.measures = measures();
        await act(async () => {
            rendered.result.current.revealer({ kind: 'focus', field, end: field });
            await Promise.resolve();
        });
        drag(rendered);
        // The first check may scroll to the end; the rows below are about the shrink.
        seam.scrolls = [];

        seam.measures = measures();
        await resize(rendered, 265);

        expect(seam.scrolls).toEqual(scrolls);
    });

    it('scrolls again when the iPhone stopped its scroll and the field is still covered', async () => {
        const keys = keyboardListeners();
        keys.install();
        const rendered = withPlatformOs('ios', () => host(600));
        seam.measures = [{ top: 300, height: 48, offset: 100 }];
        await focusOn(rendered);
        drag(rendered);
        await shrinkOver(rendered, 324, { top: 300, height: 48, offset: 100 });

        seam.measures = [{ top: 290, height: 48, offset: 110 }];
        await act(async () => {
            keys.fire('keyboardDidShow');
            await Promise.resolve();
        });

        expect(seam.scrolls).toEqual([
            { y: 132, animated: true },
            { y: 132, animated: true },
        ]);
    });

    it('reads a drag that lands while the measurement is still out', async () => {
        const rendered = await held();
        seam.held = [];
        await resize(rendered, 265);
        const [answer] = seam.held;
        drag(rendered);

        await act(async () => {
            answer(IN_VIEW);
            await Promise.resolve();
        });

        expect(seam.scrolls).toEqual([]);
    });

    it('leaves a field the cook scrolled past, above the area', async () => {
        const rendered = await held();
        drag(rendered);

        await shrinkOver(rendered, 265, { top: -20, height: 48, offset: 500 });

        expect(seam.scrolls).toEqual([]);
    });

    it.each([
        { edge: 'at the tallest area', top: 247, scrolls: [{ y: 38, animated: true }] },
        { edge: 'at the new area', top: 217, scrolls: [] },
    ])('reads a bottom edge exactly $edge', async ({ top, scrolls }) => {
        const rendered = await held();
        drag(rendered);

        await shrinkOver(rendered, 265, { top, height: 48, offset: 0 });

        expect(seam.scrolls).toEqual(scrolls);
    });

    it('brings back a field a later, taller area showed again (the keyboard hid and came back)', async () => {
        const rendered = await held();
        drag(rendered);
        await resize(rendered, 600);

        await shrinkOver(rendered, 265, { top: 400, height: 48, offset: 0 });

        expect(seam.scrolls).toEqual([{ y: 191, animated: true }]);
    });

    it('forgets the drag when a field asks for focus again', async () => {
        const rendered = await held();
        drag(rendered);

        seam.measures = [AWAY];
        await focusOn(rendered);

        expect(seam.scrolls).toEqual([{ y: 531, animated: true }]);
    });

    it('leaves the page when the iPhone keyboard comes up after the shrink too', async () => {
        const keys = keyboardListeners();
        keys.install();
        const rendered = withPlatformOs('ios', () => host(600));
        seam.measures = [{ top: 20, height: 48, offset: 750 }];
        await focusOn(rendered);
        drag(rendered);
        await shrinkOver(rendered, 265, AWAY);

        const measured = seam.measured;
        seam.measures = [AWAY];
        await act(async () => {
            keys.fire('keyboardDidShow');
            await Promise.resolve();
        });

        expect(seam.measured).toBe(measured + 1);
        expect(seam.scrolls).toEqual([]);
    });

    function type(rendered: ReturnType<typeof host>): void {
        act(() => {
            rendered.result.current.revealer({ kind: 'typed', field });
        });
    }

    it('holds the field again once the cook types after scrolling away', async () => {
        const rendered = await held();
        drag(rendered);
        type(rendered);

        await shrinkOver(rendered, 265, AWAY);

        expect(seam.scrolls).toEqual([{ y: 561, animated: true }]);
    });

    it('leaves the page when the cook types first and scrolls away after', async () => {
        const rendered = await held();
        type(rendered);
        drag(rendered);

        await shrinkOver(rendered, 265, AWAY);

        expect(seam.scrolls).toEqual([]);
    });

    it('measures and moves nothing on typing alone', async () => {
        const rendered = await held();
        drag(rendered);
        const measured = seam.measured;

        seam.measures = [AWAY];
        type(rendered);
        await act(async () => {
            await Promise.resolve();
        });

        expect(seam.measured).toBe(measured);
        expect(seam.scrolls).toEqual([]);
    });
});
