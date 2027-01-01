/**
 * The web cooking foot as the snackbar host sees it: the room under the foot's top edge is kept clear, and the host is
 * told when the foot changes size. Run over a registry that records the entry, and a foot whose rectangle the test sets.
 * Mutation lens: an inset read from the foot's height instead of its top edge, a missing foot that still reserves room,
 * and a watch that never subscribes each fail a row here.
 */
import { PopupInsetsRegistryContext, type PopupInsetsEntry } from '@commise/ui/popup-insets';
import { cleanup, render } from '@testing-library/react';
import type { FC } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { COOKING_FOOT_ID, CookingFootInsets, footInsetsOf, useFootRef } from '../CookingFootInsets.js';
import { useSlotRef } from '../useSlotRef.js';

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
});

describe('footInsetsOf', () => {
    it('keeps clear from the foot’s top edge to the bottom of the viewport', () => {
        expect(footInsetsOf({ footTop: 640, viewportHeight: 800 })).toEqual({ top: 0, bottom: 160 });
    });

    it('keeps nothing clear when there is no foot, or it is below the viewport', () => {
        expect(footInsetsOf({ footTop: undefined, viewportHeight: 800 })).toEqual({ top: 0, bottom: 0 });
        expect(footInsetsOf({ footTop: 900, viewportHeight: 800 })).toEqual({ top: 0, bottom: 0 });
    });
});

/** A foot that holds the provider's callback ref, as the frame does; a new `generation` is a new node. */
const Foot: FC<{ readonly generation: number }> = ({ generation }) => (
    <div key={generation} ref={useFootRef()} id={COOKING_FOOT_ID} data-generation={generation} />
);

describe('CookingFootInsets', () => {
    // The step and Done draw the frame in different trees, so the foot node is replaced while the provider stays.
    it('follows the foot to its new node when the frame remounts it', () => {
        const observed: Element[] = [];
        const disconnects: ReturnType<typeof vi.fn>[] = [];

        vi.stubGlobal(
            'ResizeObserver',
            class {
                disconnect = vi.fn();
                constructor() {
                    disconnects.push(this.disconnect);
                }
                observe = (node: Element) => observed.push(node);
            },
        );
        // Starts the watch at register and stops it at unregister, as the host's placement registry does.
        const registry = {
            register: (entry: PopupInsetsEntry) => entry.watch?.(() => undefined) ?? (() => undefined),
        };
        const tree = (generation: number) => (
            <PopupInsetsRegistryContext value={registry}>
                <CookingFootInsets>
                    <Foot generation={generation} />
                </CookingFootInsets>
            </PopupInsetsRegistryContext>
        );
        const { rerender } = render(tree(1));

        rerender(tree(2));

        // The watch also observes the root element (a viewport resize), so only the foot nodes are compared here.
        expect(
            observed.filter((node) => node.id === COOKING_FOOT_ID).map((node) => node.getAttribute('data-generation')),
        ).toEqual(['1', '2']);
        expect(disconnects[0]).toHaveBeenCalled();
    });

    function setup(): PopupInsetsEntry[] {
        const live: PopupInsetsEntry[] = [];
        const registry = {
            register: (entry: PopupInsetsEntry) => {
                live.push(entry);

                return () => undefined;
            },
        };

        render(
            <PopupInsetsRegistryContext value={registry}>
                <CookingFootInsets>
                    <Foot generation={1} />
                </CookingFootInsets>
            </PopupInsetsRegistryContext>,
        );

        return live;
    }

    it('registers a reader of the foot’s top edge', () => {
        const live = setup();
        const foot = document.getElementById(COOKING_FOOT_ID);

        vi.spyOn(foot ?? document.body, 'getBoundingClientRect').mockReturnValue(DOMRect.fromRect({ y: 700 }));

        vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(800);

        expect(live.at(-1)?.read().bottom).toBe(100);
    });

    it('registers a watch on the foot, which tells the host when it changes size', () => {
        const observe = vi.fn();
        const disconnect = vi.fn();

        vi.stubGlobal(
            'ResizeObserver',
            class {
                observe = observe;
                disconnect = disconnect;
            },
        );
        const live = setup();
        const stop = live.at(-1)?.watch?.(() => undefined);

        expect(observe).toHaveBeenCalledWith(document.getElementById(COOKING_FOOT_ID), { box: 'border-box' });

        stop?.();

        expect(disconnect).toHaveBeenCalled();
    });
});

/** The ingredients slot's probe, which the frame wraps around the column element; `null` draws no slot. */
const Slot: FC<{ readonly generation: number }> = ({ generation }) => (
    <div key={generation} ref={useSlotRef()} data-testid="slot" data-generation={generation} />
);

const FOOT_RECT = DOMRect.fromRect({ x: 450, y: 700, width: 680, height: 100 });

/**
 * The cooking frame as the snackbar host sees its column: one entry registered, the foot and the slot measured by
 * rectangles the test sets (jsdom lays nothing out), the viewport and the root font size stubbed.
 */
