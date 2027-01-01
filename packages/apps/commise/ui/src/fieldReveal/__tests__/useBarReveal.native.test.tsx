/**
 * The scroller host and the snackbar (plan 0014 U3): a `clear` request and a held focus are moved above the bar, and
 * only when item 10's rule says so. The Adapter is the seam, so the scroller below is simulated: a field at a content
 * place, a scroll offset, and the bar in window coordinates.
 *
 * Mutation lens: keep a `clear` that met no bar, pull back a field the cook scrolled away, place with `spacerHeight`'s
 * number, or gate "laid out" on the height less the cover, and a row fails.
 */
import { act, renderHook } from '@testing-library/react';
import { createElement, type FC, type ReactNode } from 'react';
import type { LayoutChangeEvent } from 'react-native';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { coverOf, type CoverRect } from '../../snackbar/snackbarCover.js';
import type { RevealRequest, RevealTarget } from '../fieldRevealContext.js';
import type { FieldInScroller, FieldMeasure, RevealScroller } from '../measureField.native.js';

/** The scroller spans 0 to `HEIGHT` in the window. */
const HEIGHT = 600;
const seam = vi.hoisted(() => ({
    bottom: 600,
    held: null as (() => void)[] | null,
    fields: new Map<object, { y: number; height: number; left: number }>(),
    offset: 0,
    scrolls: [] as { readonly y: number; readonly animated: boolean }[],
    reduceMotion: false,
}));

vi.mock('../measureField.native.js', () => {
    const placed = (field: object): FieldMeasure | null => {
        const at = seam.fields.get(field);

        return at === undefined ? null : { top: at.y - seam.offset, height: at.height, offset: seam.offset };
    };

    return {
        measureField: (field: object): Promise<FieldMeasure | null> => Promise.resolve(placed(field)),
        measureInScroller: async (field: object): Promise<FieldInScroller | null> => {
            if (seam.held !== null) {
                const held = seam.held;
                await new Promise<void>((resolve) => held.push(resolve));
            }

            const measure = placed(field);
            const left = seam.fields.get(field)?.left ?? 0;

            return measure === null
                ? null
                : {
                      ...measure,
                      rect: { top: measure.top, bottom: measure.top + measure.height, left, right: left + 100 },
                  };
        },
        measureCover: (_scroller: RevealScroller, bar: CoverRect | null): Promise<number> =>
            Promise.resolve(coverOf(seam.bottom, bar)),
        scrollContentTo: (_scroller: RevealScroller, y: number, animated: boolean): void => {
            seam.scrolls.push({ y, animated });
            seam.offset = y;
        },
    };
});
vi.mock('../../motion/useReduceMotion.native.js', () => ({ useReduceMotion: () => seam.reduceMotion }));

import { SnackbarBarContext } from '../../snackbar/snackbarBarContext.js';
import { useFieldRevealHost } from '../useFieldRevealHost.native.js';

/** A bar whose clearance starts at 500 − 12. */
const BAR: CoverRect = { top: 500, bottom: 560, left: 0, right: 400 };
const scroller: RevealScroller = { getNativeScrollRef: () => null, scrollTo: () => undefined };

/** A field at a content place; 40 tall. */
function fieldAt(y: number, left = 0): RevealTarget {
    const field: RevealTarget = { measureLayout: () => undefined };
    seam.fields.set(field, { y, height: 40, left });

    return field;
}

const layout = (height: number): LayoutChangeEvent =>
    ({ nativeEvent: { layout: { x: 0, y: 0, width: 400, height } } }) as LayoutChangeEvent;

const settle = async (ms = 0): Promise<void> => {
    await act(async () => {
        await vi.advanceTimersByTimeAsync(ms);
    });
};

