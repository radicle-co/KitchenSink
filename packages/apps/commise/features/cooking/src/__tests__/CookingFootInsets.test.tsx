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

        expect(observed.map((node) => node.getAttribute('data-generation'))).toEqual(['1', '2']);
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
