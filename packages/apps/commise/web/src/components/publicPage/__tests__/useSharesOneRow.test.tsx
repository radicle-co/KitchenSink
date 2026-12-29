// @vitest-environment jsdom
/**
 * Whether the header's logo and links stand side by side (003A-DATASOURCES2), read from their boxes, so large text,
 * zoom, a narrow window and long words are one rule.
 */
import { stubBoundingRects } from '@commise/ui/testing/bounding-rects';
import { reportResizeOf, resizeObserver } from '@commise/ui/testing/resize-observer';
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { useSharesOneRow } from '../useSharesOneRow';

let restore: (() => void) | undefined;

afterEach(() => {
    cleanup();
    restore?.();
    document.body.replaceChildren();
});

describe('useSharesOneRow', () => {
    it('follows the boxes: side by side, one above the other, and back', () => {
        const capsule = document.createElement('header');
        const logo = document.createElement('a');
        const links = document.createElement('div');
        let linksTop = 10;

        document.body.append(capsule, logo, links);
        restore = stubBoundingRects((element) => {
            if (element === logo) {
                return { width: 100, height: 40, top: 10 };
            }

            return element === links ? { width: 100, height: 40, top: linksTop } : undefined;
        });

        const { result, unmount } = renderHook(() =>
            useSharesOneRow({ current: capsule }, { current: logo }, { current: links }),
        );

        expect(result.current).toBe(true);

        act(() => {
            reportResizeOf([capsule]);
        });
        expect(result.current).toBe(true);

        linksTop = 50;
        act(() => {
            reportResizeOf([capsule]);
        });
        expect(result.current).toBe(false);

        linksTop = 10;
        act(() => {
            reportResizeOf([links]);
        });
        expect(result.current).toBe(true);

        // The line between the two is the middle of the first part, which stands from 10 to 50.
        for (const [top, sideBySide] of [
            [31, false],
            [29, true],
        ] as const) {
            linksTop = top;
            act(() => {
                reportResizeOf([links]);
            });
            expect(result.current, `links at ${String(top)}`).toBe(sideBySide);
        }

        unmount();
        expect(resizeObserver.observed.size).toBe(0);
    });
});