/** The host, laid out, under a bar that a test can change. */
async function host(initial: CoverRect | null) {
    const bar = { current: initial };
    const wrapper: FC<{ readonly children: ReactNode }> = ({ children }) =>
        createElement(SnackbarBarContext.Provider, { value: bar.current }, children);
    const rendered = renderHook(() => useFieldRevealHost({ current: scroller }), { wrapper });

    act(() => {
        rendered.result.current.onViewportLayout(layout(HEIGHT));
        rendered.result.current.onContentSizeChange(400, 2000);
    });
    await settle();

    return {
        ...rendered,
        setBar: async (next: CoverRect | null): Promise<void> => {
            bar.current = next;
            rendered.rerender();
            await settle();
        },
        ask: async (request: RevealRequest): Promise<() => void> => {
            let release: () => void = () => undefined;

            act(() => {
                release = rendered.result.current.revealer(request);
            });
            await settle();

            return release;
        },
    };
}

beforeEach(() => {
    vi.useFakeTimers();
    seam.fields.clear();
    seam.offset = 0;
    seam.bottom = HEIGHT;
    seam.held = null;
    seam.scrolls = [];
    seam.reduceMotion = false;
});

afterEach(() => {
    vi.useRealTimers();
});

describe('a `clear` request', () => {
    it('puts a covered control 12 above the bar', async () => {
        const { ask } = await host(BAR);

        await ask({ kind: 'clear', field: fieldAt(520) });

        expect(seam.scrolls).toEqual([{ y: 560 - (500 - 12), animated: true }]);
    });

    it('jumps under reduce motion', async () => {
        seam.reduceMotion = true;
        const { ask } = await host(BAR);

        await ask({ kind: 'clear', field: fieldAt(520) });

        expect(seam.scrolls).toEqual([{ y: 72, animated: false }]);
    });

    it('moves nothing for a control already clear, nor for one beside a narrower bar', async () => {
        const { ask } = await host({ ...BAR, right: 200 });

        await ask({ kind: 'clear', field: fieldAt(300) });
        await ask({ kind: 'clear', field: fieldAt(520, 250) });

        expect(seam.scrolls).toEqual([]);
    });

    it('is dropped when no bar comes within a second', async () => {
        const { ask, setBar } = await host(null);

        await ask({ kind: 'clear', field: fieldAt(520) });
        await settle(1_000);
        await setBar(BAR);

        expect(seam.scrolls).toEqual([]);
    });

    it('waits for a bar that is laid out just after it', async () => {
        const { ask, setBar } = await host(null);

        await ask({ kind: 'clear', field: fieldAt(520) });
        await settle(900);
        await setBar(BAR);

        expect(seam.scrolls).toHaveLength(1);
    });

    it('ends when its bar leaves: the next bar moves nothing', async () => {
        const { ask, setBar } = await host(BAR);

        await ask({ kind: 'clear', field: fieldAt(300) });
        await setBar(null);
        await setBar({ ...BAR, top: 200 });

        expect(seam.scrolls).toEqual([]);
    });

    it('ends when its sender releases it, and at the next one', async () => {
        const { ask, setBar } = await host(null);

        const release = await ask({ kind: 'clear', field: fieldAt(520) });
        act(() => {
            release();
        });
        await setBar(BAR);

        expect(seam.scrolls).toEqual([]);

        await ask({ kind: 'clear', field: fieldAt(300) });
        await ask({ kind: 'clear', field: fieldAt(200) });
        await setBar({ ...BAR, top: 320 });

        expect(seam.scrolls).toEqual([]);
    });
});

describe('a held control when the bar changes (item 10)', () => {
    it('is moved when it was clear and the bar now covers it', async () => {
        const { ask, setBar } = await host(BAR);

        await ask({ kind: 'clear', field: fieldAt(300) });
        await setBar({ ...BAR, top: 320 });

        expect(seam.scrolls).toEqual([{ y: 340 - 308, animated: true }]);
    });

    it('is moved when the change leaves it below the whole bar, out of sight', async () => {
        const { ask, setBar } = await host(BAR);

        await ask({ kind: 'clear', field: fieldAt(300) });
        await setBar({ ...BAR, top: 200, bottom: 260 });

        expect(seam.scrolls).toEqual([{ y: 340 - 188, animated: true }]);
    });

    it('stays where the cook scrolled it, under a taller bar', async () => {
        const { ask, setBar, result } = await host(BAR);

        await ask({ kind: 'focus', field: fieldAt(300) });
        seam.offset = -200;
        act(() => {
            result.current.scrollerEvents.onMomentumScrollEnd();
        });
        await settle();
        await setBar({ ...BAR, top: 320 });

        expect(seam.scrolls).toEqual([]);
    });
});

