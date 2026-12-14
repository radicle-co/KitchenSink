/**
 * The sheet's scroll region answers a field that the screen NAMED (a refused Done): it centres the field and tells it it
 * was shown, and it puts the keyboard away first, because a named field is one the cook has not chosen to type in. It
 * answers nothing else: a Combobox's list, a focused field, an arrival, a start and a nearest request keep the answer a
 * sheet gave them before (nothing moved, nothing held), and a request from the toolbar or the footer is not the scroll
 * region's to answer.
 *
 * jsdom has no layout, so the scroller is a recorder and the field's measured place is scripted
 * (`measureField.native.ts`, the seam the host's own tests use).
 */
import { act, cleanup, screen } from '@testing-library/react';
import {
    createElement,
    forwardRef,
    useContext,
    useEffect,
    useImperativeHandle,
    type ComponentProps,
    type FC,
} from 'react';
import { Keyboard, Text, type ScrollView as ScrollViewType } from 'react-native';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const seam = vi.hoisted(() => ({
    scroll: undefined as ComponentProps<typeof ScrollViewType> | undefined,
    scrolls: [] as { readonly y: number }[],
    measured: 0,
}));

vi.mock('react-native', async (importOriginal) => {
    const actual = await importOriginal<typeof import('react-native')>();

    return {
        ...actual,
        ScrollView: forwardRef<unknown, ComponentProps<typeof ScrollViewType>>((props, ref) => {
            useEffect(() => {
                seam.scroll = props;
            });
            useImperativeHandle(ref, () => ({ scrollTo: vi.fn(), getNativeScrollRef: () => null }));

            return createElement(actual.ScrollView, props);
        }),
    };
});
vi.mock('react-native-safe-area-context', () => ({
    useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
vi.mock('../../layout/useKeyboardShown.native.js', () => ({ useKeyboardShown: () => false }));
vi.mock('../../motion/useReduceMotion.native.js', () => ({ useReduceMotion: () => false }));
vi.mock('../../fieldReveal/measureField.native.js', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../../fieldReveal/measureField.native.js')>();

    return {
        ...actual,
        measureField: () => {
            seam.measured += 1;

            return Promise.resolve({ top: 300, height: 48, offset: 100 });
        },
        scrollContentTo: (_scroller: unknown, y: number) => {
            seam.scrolls.push({ y });
        },
    };
});

import { FieldRevealContext, type RevealRequest } from '../../fieldReveal/fieldRevealContext.js';
import { render } from '../../testing/tamaguiTesting.native.js';
import { BottomSheetPanel, PANEL_ANSWERS, type BottomSheetPanelProps } from '../BottomSheetPanel.native.js';

const dismiss = vi.spyOn(Keyboard, 'dismiss');

beforeEach(() => {
    seam.scroll = undefined;
    seam.scrolls = [];
    seam.measured = 0;
    dismiss.mockClear();
});
afterEach(cleanup);

const field = { measureLayout: () => undefined };

/** One request of every kind. */
const EVERY_KIND: readonly RevealRequest[] = [
    { kind: 'target', field, onShown: () => undefined },
    { kind: 'list', field, below: 100 },
    { kind: 'focus', field },
    { kind: 'arrival', field, above: 50 },
    { kind: 'start', field },
    { kind: 'nearest', field },
];

/** Where a test sends a request from: it hands the revealer it was given to the test. */
const sender = { send: undefined as ((request: RevealRequest) => void) | undefined };

const Probe: FC<{ readonly label: string }> = ({ label }) => {
    const reveal = useContext(FieldRevealContext);

    useEffect(() => {
        sender.send = (request) => {
            reveal(request);
        };
    });

    return <Text>{label}</Text>;
};

const panelProps = (over: Partial<BottomSheetPanelProps> = {}): BottomSheetPanelProps => ({
    title: 'Edit',
    closeLabel: 'Close',
    size: 'content',
    focusSignal: 0,
    reduceMotion: false,
    restoreScrollY: 0,
    onScrollSettled: vi.fn(),
    onClose: vi.fn(),
    onSwipeDismiss: vi.fn(),
    children: <Probe label="Body" />,
    ...over,
});

/** Lay the visible area out at `height`, as the device does once the scroll region has its place. */
const layOut = async (height = 400): Promise<void> => {
    await act(async () => {
        seam.scroll?.onLayout?.({ nativeEvent: { layout: { x: 0, y: 0, width: 360, height } } } as never);
        await Promise.resolve();
    });
};

const send = async (request: RevealRequest): Promise<void> => {
    await act(async () => {
        sender.send?.(request);
        await Promise.resolve();
    });
};

describe('BottomSheetPanel — a field the screen named', () => {
    it('centres the named field in the scroll region, then tells it it was shown', async () => {
        const onShown = vi.fn();
        render(<BottomSheetPanel {...panelProps()} />);
        await layOut();

        await send({ kind: 'target', field, onShown });

        expect(seam.scrolls).toEqual([{ y: 224 }]);
        expect(onShown).toHaveBeenCalledOnce();
    });

    it('puts the keyboard away first: a named field is not one the cook chose to type in', async () => {
        const order: string[] = [];
        dismiss.mockImplementation(() => {
            order.push('dismiss');
        });
        render(<BottomSheetPanel {...panelProps()} />);
        await layOut();

        await send({
            kind: 'target',
            field,
            onShown: () => {
                order.push('shown');
            },
        });

        expect(order).toEqual(['dismiss', 'shown']);
    });

    it.each(
        EVERY_KIND.filter((request) => !PANEL_ANSWERS.includes(request.kind)).map(
            (request) => [request.kind, request] as const,
        ),
    )(
        'does nothing for a %s request: nothing scrolls, the keyboard stays, nothing is measured',
        async (_kind, request) => {
            render(<BottomSheetPanel {...panelProps()} />);
            await layOut();

            await send(request);

            expect(seam.scrolls).toEqual([]);
            expect(seam.measured).toBe(0);
            expect(dismiss).not.toHaveBeenCalled();
        },
    );

    it('does not answer a request from the footer: its field is not the scroll region’s', async () => {
        const onShown = vi.fn();
        render(<BottomSheetPanel {...panelProps({ footer: <Probe label="Footer" /> })} />);
        await layOut();
        expect(screen.getByText('Footer')).toBeTruthy();

        await send({ kind: 'target', field, onShown });

        expect(seam.scrolls).toEqual([]);
        expect(dismiss).not.toHaveBeenCalled();
    });
});
