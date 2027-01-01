/**
 * The native ScrollHost and the snackbar (plan 0014 U3): the scroller's end takes the room the bar covers, keeps it
 * while it is on screen, and the host answers field reveals only while its scroller has an end.
 *
 * Mutation lens: give a scroller that ends above the bar the bar's whole block, drop the room when the bar leaves, or
 * answer a reveal with no `ScrollEnd`, and a row fails.
 */
import { act, cleanup } from '@testing-library/react';
import { useContext, useEffect, type JSX } from 'react';
import type { LayoutChangeEvent } from 'react-native';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { coverOf, type CoverRect } from '../../snackbar/snackbarCover.js';

/** Where the simulated scroller ends in the window. */
const seam = vi.hoisted(() => ({ bottom: 600, control: 495, offset: 0 }));

vi.mock('../../fieldReveal/measureField.native.js', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../fieldReveal/measureField.native.js')>()),
    measureScrollerFrame: () => Promise.resolve({ top: 0, bottom: seam.bottom, left: 0, right: 400 }),
    measureCover: (_scroller: object, bar: CoverRect | null) => Promise.resolve(coverOf(seam.bottom, bar)),
    // The page's last control, which ends inside the clearance above the message.
    measureInScroller: () => {
        const bottom = seam.control - seam.offset;

        return Promise.resolve({
            top: bottom - 40,
            height: 40,
            offset: seam.offset,
            rect: { top: bottom - 40, bottom, left: 0, right: 100 },
        });
    },
}));
const { onCookScroll, onScrollSettled, onDragEnd, onMomentumBegin, endScroll } = vi.hoisted(() => ({
    onCookScroll: vi.fn(),
    onScrollSettled: vi.fn(),
    onDragEnd: vi.fn(),
    onMomentumBegin: vi.fn(),
    endScroll: vi.fn(),
}));

// The real reveal host, with its cook-scroll handler recorded.
vi.mock('../../fieldReveal/useFieldRevealHost.native.js', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../../fieldReveal/useFieldRevealHost.native.js')>();

    return {
        ...actual,
        useFieldRevealHost: (ref: Parameters<typeof actual.useFieldRevealHost>[0]) => ({
            ...actual.useFieldRevealHost(ref),
            onCookScroll,
            onScrollSettled,
            onDragEnd,
            onMomentumBegin,
            endScroll,
        }),
    };
});
vi.mock('../../motion/useReduceMotion.native.js', () => ({ useReduceMotion: () => false }));

import { FieldRevealContext, type FieldRevealer } from '../../fieldReveal/fieldRevealContext.js';
import { render } from '../../testing/tamaguiTesting.native.js';
import { SnackbarBarContext } from '../../snackbar/snackbarBarContext.js';
import type { ScrollBind } from '../props.js';
import { ScrollCoverContext } from '../scrollCoverContext.js';
import { ScrollEnd } from '../ScrollEnd.native.js';
import { ScrollHost } from '../ScrollHost.native.js';

const BAR: CoverRect = { top: 500, bottom: 560, left: 0, right: 400 };
const scroller = { scrollTo: vi.fn(), getNativeScrollRef: () => null };

afterEach(() => {
    cleanup();
    seam.bottom = 600;
    seam.control = 495;
    seam.offset = 0;
    delete seen.onRoom;
});

const seen: {
    bind?: ScrollBind;
    room?: number;
    revealer?: FieldRevealer;
    onRoom?: (room: number) => void;
    renders: number;
} = { renders: 0 };

function Probe(): JSX.Element {
    const cover = useContext(ScrollCoverContext);
    const revealer = useContext(FieldRevealContext);

    useEffect(() => {
        seen.room = cover?.room;
        seen.revealer = revealer;
        seen.renders += 1;
        seen.onRoom?.(cover?.room ?? 0);
    });

    return <></>;
}

const above = vi.fn<FieldRevealer>(() => () => undefined);