describe('what a newer place or the cook takes over', () => {
    it.each(['focus', 'target', 'start', 'nearest', 'arrival'] as const)(
        'ends a held `clear` at a newer %s',
        async (kind) => {
            const { ask, setBar } = await host(BAR);
            await ask({ kind: 'clear', field: fieldAt(300) });
            const field = fieldAt(100);
            const newer: Record<typeof kind, RevealRequest> = {
                focus: { kind: 'focus', field },
                target: { kind: 'target', field, onShown: () => undefined },
                start: { kind: 'start', field },
                nearest: { kind: 'nearest', field },
                arrival: { kind: 'arrival', field, above: 0 },
            };

            await ask(newer[kind]);
            seam.offset = 0;
            seam.scrolls.length = 0;
            await setBar({ ...BAR, top: 320 });

            expect(seam.scrolls).not.toContainEqual({ y: 340 - 308, animated: true });
        },
    );

    it('moves nothing under the cook`s finger', async () => {
        const { ask, result } = await host(BAR);
        await ask({ kind: 'clear', field: fieldAt(300) });

        act(() => {
            result.current.scrollerEvents.onScrollBeginDrag();
        });
        seam.offset = -200;
        act(() => {
            result.current.onContentSizeChange(400, 2100);
        });
        await settle();

        expect(seam.scrolls).toEqual([]);
    });

    it('leaves a field that the cook put under the message when the area shrinks (#793)', async () => {
        const { ask, result } = await host(BAR);
        await ask({ kind: 'focus', field: fieldAt(500) });
        seam.offset = -40;
        act(() => {
            result.current.scrollerEvents.onScrollBeginDrag();
        });
        act(() => {
            result.current.scrollerEvents.onScrollEndDrag();
        });
        await settle();
        seam.scrolls.length = 0;

        act(() => {
            result.current.onViewportLayout(layout(HEIGHT - 10));
        });
        await settle();

        expect(seam.scrolls).toEqual([]);
    });

    it('still reveals a field when the message comes after the cook`s scroll', async () => {
        const { ask, setBar, result } = await host(null);
        await ask({ kind: 'focus', field: fieldAt(500) });
        act(() => {
            result.current.scrollerEvents.onScrollBeginDrag();
        });
        act(() => {
            result.current.scrollerEvents.onScrollEndDrag();
        });

        await setBar(BAR);

        expect(seam.scrolls).toHaveLength(1);
    });

    it('writes nothing for a bar that left while the scroll`s end was measured', async () => {
        const { ask, setBar, result } = await host(BAR);
        await ask({ kind: 'focus', field: fieldAt(300) });
        seam.offset = -200;
        const held: (() => void)[] = [];
        seam.held = held;
        act(() => {
            result.current.scrollerEvents.onMomentumScrollEnd();
        });
        await setBar(null);
        seam.held = null;
        held.forEach((resolve) => {
            resolve();
        });
        await settle();
        seam.scrolls.length = 0;

        await setBar(BAR);

        expect(seam.scrolls).toHaveLength(1);
    });
});