function mountColumn({
    slotWidth,
    viewportWidth = 1280,
    remPx = 16,
    withSlot = true,
    withFoot = true,
}: {
    readonly slotWidth?: number;
    readonly viewportWidth?: number;
    readonly remPx?: number;
    readonly withSlot?: boolean;
    readonly withFoot?: boolean;
}) {
    const live: PopupInsetsEntry[] = [];
    const registrations = vi.fn();
    const registry = {
        register: (entry: PopupInsetsEntry) => {
            live.push(entry);
            registrations();

            return () => undefined;
        },
    };

    vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(viewportWidth);
    document.documentElement.style.fontSize = `${String(remPx)}px`;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
        if (this.id === COOKING_FOOT_ID) {
            return FOOT_RECT;
        }

        return this.dataset['testid'] === 'slot'
            ? DOMRect.fromRect({ x: FOOT_RECT.right, width: slotWidth ?? 0 })
            : DOMRect.fromRect({});
    });
    const tree = (generation: number, slot: boolean) => (
        <PopupInsetsRegistryContext value={registry}>
            <CookingFootInsets>
                {withFoot ? <Foot generation={1} /> : null}
                {slot ? <Slot generation={generation} /> : null}
            </CookingFootInsets>
        </PopupInsetsRegistryContext>
    );
    const view = render(tree(1, withSlot));

    return {
        live,
        registrations,
        rerender: (generation: number, slot = true) => {
            view.rerender(tree(generation, slot));
        },
        unmount: view.unmount,
    };
}

describe('CookingFootInsets column', () => {
    afterEach(() => {
        vi.restoreAllMocks();
        document.documentElement.style.fontSize = '';
    });

    it('states the band over the step column when the ingredients slot draws', () => {
        const { live } = mountColumn({ slotWidth: 300 });

        expect(live.at(-1)?.column?.()).toEqual({ left: 554, right: 254 });
    });

    it('scales the band with the root font size', () => {
        const { live } = mountColumn({ slotWidth: 300, remPx: 20, viewportWidth: 1700 });

        // 27.5rem at 20 px is 550, inside the 680 foot's 20 px gutters: 450 + 340 - 275 - 20 = 495.
        expect(live.at(-1)?.column?.()).toEqual({ left: 495, right: 1700 - (790 + 275 + 20) });
    });

    it('states the whole viewport when no slot draws (Done, or a step with no ingredients)', () => {
        const { live } = mountColumn({ withSlot: false, viewportWidth: 1024 });

        expect(live.at(-1)?.column?.()).toEqual({ left: 0, right: 0 });
    });

    it('states the whole viewport when the slot is hidden by the band, whatever the viewport width', () => {
        const { live } = mountColumn({ slotWidth: 0, viewportWidth: 1024 });

        expect(live.at(-1)?.column?.()).toEqual({ left: 0, right: 0 });
    });

    it('watches nothing, and states the whole viewport, when there is no foot, even with a slot that has width', () => {
        // jsdom has no ResizeObserver, which alone would make the watch undefined.
        vi.stubGlobal(
            'ResizeObserver',
            class {
                observe = vi.fn();
                disconnect = vi.fn();
            },
        );
        const { live } = mountColumn({ withFoot: false, slotWidth: 300 });

        expect(live.at(-1)?.watch).toBeUndefined();
        expect(live.at(-1)?.column?.()).toEqual({ left: 0, right: 0 });
    });

    it('registers once across a re-render with the same nodes', () => {
        const { registrations, rerender } = mountColumn({ slotWidth: 300 });
        const before = registrations.mock.calls.length;

        rerender(1);

        expect(registrations.mock.calls).toHaveLength(before);
    });

    it('watches the foot, the slot and the root element, and follows a slot that is a new node', () => {
        const observed: Element[] = [];

        vi.stubGlobal(
            'ResizeObserver',
            class {
                disconnect = vi.fn();
                observe = (node: Element) => observed.push(node);
            },
        );
        const { live, rerender } = mountColumn({ slotWidth: 300 });
        const watch = live.at(-1)?.watch;

        watch?.(() => undefined);

        expect(observed).toContain(document.documentElement);
        expect(observed.map((node) => node.id || node.getAttribute('data-testid'))).toEqual(
            expect.arrayContaining([COOKING_FOOT_ID, 'slot']),
        );

        rerender(2);
        observed.length = 0;
        live.at(-1)?.watch?.(() => undefined);

        expect(observed.map((node) => node.getAttribute('data-generation'))).toContain('2');
    });

    it('re-registers when the slot vanishes, so the host reads the whole viewport', () => {
        const { live, rerender } = mountColumn({ slotWidth: 300 });
        const before = live.length;

        rerender(1, false);

        expect(live.length).toBeGreaterThan(before);
        expect(live.at(-1)?.column?.()).toEqual({ left: 0, right: 0 });
    });

    it('stops observing when the entry withdraws, so a resize after unmount re-places nothing', () => {
        const disconnect = vi.fn();
        const onChange = vi.fn();
        let callback: () => void = () => undefined;

        vi.stubGlobal(
            'ResizeObserver',
            class {
                constructor(cb: () => void) {
                    callback = cb;
                }
                disconnect = () => {
                    disconnect();
                    callback = () => undefined;
                };
                observe = () => undefined;
            },
        );
        const { live, unmount } = mountColumn({ slotWidth: 300 });
        const stop = live.at(-1)?.watch?.(onChange);

        callback();
        expect(onChange).toHaveBeenCalledTimes(1);

        stop?.();
        unmount();
        callback();

        expect(disconnect).toHaveBeenCalled();
        expect(onChange).toHaveBeenCalledTimes(1);
    });
});