const tree = (bar: CoverRect | null, end: boolean): JSX.Element => (
    <SnackbarBarContext.Provider value={bar}>
        <FieldRevealContext.Provider value={above}>
            <ScrollHost>
                {(bind) => {
                    seen.bind = bind;

                    return (
                        <>
                            <Probe />
                            {end ? <ScrollEnd /> : null}
                        </>
                    );
                }}
            </ScrollHost>
        </FieldRevealContext.Provider>
    </SnackbarBarContext.Provider>
);

const flush = async (): Promise<void> => {
    await act(async () => {
        await Promise.resolve();
    });
};

/** Attach the scroller and report its layout and content. */
async function layOut(height: number, content: number): Promise<void> {
    act(() => {
        seen.bind?.ref(scroller);
    });
    act(() => {
        seen.bind?.onLayout({ nativeEvent: { layout: { x: 0, y: 0, width: 400, height } } } as LayoutChangeEvent);
        seen.bind?.onContentSizeChange(400, content);
    });
    await flush();
}

const scrollTo = async (y: number): Promise<void> => {
    act(() => {
        seen.bind?.onScroll({
            nativeEvent: {
                contentOffset: { y },
                layoutMeasurement: { height: 600 },
                contentSize: { height: 1000 },
            },
        });
    });
    await flush();
};

describe('ScrollHost (native): the room for the snackbar', () => {
    it('is what the bar covers of the scroller, only while it covers the content', async () => {
        render(tree(BAR, true));
        await layOut(600, 1000);

        expect(seen.room).toBe(112);
    });

    it('is nothing for a page that ends above the bar', async () => {
        render(tree(BAR, true));
        await layOut(600, 300);

        expect(seen.room).toBe(0);
    });

    it('is nothing when the scroller ends above the bar', async () => {
        seam.bottom = 400;
        render(tree(BAR, true));
        await layOut(400, 1000);

        expect(seen.room).toBe(0);
    });

    it('stays after the bar leaves while it is on screen, and goes once it is not', async () => {
        const { rerender } = render(tree(BAR, true));
        await layOut(600, 1000);
        act(() => {
            seen.bind?.onContentSizeChange(400, 1112);
        });
        await scrollTo(512);

        rerender(tree(null, true));
        await flush();

        expect(seen.room).toBe(112);

        await scrollTo(100);

        expect(seen.room).toBe(0);
    });

    it('does not count the room as content when the size report lands as soon as the room is drawn', async () => {
        // A child's effect runs before the host's passive effects, as a native size event can.
        seen.onRoom = (room) => {
            if (room === 112) {
                delete seen.onRoom;
                seen.bind?.onContentSizeChange(400, 632);
            }
        };

        const { rerender } = render(tree(BAR, true));
        await layOut(600, 520);

        rerender(tree(null, true));
        await flush();

        // 520 of content leaves 80 of the room on screen, which is kept.
        expect(seen.room).toBe(80);
    });
});

describe('ScrollHost (native): a control that waits for room', () => {
    it('is given it on a page that ends just above the message', async () => {
        render(tree(BAR, true));
        await layOut(600, 495);

        expect(seen.room).toBe(0);

        act(() => {
            seen.revealer?.({ kind: 'clear', field: { measureLayout: () => undefined } });
        });
        await flush();
        await flush();

        expect(seen.room).toBe(112);
    });
});