describe('a look while the cook scrolls', () => {
    /** A held `clear` at 300, in sight, and a scroll that can move it. */
    async function held() {
        const rendered = await host(BAR);
        await rendered.ask({ kind: 'clear', field: fieldAt(300) });
        let height = 2000;

        return {
            ...rendered,
            report: async (offset: number): Promise<void> => {
                seam.offset = offset;
                height += 1;
                act(() => {
                    rendered.result.current.onContentSizeChange(400, height);
                });
                await settle();
            },
        };
    }

    it('neither moves nor records during one drag', async () => {
        const { result, report } = await held();
        act(() => {
            result.current.scrollerEvents.onScrollBeginDrag();
        });

        await report(-90);
        await report(-240);

        expect(seam.scrolls).toEqual([]);
    });

    it('waits through the coast that follows a drag', async () => {
        const { result, report } = await held();
        act(() => {
            result.current.scrollerEvents.onScrollBeginDrag();
        });
        seam.offset = -90;
        act(() => {
            result.current.scrollerEvents.onScrollEndDrag();
        });
        await settle();
        act(() => {
            result.current.scrollerEvents.onMomentumScrollBegin();
        });

        await report(-240);
        act(() => {
            result.current.scrollerEvents.onMomentumScrollEnd();
        });
        await settle();
        await report(-240);

        expect(seam.scrolls).toEqual([]);
    });

    it('ignores the momentum end of its own scroll while the finger is down', async () => {
        const { result, report } = await held();
        act(() => {
            result.current.scrollerEvents.onScrollBeginDrag();
        });
        act(() => {
            result.current.scrollerEvents.onMomentumScrollEnd();
        });

        await report(-90);
        await report(-240);

        expect(seam.scrolls).toEqual([]);
    });

    it('looks again once a different scroller replaced the one that never ended its drag', async () => {
        const { ask, setBar, result } = await host(null);
        await ask({ kind: 'clear', field: fieldAt(500) });
        act(() => {
            result.current.scrollerEvents.onScrollBeginDrag();
        });
        act(() => {
            result.current.endScroll();
        });

        await setBar(BAR);

        expect(seam.scrolls).toHaveLength(1);
    });

    // Android reports a momentum begin for our own scrolls too.
    it('does not take a momentum of its own scroll for a coast after the drag', async () => {
        const { ask, setBar, result } = await host(null);
        await ask({ kind: 'clear', field: fieldAt(500) });
        act(() => {
            result.current.scrollerEvents.onScrollBeginDrag();
        });
        act(() => {
            result.current.scrollerEvents.onScrollEndDrag();
        });
        await settle();
        await setBar(BAR);
        expect(seam.scrolls).toHaveLength(1);

        act(() => {
            result.current.scrollerEvents.onMomentumScrollBegin();
        });
        await setBar({ ...BAR, top: 300 });

        expect(seam.scrolls).toHaveLength(2);
    });

    // No momentum end follows the iPhone's status-bar tap, so the tap itself ends the scroll.
    it('looks at a new bar after the status-bar tap', async () => {
        const { ask, setBar, result } = await host(null);
        await ask({ kind: 'clear', field: fieldAt(500) });
        act(() => {
            result.current.scrollerEvents.onScrollToTop();
        });

        await setBar(BAR);

        expect(seam.scrolls).toHaveLength(1);
    });

    it('looks at a new bar once the coast has ended', async () => {
        const { ask, setBar, result } = await host(null);
        await ask({ kind: 'clear', field: fieldAt(500) });
        act(() => {
            result.current.scrollerEvents.onScrollBeginDrag();
            result.current.scrollerEvents.onScrollEndDrag();
            result.current.scrollerEvents.onMomentumScrollBegin();
            result.current.scrollerEvents.onMomentumScrollEnd();
        });
        await settle();

        await setBar(BAR);

        expect(seam.scrolls).toHaveLength(1);
    });

    it('moves nothing for a bar that comes during a drag, until the drag ends', async () => {
        const { ask, setBar, result } = await host(null);
        await ask({ kind: 'clear', field: fieldAt(500) });
        act(() => {
            result.current.scrollerEvents.onScrollBeginDrag();
        });

        await setBar(BAR);

        expect(seam.scrolls).toEqual([]);

        act(() => {
            result.current.scrollerEvents.onScrollEndDrag();
        });
        await settle();

        expect(seam.scrolls).toHaveLength(1);
    });
});

