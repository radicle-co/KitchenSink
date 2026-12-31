/**
 * The field reveal's Adapter over React Native's layout (`docs/design/rowEditorOpenDecisions.md` E1, "As built"): it
 * measures the field against the native scroll view, and scrolls the content.
 *
 * The Fabric fact the Adapter exists for: `measureLayout` against the scroll view does not subtract the scroll offset,
 * so it answers the field's place in the CONTENT, and the Adapter reads the offset itself. react-native-web has no
 * Fabric, so the field below answers as Fabric does (its content place, whatever the offset), and the scroll view's
 * offset is set on the node. The scroll view is a real host node from a rendered `View`, so it is a `HostInstance`.
 */
import { cleanup, render } from '@testing-library/react';
import { createRef } from 'react';
import { View, type HostInstance, type MeasureLayoutOnSuccessCallback, type ScrollView } from 'react-native';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { RevealTarget } from '../fieldRevealContext.js';
import {
    measureCover,
    measureField,
    measureInScroller,
    scrollContentTo,
    type RevealScroller,
} from '../measureField.native.js';

afterEach(cleanup);

/** E1's observed field: it sits 877 dp down the content and is 126 dp tall. */
const FIELD_Y = 877;
const FIELD_HEIGHT = 126;

/** A mounted scroll view node, scrolled by `offset`. */
function scrollViewAt(offset: number): View {
    const ref = createRef<View>();

    render(<View ref={ref} />);

    if (ref.current === null) {
        throw new Error('The scroll view did not mount.');
    }

    Object.defineProperty(ref.current, 'scrollTop', { configurable: true, get: () => offset });

    return ref.current;
}

/** A field that answers as Fabric does: its place in the content, never less the offset. */
function fabricField(): { readonly field: RevealTarget; readonly measuredAgainst: (HostInstance | number)[] } {
    const measuredAgainst: (HostInstance | number)[] = [];
    const field: RevealTarget = {
        measureLayout: (relativeTo: HostInstance | number, onSuccess: MeasureLayoutOnSuccessCallback) => {
            measuredAgainst.push(relativeTo);
            onSuccess(0, FIELD_Y, 360, FIELD_HEIGHT);
        },
    };

    return { field, measuredAgainst };
}

const scrollerOver = (node: View | null): RevealScroller & Pick<ScrollView, 'scrollTo'> => ({
    getNativeScrollRef: () => node,
    scrollTo: vi.fn<ScrollView['scrollTo']>(),
});

describe('measureField — the field measured against the native scroll view (E1)', () => {
    it.each([0, 120, 640])(
        'at a scroll offset of %i dp, the field’s top in the visible area is its content place less that offset',
        async (offset) => {
            const { field } = fabricField();

            const measure = await measureField(field, scrollerOver(scrollViewAt(offset)));

            expect(measure).toEqual({ top: FIELD_Y - offset, height: FIELD_HEIGHT, offset });
        },
    );

    it('reads the offset when the measure answers, not when it asks: the scroll may move in between', async () => {
        const node = scrollViewAt(0);
        const field: RevealTarget = {
            measureLayout: (_relativeTo: HostInstance | number, onSuccess: MeasureLayoutOnSuccessCallback) => {
                Object.defineProperty(node, 'scrollTop', { configurable: true, get: () => 500 });
                onSuccess(0, FIELD_Y, 360, FIELD_HEIGHT);
            },
        };

        const measure = await measureField(field, scrollerOver(node));

        expect(measure).toEqual({ top: FIELD_Y - 500, height: FIELD_HEIGHT, offset: 500 });
    });

    it('measures against the node the scroller names as its native scroll view, once', async () => {
        const { field, measuredAgainst } = fabricField();
        const node = scrollViewAt(0);

        await measureField(field, scrollerOver(node));

        expect(measuredAgainst).toHaveLength(1);
        expect(measuredAgainst[0]).toBe(node);
    });

    it('answers null, and measures nothing, when the scroll view is not mounted', async () => {
        const { field, measuredAgainst } = fabricField();

        await expect(measureField(field, scrollerOver(null))).resolves.toBeNull();
        expect(measuredAgainst).toEqual([]);
    });

    it('answers null when the measure fails', async () => {
        const field: RevealTarget = {
            measureLayout: (_relativeTo: HostInstance | number, _onSuccess, onFail?: () => void) => {
                onFail?.();
            },
        };

        await expect(measureField(field, scrollerOver(scrollViewAt(120)))).resolves.toBeNull();
    });
});

describe('scrollContentTo — the one write (E1)', () => {
    it.each([true, false])('scrolls the content to the offset, animated: %s', (animated) => {
        const scroller = scrollerOver(scrollViewAt(0));

        scrollContentTo(scroller, 412, animated);

        expect(scroller.scrollTo).toHaveBeenCalledExactlyOnceWith({ y: 412, animated });
    });
});

/** A node whose frame in the window is stated. */
function framed(node: View, y: number, height: number): View {
    return Object.assign(node, {
        measureInWindow: (answer: (x: number, y: number, width: number, height: number) => void) => {
            answer(16, y, 360, height);
        },
    });
}

/** A list's handle: it moves by offset, and its native scroll ref is the `ScrollView` COMPONENT around the node. */
const listOver = (node: View, scrollToOffset = vi.fn()): RevealScroller => ({
    getNativeScrollRef: () => ({ getNativeScrollRef: () => node }),
    scrollToOffset,
});

describe('a list scroller (FlashList 2.3: its native scroll ref is a ScrollView, one level above the node)', () => {
    it('measures against the node under the ScrollView', async () => {
        const { field, measuredAgainst } = fabricField();
        const node = scrollViewAt(120);

        const measure = await measureField(field, listOver(node));

        expect(measuredAgainst).toEqual([node]);
        expect(measure).toEqual({ top: FIELD_Y - 120, height: FIELD_HEIGHT, offset: 120 });
    });

    it('scrolls by offset', () => {
        const scrollToOffset = vi.fn();

        scrollContentTo(listOver(scrollViewAt(0), scrollToOffset), 40, false);

        expect(scrollToOffset).toHaveBeenCalledExactlyOnceWith({ offset: 40, animated: false });
    });
});

describe('the bar over a scroller', () => {
    it('places a field in the window: the scroller’s origin, plus its content place less the offset', async () => {
        const { field } = fabricField();
        const node = framed(scrollViewAt(600), 100, 500);

        await expect(measureInScroller(field, scrollerOver(node))).resolves.toEqual({
            rect: { top: 377, bottom: 503, left: 16, right: 376 },
            top: FIELD_Y - 600,
            height: FIELD_HEIGHT,
            offset: 600,
        });
    });

    it('covers the scroller from the clearance above the bar to the scroller’s bottom, and nothing with no bar', async () => {
        const node = framed(scrollViewAt(0), 100, 500);
        const bar = { top: 560, bottom: 620, left: 16, right: 366 };

        await expect(measureCover(scrollerOver(node), bar)).resolves.toBe(52);
        await expect(measureCover(scrollerOver(node), null)).resolves.toBe(0);
    });
});
