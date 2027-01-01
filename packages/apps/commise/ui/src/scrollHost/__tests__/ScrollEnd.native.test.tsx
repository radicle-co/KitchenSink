/**
 * What a scroller's end draws (plan 0014 U3): the field reveal's blank space at its height, then the snackbar's room at
 * its height, both hidden from screen readers; and nothing when neither is needed, so a container's `gap` moves no page.
 *
 * Mutation lens: draw a zero-height box, swap the two, or leave either readable.
 */
import { cleanup } from '@testing-library/react';
import type { JSX } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { render } from '../../testing/tamaguiTesting.native.js';
import { ScrollCoverContext, type ScrollCover } from '../scrollCoverContext.js';
import { ScrollEnd } from '../ScrollEnd.native.js';

afterEach(cleanup);

const tree = (cover: Partial<ScrollCover>): JSX.Element => (
    <ScrollCoverContext.Provider value={{ room: 0, spacer: null, join: () => () => undefined, ...cover }}>
        <div data-content>
            <ScrollEnd />
        </div>
    </ScrollCoverContext.Provider>
);

/** The boxes the end drew, in order. */
const drawn = (): HTMLElement[] => [...(document.querySelector('[data-content]')?.children ?? [])] as HTMLElement[];

describe('ScrollEnd (native)', () => {
    it('draws the reveal space, then the room, each at its height and hidden from screen readers', () => {
        render(tree({ room: 112, spacer: { height: 10, onLayout: vi.fn() } }));

        expect(drawn().map((box) => [box.getAttribute('aria-hidden'), getComputedStyle(box).height])).toEqual([
            ['true', '10px'],
            ['true', '112px'],
        ]);
    });

    it('draws nothing with no space and no room', () => {
        render(tree({}));

        expect(drawn()).toEqual([]);
    });
});
