/**
 * Sheet (native) — the sheet names its footer as the end of a focus request, only while the footer is unpinned (board D23,
 * plan keyboardUpSheetR2 KTD-2 row 2, KU15). With the footer unpinned, Confirm sits in the scroll flow under the field, so
 * the host shows the field and the footer together when they fit. A pinned footer is outside the scroller: its end cannot be
 * read, and the field is shown alone.
 *
 * The host is stood in by a recorder so this file proves the panel's WIRING (what the request carries and when the end
 * reads); the host's use of an end is proved in `useFieldRevealHost.native.test.tsx`, and the two meet on a device (U5).
 */
import { nearestAncestorHolding } from '../../testing/ancestorHolding.js';
import { present } from '../../testing/present.js';
import { reportResize } from '../../testing/resizeObserver.js';
import { act, cleanup, screen } from '@testing-library/react';
import { useContext, useEffect, type FC } from 'react';
import { Text } from 'react-native';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FieldRevealContext, type RevealRequest, type RevealTarget } from '../../fieldReveal/fieldRevealContext.js';
import { render } from '../../testing/tamaguiTesting.native.js';
import { Sheet } from '../Sheet.native.js';

const seam = vi.hoisted(() => ({ requests: [] as RevealRequest[] }));

vi.mock('react-native-safe-area-context', () => ({
    useSafeAreaInsets: () => ({ top: 24, right: 0, bottom: 16, left: 0 }),
}));
vi.mock('../../layout/useKeyboardShown.native.js', () => ({ useKeyboardShown: () => false }));
vi.mock('../../motion/useReduceMotion.native.js', () => ({ useReduceMotion: () => false }));
vi.mock('../../fieldReveal/useFieldRevealHost.native.js', () => ({
    useFieldRevealHost: () => ({
        revealer: (request: RevealRequest) => {
            seam.requests.push(request);

            return () => undefined;
        },
        onViewportLayout: () => undefined,
        spacer: null,
    }),
}));

beforeEach(() => {
    vi.useFakeTimers();
    seam.requests = [];
});

afterEach(() => {
    cleanup();
    vi.useRealTimers();
});

const field: RevealTarget = { measureLayout: () => undefined };

/** A field that sends a `focus` request on mount. */
const FocusedField: FC = () => {
    const reveal = useContext(FieldRevealContext);

    useEffect(() => reveal({ kind: 'focus', field }), [reveal]);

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
            <FocusedField />
        </Sheet>,
    );
}

const dialog = (): HTMLElement =>
    present(screen.getByRole('heading', { name: 'Source' }).closest<HTMLElement>('[role="dialog"]'), 'the sheet');
const footer = (): HTMLElement => present(screen.getByRole('button', { name: 'Confirm' }).parentElement, 'the footer');

const topBlock = (): HTMLElement => {
    const row = nearestAncestorHolding(
        screen.getByRole('button', { name: 'Close source' }),
        screen.getByRole('heading', { name: 'Source' }),
        'the title',
    );

    return present(row.parentElement?.parentElement, 'the top block');
};

/** Report heights through the observer so the footer decision runs, then let the deferred measurement settle. */
function layOut(sheet: number, top: number, footerHeight: number): void {
    for (const [node, height] of [
        [dialog(), sheet],
        [topBlock(), top],
        [footer(), footerHeight],
    ] as const) {
        Object.defineProperty(node, 'offsetHeight', { value: height, configurable: true });
    }

    act(() => {
        reportResize();
    });
    act(() => {
        vi.runOnlyPendingTimers();
    });
}

/** Read the request's end the way the host does: against the scroller. */
function readEnd(request: RevealRequest): { readonly read: boolean; readonly failed: boolean } {
    const outcome = { read: false, failed: false };

    if (request.kind !== 'focus') {
        return outcome;
    }

    // Node handle 0: react-native-web then measures against the footer's own parent.
    present(request.end, 'the focus request’s end').measureLayout(
        0,
        () => {
            outcome.read = true;
        },
        () => {
            outcome.failed = true;
        },
    );
    act(() => {
        vi.runOnlyPendingTimers();
    });

    return outcome;
}

describe('Sheet (native) — its footer is the focus request’s end only while it is unpinned', () => {
    it('names the unpinned footer as the end: it reads, so the host shows the field and Confirm together', () => {
        renderSheet();
        // 300 sheet, 64 pinned top, 92 footer: past half, so the footer scrolls with the content.
        layOut(300, 64, 92);

        const outcome = readEnd(present(seam.requests.at(-1), 'a focus request'));

        expect(outcome).toEqual({ read: true, failed: false });
    });

    it('a pinned footer is outside the scroller: its end cannot be read, and the field is shown alone', () => {
        renderSheet();
        // 600 sheet, 56 pinned top, 92 footer: under half, so the footer stays pinned.
        layOut(600, 56, 92);

        const outcome = readEnd(present(seam.requests.at(-1), 'a focus request'));

        expect(outcome).toEqual({ read: false, failed: true });
    });
});