describe('a held focus that waited for room', () => {
    it('does not pull the page back to it for a new bar', async () => {
        const { ask, setBar, result } = await host(BAR);
        act(() => {
            result.current.onContentSizeChange(400, HEIGHT);
        });
        await ask({ kind: 'focus', field: fieldAt(520) });
        await setBar(null);
        // The page moved on with no scroll of the cook's, and the field is above the screen.
        seam.offset = -700;
        seam.scrolls.length = 0;

        await setBar({ ...BAR, top: 590 });

        expect(seam.scrolls).toEqual([]);
    });
});

describe('the cover of the bar, measured at each change of the bar and the height', () => {
    const drag = (result: Awaited<ReturnType<typeof host>>['result'], offset: number): void => {
        act(() => {
            result.current.scrollerEvents.onScrollBeginDrag();
        });
        seam.offset = offset;
        act(() => {
            result.current.scrollerEvents.onScrollEndDrag();
        });
    };

    it('shows a field the cook left under a bar that has since left, when the keyboard rises', async () => {
        const { ask, setBar, result } = await host(BAR);
        await ask({ kind: 'focus', field: fieldAt(500) });
        drag(result, -40);
        await settle();
        await setBar(null);
        seam.scrolls.length = 0;

        act(() => {
            result.current.onViewportLayout(layout(300));
        });
        await settle();

        expect(seam.scrolls).toHaveLength(1);
    });

    it('leaves a field the cook put under the bar after the keyboard closed over it', async () => {
        const { ask, result } = await host(BAR);
        seam.bottom = 300;
        act(() => {
            result.current.onViewportLayout(layout(300));
        });
        await settle();
        await ask({ kind: 'focus', field: fieldAt(260) });
        drag(result, -280);
        await settle();
        seam.bottom = HEIGHT;
        act(() => {
            result.current.onViewportLayout(layout(HEIGHT));
        });
        await settle();
        seam.scrolls.length = 0;

        act(() => {
            result.current.onViewportLayout(layout(HEIGHT - 10));
        });
        await settle();

        expect(seam.scrolls).toEqual([]);
    });

    it('moves nothing when a list closes over a field dragged under the bar', async () => {
        const { ask, setBar, result } = await host(null);
        const field = fieldAt(500);
        await ask({ kind: 'focus', field });
        const close = await ask({ kind: 'list', field, below: 600 });
        await setBar(BAR);
        drag(result, -40);
        await settle();
        seam.scrolls.length = 0;

        act(() => {
            close();
        });
        await settle();

        expect(seam.scrolls).toEqual([]);
    });
});

describe('a typed field when the message appears', () => {
    it('is moved above it', async () => {
        const { ask, setBar } = await host(null);

        await ask({ kind: 'focus', field: fieldAt(520) });
        await setBar(BAR);

        expect(seam.scrolls).toEqual([{ y: 560 + 8 - (500 - 12), animated: true }]);
    });
});

describe('a held control the scroller itself hides', () => {
    it('is moved when a shorter scroller ends above it, though it is still above the bar', async () => {
        const { ask, result } = await host(BAR);

        await ask({ kind: 'clear', field: fieldAt(300) });
        seam.bottom = 250;
        act(() => {
            result.current.onViewportLayout(layout(250));
        });
        await settle();

        expect(seam.scrolls).toEqual([{ y: 340 - 250, animated: true }]);
    });

    it('is not moved by content that only pushes it below the bar', async () => {
        const { ask, result } = await host(BAR);
        const field = fieldAt(300);

        await ask({ kind: 'clear', field });
        seam.fields.set(field, { y: 900, height: 40, left: 0 });
        act(() => {
            result.current.onContentSizeChange(400, 2600);
        });
        await settle();

        expect(seam.scrolls).toEqual([]);
    });

    it('moves a held field once, to the span with its end, when the keyboard rises under the bar', async () => {
        const { ask, result } = await host(BAR);
        const end = fieldAt(440);

        await ask({ kind: 'focus', field: fieldAt(300), end });
        seam.scrolls = [];
        seam.bottom = 450;
        act(() => {
            result.current.onViewportLayout(layout(450));
        });
        await settle();

        // The end's bottom (480) and the 8 gap, in the 450 the keyboard leaves.
        expect(seam.scrolls).toEqual([{ y: 38, animated: true }]);
    });

    it('does nothing for a request released while it is measured', async () => {
        const { ask } = await host(BAR);
        seam.held = [];

        const release = await ask({ kind: 'clear', field: fieldAt(520) });
        act(() => {
            release();
        });
        seam.held.forEach((answer) => {
            answer();
        });
        await settle();

        expect(seam.scrolls).toEqual([]);
    });
});