describe('ScrollHost (native): the room and the scroll', () => {
    it.each([495, 540])(
        'keeps the room while the message shows, for content ending at %d, as the size and offset come back in steps',
        async (content) => {
            seam.control = content;
            // The bar takes 112 of the scroller: the room, and the content must scroll to 12 above the bar.
            const end = content - (BAR.top - 12);
            scroller.scrollTo.mockClear();
            render(tree(BAR, true));
            await layOut(600, content);
            act(() => {
                seen.revealer?.({ kind: 'clear', field: { measureLayout: () => undefined } });
            });
            await flush();
            await flush();

            act(() => {
                seen.bind?.onContentSizeChange(400, content + 112);
            });
            await flush();
            await flush();

            // The last-but-one step is past the point where the bar stops covering the content, short of the end.
            for (const offset of [2, end - 4, end]) {
                seam.offset = offset;
                await scrollTo(offset);

                expect(seen.room).toBe(112);
            }

            act(() => {
                seen.bind?.onMomentumScrollEnd();
            });
            await flush();

            expect(seen.room).toBe(112);
            expect(scroller.scrollTo).toHaveBeenCalledTimes(1);
        },
    );

    it('draws nothing again for a new content size while no message shows', async () => {
        render(tree(null, true));
        await layOut(600, 1000);
        const before = seen.renders;

        for (const height of [1100, 1200, 1300]) {
            act(() => {
                seen.bind?.onContentSizeChange(400, height);
            });
        }

        await flush();

        expect(seen.renders).toBe(before);
    });

    it('starts a different scroller at the top', async () => {
        const { rerender } = render(tree(null, true));
        await layOut(600, 4000);
        await scrollTo(3000);
        endScroll.mockClear();
        act(() => {
            seen.bind?.ref({ ...scroller });
        });
        // A drag that the old scroller never ended does not silence the new one.
        expect(endScroll).toHaveBeenCalledOnce();

        rerender(tree(BAR, true));
        act(() => {
            seen.bind?.onContentSizeChange(400, 520);
        });
        await flush();

        expect(seen.room).toBe(112);
    });
});

describe('ScrollHost (native): field reveals', () => {
    it('leaves them to the revealer above while its scroller has no end', () => {
        above.mockClear();
        render(tree(null, false));
        const request = { kind: 'clear', field: { measureLayout: () => undefined } } as const;

        act(() => {
            seen.revealer?.(request);
        });

        expect(above).toHaveBeenCalledExactlyOnceWith(request);
    });

    it('answers them itself once it has one', () => {
        above.mockClear();
        render(tree(null, true));

        act(() => {
            seen.revealer?.({ kind: 'clear', field: { measureLayout: () => undefined } });
        });

        expect(above).not.toHaveBeenCalled();
    });
});

describe('ScrollHost (native): the reveal host is over the attached scroller', () => {
    it('measures a named field against the scroller that mounted after the first render', async () => {
        const getNativeScrollRef = vi.fn(() => null);
        render(tree(null, true));
        const measurable = { scrollTo: () => undefined, getNativeScrollRef };

        act(() => {
            seen.bind?.ref(measurable);
        });
        act(() => {
            seen.bind?.onLayout({ nativeEvent: { layout: { y: 0, height: 600 } } });
        });

        act(() => {
            seen.revealer?.({ kind: 'target', field: { measureLayout: () => undefined }, onShown: () => undefined });
        });
        await flush();

        expect(getNativeScrollRef).toHaveBeenCalled();
    });
});

describe('ScrollHost (native): the cook`s own scroll (#793)', () => {
    it.each(['onScrollBeginDrag', 'onScrollToTop'] as const)('tells the reveal host: %s', (event) => {
        onCookScroll.mockClear();
        render(tree(null, true));

        act(() => {
            seen.bind?.[event]?.();
        });

        expect(onCookScroll).toHaveBeenCalledOnce();
    });
});

describe('ScrollHost (native): the end of the cook`s scroll', () => {
    // The status-bar tap reports after its scroll, and no momentum end follows it: it ends as a drag does.
    it.each([
        ['onScrollEndDrag', onDragEnd],
        ['onScrollToTop', onDragEnd],
        ['onMomentumScrollBegin', onMomentumBegin],
        ['onMomentumScrollEnd', onScrollSettled],
    ] as const)('reaches the reveal host: %s', (event, reached) => {
        reached.mockClear();
        render(tree(null, true));

        act(() => {
            seen.bind?.[event]?.();
        });

        expect(reached).toHaveBeenCalledOnce();
    });
});
