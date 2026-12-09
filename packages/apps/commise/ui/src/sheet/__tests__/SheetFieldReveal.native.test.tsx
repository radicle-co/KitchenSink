/**
 * Sheet (native) — a field inside the sheet is revealed in the sheet's own scroller (board D23, plan keyboardUpSheetR2
 * KTD-3). The sheet hosts the field reveal over its one scroll region: a `focus` request from a field in the body reaches
 * the host, which scrolls the field into the visible area. Before this, `Modal` provided `revealNothing` and the sheet
 * hosted nothing, so a focused field below the fold stayed there (WCAG 2.4.11).
 *
 * react-native-web has no native layout, so the field's measured place is scripted at the Adapter
 * (`measureField.native.ts`) and the scroll is recorded; the visible area is the scroll region's `onLayout`.
 */
import { present } from '../../testing/present.js';
import { reportResize } from '../../testing/resizeObserver.js';
import { act, cleanup, screen } from '@testing-library/react';
import { createElement, useContext, useEffect, useRef, type ComponentProps, type FC } from 'react';
import { Text, View, type ScrollView as ScrollViewType } from 'react-native';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FieldRevealContext, type FieldRevealer, type RevealTarget } from '../../fieldReveal/fieldRevealContext.js';
import type { FieldMeasure } from '../../fieldReveal/measureField.native.js';
import { render } from '../../testing/tamaguiTesting.native.js';
import { Sheet } from '../Sheet.native.js';

const seam = vi.hoisted(() => ({
    measure: null as FieldMeasure | null,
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
vi.mock('../../fieldReveal/measureField.native.js', () => ({
    measureField: (): Promise<FieldMeasure | null> => Promise.resolve(seam.measure),
    scrollContentTo: (_scroller: unknown, y: number, animated: boolean): void => {
        seam.scrolls.push({ y, animated });
    },
}));

beforeEach(() => {
    vi.useFakeTimers();
    seam.measure = null;
    seam.scrolls = [];
});

afterEach(() => {
    cleanup();
    vi.useRealTimers();
});

const field: RevealTarget = { measureLayout: () => undefined };

/** What the field inside the sheet is handed: the revealer in force there. */
const seen: { revealer: FieldRevealer | undefined } = { revealer: undefined };

/** A field that asks for a `focus` reveal on mount, as `Input` does when it gains focus. */
const FocusedField: FC = () => {
    const reveal = useContext(FieldRevealContext);
    const asked = useRef(false);

    useEffect(() => {
        seen.revealer = reveal;

        if (!asked.current) {
            asked.current = true;

            return reveal({ kind: 'focus', field });
        }

        return undefined;
    }, [reveal]);

    return <Text>Website</Text>;
};

function renderSheet(): void {
    render(
        <Sheet
            open
            onOpenChange={vi.fn()}
            title="Source"
            closeLabel="Close source"
            size="full"
            footer={<Text accessibilityRole="button">Confirm</Text>}
        >
            <View>
                <FocusedField />
            </View>
        </Sheet>,
    );
}

/** The scroll region's own node: its `onLayout` is the host's visible area. */
const scroller = (): HTMLElement =>
    present(
        screen.getByRole('dialog', { hidden: true }).querySelector('[data-scroll-region]')?.firstElementChild,
        'the scroll region',
    ) as HTMLElement;

/** Report the visible area's height. */
async function layOutViewport(height: number): Promise<void> {
    Object.defineProperty(scroller(), 'offsetHeight', { value: height, configurable: true });
    act(() => {
        reportResize();
    });
    await act(async () => {
        vi.runOnlyPendingTimers();
        await Promise.resolve();
    });
}

describe('Sheet (native) — it hosts the field reveal over its scroll region', () => {
    it('hands a field in the body a live revealer, not the modal boundary', async () => {
        renderSheet();
        await layOutViewport(200);

        expect(seen.revealer).toBeDefined();
        // The Modal's boundary is `revealNothing`, which answers every request with a release and nothing else.
        expect(String(seen.revealer)).not.toBe(String(createRevealNothingProbe()));
    });

    it('scrolls a focused field below the fold into the visible area', async () => {
        // The field's top sits 500 below the visible area's top, 47 tall; the visible area is 200.
        seam.measure = { top: 500, height: 47, offset: 0 };
        renderSheet();
        await layOutViewport(200);

        // spanTarget: bottom 547 + the 8 dp gap, less the 200 visible = 355.
        expect(seam.scrolls).toEqual([{ y: 355, animated: true }]);
    });
});

/** The modal boundary's answer, for comparing its identity-free behaviour. */
function createRevealNothingProbe(): FieldRevealer {
    return () => () => undefined;
}