describe('the room a reveal needs', () => {
    it('stays asked for while a second held control needs none', async () => {
        const { ask, result } = await host(BAR);
        act(() => {
            result.current.onContentSizeChange(400, HEIGHT);
        });

        await ask({ kind: 'focus', field: fieldAt(520) });
        expect(result.current.needsRoom).toBe(true);
        // A real scroller stops at its content's end; this one has nothing below the fold to scroll to.
        seam.offset = 0;

        await ask({ kind: 'clear', field: fieldAt(100) });
        expect(result.current.needsRoom).toBe(true);
    });

    it('is asked for, and the scroll waits until the content holds it', async () => {
        const { ask, result } = await host(BAR);

        act(() => {
            result.current.onContentSizeChange(400, HEIGHT);
        });
        await ask({ kind: 'clear', field: fieldAt(520) });

        expect(result.current.needsRoom).toBe(true);
        expect(seam.scrolls).toEqual([]);

        act(() => {
            result.current.onContentSizeChange(400, HEIGHT + 88);
        });
        await settle();

        expect(seam.scrolls).toEqual([{ y: 72, animated: true }]);
    });

    it('takes content that is a fraction of a dp short as enough', async () => {
        const { ask, result } = await host(BAR);

        act(() => {
            result.current.onContentSizeChange(400, HEIGHT + 71.5);
        });
        await ask({ kind: 'clear', field: fieldAt(520) });

        expect(seam.scrolls).toEqual([{ y: 72, animated: true }]);
    });

    it('is given up when the cook scrolls while the control waits', async () => {
        const { ask, result } = await host(BAR);

        act(() => {
            result.current.onContentSizeChange(400, HEIGHT);
        });
        await ask({ kind: 'clear', field: fieldAt(520) });
        act(() => {
            result.current.scrollerEvents.onScrollBeginDrag();
        });
        seam.offset = -200;
        act(() => {
            result.current.scrollerEvents.onScrollEndDrag();
        });
        await settle();
        act(() => {
            result.current.onContentSizeChange(400, HEIGHT + 200);
        });
        await settle();

        expect(seam.scrolls).toEqual([]);
        expect(result.current.needsRoom).toBe(false);
    });
});

describe('two heights', () => {
    it('keeps a field the cook is in above the bar when the keyboard shortens the scroller', async () => {
        const { ask, result } = await host(BAR);

        await ask({ kind: 'focus', field: fieldAt(420) });
        act(() => {
            result.current.onViewportLayout(layout(590));
        });
        await settle();

        // The visible area is 590 less the 112 covered; the field's 460 bottom and the 8 gap already fit it.
        expect(seam.scrolls).toEqual([]);
    });

    it('lays out the list’s blank space from the real height, not the height less the cover', async () => {
        const { ask, result } = await host(BAR);

        await ask({ kind: 'list', field: fieldAt(1900), below: 152 });
        act(() => result.current.spacer?.onLayout(layout(0)));

        // The field's top goes 8 below the area's top (offset 1892); the space reaches from 0 to 1892 + 600.
        expect(result.current.spacer?.height).toBe(1892 + HEIGHT);
    });

    it('still shows a target when the bar covers the whole scroller', async () => {
        const onShown = vi.fn();
        const { ask } = await host({ top: 0, bottom: 600, left: 0, right: 400 });

        await ask({ kind: 'target', field: fieldAt(100), onShown });

        expect(onShown).toHaveBeenCalledOnce();
    });
});
