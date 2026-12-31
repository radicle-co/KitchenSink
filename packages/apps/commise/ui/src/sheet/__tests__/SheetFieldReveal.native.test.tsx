/**
 * Sheet (native) — a field inside the sheet is revealed in the sheet's own scroller (board D23, plan keyboardUpSheetR2
 * KTD-3). The sheet hosts the field reveal over its one scroll region: a `focus` request from a field in the body reaches
 * the host, which scrolls the field into the visible area. Before this, `Modal` provided `revealNothing` and the sheet
 * hosted nothing, so a focused field below the fold stayed there (WCAG 2.4.11).
 *
 * react-native-web has no native layout, so the field's measured place is scripted at the Adapter
 * (`measureField.native.ts`) and the scroll is recorded; the visible area is the scroll region's `onLayout`, served by
 * the recording `ResizeObserver` as in `SheetFooterPinning.native.test.tsx`.
 */
import { nearestAncestorHolding } from '../../testing/ancestorHolding.js';
import { present } from '../../testing/present.js';
import { reportResize } from '../../testing/resizeObserver.js';
import { act, cleanup, screen } from '@testing-library/react';
import { createElement, useContext, useEffect, type ComponentProps, type FC } from 'react';
import { Text, View, type ScrollView as ScrollViewType } from 'react-native';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FieldRevealContext, type RevealRequest, type RevealTarget } from '../../fieldReveal/fieldRevealContext.js';
import type { FieldMeasure } from '../../fieldReveal/measureField.native.js';
import { render } from '../../testing/tamaguiTesting.native.js';
import { Sheet } from '../Sheet.native.js';

const seam = vi.hoisted(() => ({
    measure: null as FieldMeasure | null,
    /** When set, a target is measured through its own `measureLayout`, as on a device, so the footer's end really reads or fails. */
    throughTargets: false,
    scrolls: [] as { readonly y: number; readonly animated: boolean }[],
}));

vi.mock('react-native', async (importOriginal) => {
    const actual = await importOriginal<typeof import('react-native')>();

    return {
        ...actual,
        ScrollView: (props: ComponentProps<typeof ScrollViewType>) =>
            createElement('div', { 'data-scroll-region': true }, createElement(actual.ScrollView, props)),
    };
});
vi.mock('react-native-safe-area-context', () => ({
    useSafeAreaInsets: () => ({ top: 24, right: 0, bottom: 16, left: 0 }),
}));
vi.mock('../../layout/useKeyboardShown.native.js', () => ({ useKeyboardShown: () => false }));
vi.mock('../../motion/useReduceMotion.native.js', () => ({ useReduceMotion: () => false }));
vi.mock('../../fieldReveal/measureField.native.js', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../fieldReveal/measureField.native.js')>()),
    measureField: (target: RevealTarget): Promise<FieldMeasure | null> =>
        seam.throughTargets
            ? new Promise((resolve) => {
                  target.measureLayout(
                      0,
                      (_x, y, _width, height) => {
                          resolve({ top: y, height, offset: 0 });
                      },
                      () => {
                          resolve(null);
                      },
                  );
              })
            : Promise.resolve(seam.measure),
    scrollContentTo: (_scroller: unknown, y: number, animated: boolean): void => {
        seam.scrolls.push({ y, animated });
    },
}));

beforeEach(() => {
    vi.useFakeTimers();
    seam.measure = null;
    seam.throughTargets = false;
    seam.scrolls = [];
});

afterEach(() => {
    cleanup();
    vi.useRealTimers();
});

const field: RevealTarget = { measureLayout: () => undefined };

/** A field that sends one request on mount, as `Input` sends a `focus` when it gains focus. */
const AskingField: FC<{ readonly request: RevealRequest }> = ({ request }) => {
    const reveal = useContext(FieldRevealContext);

    useEffect(() => reveal(request), [reveal, request]);

    return <Text>Website</Text>;
};

function renderSheet(request: RevealRequest, size: 'full' | 'content' = 'full'): void {
    render(
        <Sheet
            open
            onOpenChange={vi.fn()}
            title="Source"
            closeLabel="Close source"
            size={size}
            footer={<Text accessibilityRole="button">Confirm</Text>}
        >
            <View>
                <AskingField request={request} />
            </View>
        </Sheet>,
    );
}

const dialog = (): HTMLElement =>
    present(screen.getByRole('heading', { name: 'Source' }).closest<HTMLElement>('[role="dialog"]'), 'the sheet');
const scrollRegion = (): HTMLElement => present(dialog().querySelector('[data-scroll-region]'), 'the scroll region');
/** The scroll view's own node: its `onLayout` is the host's visible area. */
const scroller = (): HTMLElement => present(scrollRegion().querySelector<HTMLElement>(':scope > *'), 'the scroller');
const footer = (): HTMLElement => present(screen.getByRole('button', { name: 'Confirm' }).parentElement, 'the footer');

const topBlock = (): HTMLElement => {
    const row = nearestAncestorHolding(
        screen.getByRole('button', { name: 'Close source' }),
        screen.getByRole('heading', { name: 'Source' }),
        'the title',
    );

    return present(row.parentElement?.parentElement, 'the top block');
};

/** Report each node's height through the observer, then let react-native-web's deferred measurement and the host's checks run. */
async function layOut(heights: ReadonlyArray<readonly [HTMLElement, number]>): Promise<void> {
    for (const [node, height] of heights) {
        Object.defineProperty(node, 'offsetHeight', { value: height, configurable: true });
    }

    act(() => {
        reportResize();
    });
    await act(async () => {
        vi.runOnlyPendingTimers();
        await Promise.resolve();
    });
}

describe('Sheet (native) — it hosts the field reveal over its scroll region', () => {
    it('scrolls a focused field below the fold into the visible area', async () => {
        // The field's top sits 500 below the visible area's top, 47 tall; the visible area is 200.
        seam.measure = { top: 500, height: 47, offset: 0 };
        renderSheet({ kind: 'focus', field });
        await layOut([[scroller(), 200]]);

        // spanTarget: bottom 547 + the 8 dp gap, less the 200 visible = 355.
        expect(seam.scrolls).toEqual([{ y: 355, animated: true }]);
    });

    it('lays the reveal space after the unpinned footer, as the last thing in the scroller', async () => {
        // The field is in the visible area but its list does not fit below it: the host lays out the space.
        seam.measure = { top: 150, height: 47, offset: 0 };
        renderSheet({ kind: 'list', field, below: 200 });
        // 300 sheet, 64 pinned top, 92 footer: past half, so the footer scrolls with the content.
        await layOut([
            [dialog(), 300],
            [topBlock(), 64],
            [footer(), 92],
            [scroller(), 200],
        ]);

        const content = present(
            scroller().querySelector('[data-scroll-region] > div > div') ?? scroller().firstElementChild,
            'the content',
        );
        const last = present(content.lastElementChild, 'the last child of the scroller content');

        expect(last.getAttribute('aria-hidden')).toBe('true');
        expect(
            present(last.previousElementSibling, 'the child before the space').contains(
                screen.getByRole('button', { name: 'Confirm' }),
            ),
        ).toBe(true);
    });

    it('a list opening in a content-sized sheet does not make the footer flip back and forth', async () => {
        seam.measure = { top: 150, height: 47, offset: 0 };
        renderSheet({ kind: 'list', field, below: 200 }, 'content');
        await layOut([
            [dialog(), 300],
            [topBlock(), 64],
            [footer(), 92],
            [scroller(), 200],
        ]);
        const footerInScroller = (): boolean =>
            scrollRegion().contains(screen.getByRole('button', { name: 'Confirm' }));

        expect(footerInScroller()).toBe(true);

        // The keyboard holds the sheet at its limit, so the space the host lays out grows the content and not the frame:
        // the same heights are reported again and the footer stays where it is.
        await layOut([
            [dialog(), 300],
            [topBlock(), 64],
            [footer(), 92],
            [scroller(), 200],
        ]);

        expect(footerInScroller()).toBe(true);
    });

    it('a named field is told it was shown after the visible area is laid out and the field measured, not at once', async () => {
        seam.measure = { top: 20, height: 47, offset: 0 };
        const onShown = vi.fn();
        renderSheet({ kind: 'target', field, onShown });

        // The modal's boundary answered a target at once; the sheet's host waits for the layout and the measure.
        expect(onShown).not.toHaveBeenCalled();

        await layOut([[scroller(), 400]]);

        expect(onShown).toHaveBeenCalledTimes(1);
    });

    it('the device order: focus while pinned, the footer unpins, the area grows, then the field and Confirm show together', async () => {
        seam.throughTargets = true;
        // The field sits 300 below the top of the visible area, 47 tall.
        const placed: RevealTarget = {
            measureLayout: (_view, onSuccess) => {
                onSuccess(0, 300, 0, 47);
            },
        };
        renderSheet({ kind: 'focus', field: placed });
        // Pinned: 56 + 92 is under half of 600. The keyboard leaves 231 for the scroller: the field alone scrolls.
        await layOut([
            [dialog(), 600],
            [topBlock(), 56],
            [footer(), 92],
            [scroller(), 231],
        ]);
        expect(seam.scrolls).toEqual([{ y: 124, animated: true }]);

        // The footer unpins (61 + 185 is past half of 477): it moves into the scroller, below the field, and a new node.
        await layOut([
            [dialog(), 477],
            [topBlock(), 61],
            [footer(), 185],
        ]);
        Object.defineProperty(footer(), 'offsetTop', { value: 350, configurable: true });
        // The scroller grows to 416: the field and the footer's bottom (535) fit together, so both are shown.
        await layOut([
            [footer(), 185],
            [scroller(), 416],
        ]);
        // react-native-web answers a measure on a timer.
        await act(async () => {
            vi.runOnlyPendingTimers();
            await Promise.resolve();
        });

        expect(seam.scrolls.at(-1)).toEqual({ y: 127, animated: true });
    });
});
