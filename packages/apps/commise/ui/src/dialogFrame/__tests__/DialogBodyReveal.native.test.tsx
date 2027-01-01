/**
 * `DialogBody` (native) as a field reveal host (`docs/design/uiOverhaul/specSharedSystem.md` §16.3). The pinned footer
 * and the keyboard shorten the body, so a text field in it can end under the footer. The body is the card's one
 * scroller, so it hosts the reveal: a field that asks while focused is held `REVEAL_GAP_DP` clear of the body's bottom
 * edge, checked again each time the body gets shorter, and let go on blur. The host never scrolls a body that has no
 * field by itself. The space a list request needs is the scroller's last child, outside the padded stack.
 *
 * ⚠️ The Adapter (`measureField.native.ts`) is the seam: react-native-web has no native layout, so the field's measured
 * place is scripted here and the scroll is recorded. Everything else in that module is real, including
 * `revealScrollerOf`: Tamagui's web scroll view has `getNativeScrollRef`, so the body's own ref reaches the host. That
 * the ref is a reveal scroller on a phone is proven only on a device. The mock names the module by a relative path:
 * `DialogBody` imports the host relatively, and a mock of the package name would never be hit.
 */
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { createElement, useContext, useRef, type ComponentProps } from 'react';
import { TextInput } from 'react-native';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FieldRevealContext } from '../../fieldReveal/fieldRevealContext.js';
import { REVEAL_GAP_DP } from '../../fieldReveal/fieldReveal.js';
import type { FieldMeasure } from '../../fieldReveal/measureField.native.js';
import { useRevealedField } from '../../fieldReveal/useRevealedField.native.js';
import type { HasScrollView } from '../../testing/markedScrollView.native.js';
import { boxStub, reportHeightOf, type DialogBoxHeights } from '../../testing/layoutReport.native.js';
import { render } from '../../testing/tamaguiTesting.native.js';
import { DialogBody } from '../DialogBody.native.js';
import { DialogContent } from '../DialogContent.native.js';
import { DialogFooter } from '../DialogFooter.native.js';
import { DialogFooterInBody } from '../DialogFooterInBody.native.js';
import { DialogFooterPinned } from '../DialogFooterPinned.native.js';
import { DialogFrame } from '../DialogFrame.native.js';

const seam = vi.hoisted(() => ({
    measures: [] as (FieldMeasure | null)[],
    measured: 0,
    scrolls: [] as { readonly y: number; readonly animated: boolean }[],
    // Whether the body's scroll view may be scrolled past its current height (iOS clamps a scrollTo without it).
    overflow: undefined as boolean | undefined,
    // The body's `onLayout`, recorded from the scroll view's latest render: react-native-web reports no layout in
    // jsdom.
    onLayout: undefined as
        ((event: { readonly nativeEvent: { readonly layout: { readonly height: number } } }) => void) | undefined,
    // The body's two events of the cook's own scroll, recorded the same way.
    onScrollBeginDrag: undefined as (() => void) | undefined,
    onScrollToTop: undefined as (() => void) | undefined,
    // The events that end the cook's scroll, and what the reveal host was told.
    onScrollEndDrag: undefined as (() => void) | undefined,
    onMomentumScrollBegin: undefined as (() => void) | undefined,
    onMomentumScrollEnd: undefined as (() => void) | undefined,
    told: [] as string[],
}));

// The real reveal host, with the handlers of the scroll's end recorded.
vi.mock('../../fieldReveal/useFieldRevealHost.native.js', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../../fieldReveal/useFieldRevealHost.native.js')>();

    return {
        ...actual,
        useFieldRevealHost: (ref: Parameters<typeof actual.useFieldRevealHost>[0]) => {
            const host = actual.useFieldRevealHost(ref);

            return {
                ...host,
                scrollerEvents: {
                    ...host.scrollerEvents,
                    onScrollEndDrag: () => {
                        seam.told.push('dragEnd');
                    },
                    onMomentumScrollBegin: () => {
                        seam.told.push('momentumBegin');
                    },
                    onMomentumScrollEnd: () => {
                        seam.told.push('momentumEnd');
                    },
                },
            };
        },
    };
});

vi.mock('../../fieldReveal/measureField.native.js', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../fieldReveal/measureField.native.js')>()),
    measureField: (): Promise<FieldMeasure | null> => {
        seam.measured += 1;

        return Promise.resolve(seam.measures.shift() ?? null);
    },
    scrollContentTo: (_scroller: unknown, y: number, animated: boolean): void => {
        seam.scrolls.push({ y, animated });
    },
}));
vi.mock('tamagui', async (importOriginal) => {
    const { withMarkedScrollView } = await import('../../testing/markedScrollView.native.js');
    const marked = withMarkedScrollView(await importOriginal<HasScrollView>());
    const Marked = marked.ScrollView;

    return {
        ...marked,
        ScrollView: (
            props: ComponentProps<typeof Marked> & {
                readonly onLayout: typeof seam.onLayout;
                readonly scrollToOverflowEnabled?: boolean;
                readonly onScrollBeginDrag?: () => void;
                readonly onScrollToTop?: () => void;
                readonly onScrollEndDrag?: () => void;
                readonly onMomentumScrollBegin?: () => void;
                readonly onMomentumScrollEnd?: () => void;
            },
        ) => {
            seam.onLayout = props.onLayout;
            seam.overflow = props.scrollToOverflowEnabled;
            seam.onScrollBeginDrag = props.onScrollBeginDrag;
            seam.onScrollToTop = props.onScrollToTop;
            seam.onScrollEndDrag = props.onScrollEndDrag;
            seam.onMomentumScrollBegin = props.onMomentumScrollBegin;
            seam.onMomentumScrollEnd = props.onMomentumScrollEnd;

            return createElement(Marked, props);
        },
    };
});
vi.mock('react-native-safe-area-context', () => ({
    useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
vi.mock('../../motion/useReduceMotion.native.js', () => ({ useReduceMotion: () => false }));

beforeEach(() => {
    seam.measures = [];
    seam.measured = 0;
    seam.scrolls = [];
    seam.onLayout = undefined;
    seam.overflow = undefined;
    seam.onScrollBeginDrag = undefined;
    seam.onScrollToTop = undefined;
    seam.onScrollEndDrag = undefined;
    seam.onMomentumScrollBegin = undefined;
    seam.onMomentumScrollEnd = undefined;
    seam.told = [];
});

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

/** A text field that asks the reveal host to hold it in view while it has focus, as the erase dialog's does. */
function ProbeField(): React.JSX.Element {
    return <TextInput accessibilityLabel="Confirmation phrase" {...useRevealedField()} />;
}

/** A field whose focus asks the host for room below it, as a field with a list of options does. */
function ListProbeField(): React.JSX.Element {
    const reveal = useContext(FieldRevealContext);
    const node = useRef<TextInput>(null);

    return (
        <TextInput
            ref={node}
            accessibilityLabel="Confirmation phrase"
            onFocus={() => {
                if (node.current !== null) {
                    reveal({ kind: 'list', field: node.current, below: 600 });
                }
            }}
        />
    );
}

function renderBody(withField: boolean): void {
    render(
        <DialogFrame open onRequestClose={vi.fn()} title="Erase your account?" role="dialog">
            <DialogBody>
                <DialogContent>
                    {/* The modal's focus trap focuses the first control when it opens: this one takes it. */}
                    <TextInput accessibilityLabel="First control" />
                    {withField ? <ProbeField /> : null}
                </DialogContent>
            </DialogBody>
        </DialogFrame>,
    );
}

/** Report the body's visible height, as a layout pass does. */
async function layOutBody(height: number): Promise<void> {
    await act(async () => {
        seam.onLayout?.({ nativeEvent: { layout: { height } } });
        await Promise.resolve();
    });
}

/** Let the host's pending measurements and the deferred layout settle. */
async function settle(): Promise<void> {
    await act(async () => {
        await new Promise((resolve) => {
            setTimeout(resolve, 0);
        });
    });
}

const field = (): HTMLElement => screen.getByRole('textbox', { name: 'Confirmation phrase' });

async function focusField(): Promise<void> {
    await act(async () => {
        fireEvent.focus(field());
        await Promise.resolve();
    });
}

const spacer = (): HTMLElement | null =>
    document.querySelector<HTMLElement>('[data-scroll-region] [aria-hidden="true"]');

describe('DialogBody — the reveal space', () => {
    it("lays the space out as the scroller's last child, outside the padded stack, only when a list needs it", async () => {
        render(
            <DialogFrame open onRequestClose={vi.fn()} title="Erase your account?" role="dialog">
                <DialogBody>
                    <DialogContent>
                        <TextInput accessibilityLabel="First control" />
                        <ListProbeField />
                    </DialogContent>
                </DialogBody>
            </DialogFrame>,
        );
        await layOutBody(300);
        expect(spacer()).toBeNull();
        // The field is 100 dp down and 600 dp of room below it does not fit in a 300 dp body.
        seam.measures = [
            { top: 100, height: 48, offset: 0 },
            { top: 100, height: 48, offset: 0 },
        ];

        await focusField();
        await settle();

        const space = spacer();
        const stack = screen.getByRole('heading', { name: 'Erase your account?' }).parentElement;

        if (space === null || stack === null) {
            throw new Error('The space or the padded stack is not on screen.');
        }

        expect(stack.contains(space)).toBe(false);
        expect(stack.compareDocumentPosition(space) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });
});

describe('DialogBody — the field reveal host', () => {
    it('scrolls a focused field one gap clear of the body bottom, the smallest scroll that does it', async () => {
        renderBody(true);
        await layOutBody(300);
        // The field's bottom at 328 dp: 28 dp past the 300 dp bottom edge, and the gap on top of that.
        seam.measures = [{ top: 280, height: 48, offset: 0 }];

        await focusField();

        expect(seam.scrolls).toEqual([{ y: 328 + REVEAL_GAP_DP - 300, animated: true }]);
    });

    it('checks again when the body gets shorter, as the keyboard and then the pinned footer take room', async () => {
        renderBody(true);
        await layOutBody(400);
        seam.measures = [{ top: 280, height: 48, offset: 0 }];
        await focusField();
        expect(seam.scrolls).toEqual([]);

        // The visible area shrinks to 300 dp: the field's bottom (328 dp) and the gap now fall past it.
        seam.measures = [{ top: 280, height: 48, offset: 0 }];
        await layOutBody(300);

        expect(seam.scrolls).toEqual([{ y: 328 + REVEAL_GAP_DP - 300, animated: true }]);
    });

    /** Hold the field in a 400 dp body, then scroll by one of the cook's own events. */
    async function holdThenScroll(event: 'onScrollBeginDrag' | 'onScrollToTop'): Promise<void> {
        renderBody(true);
        await layOutBody(400);
        seam.measures = [{ top: 280, height: 48, offset: 0 }];
        await focusField();
        await act(async () => {
            seam[event]?.();
            await Promise.resolve();
        });
    }

    it.each(['onScrollBeginDrag', 'onScrollToTop'] as const)(
        'leaves the page where the cook put it after %s, when the body then gets shorter',
        async (event) => {
            await holdThenScroll(event);
            const measuredBefore = seam.measured;

            // The cook scrolled the field away: its bottom (428 dp) is below the 400 dp body.
            seam.measures = [{ top: 380, height: 48, offset: 0 }];
            await layOutBody(300);

            expect(seam.measured).toBe(measuredBefore + 1);
            expect(seam.scrolls).toEqual([]);
        },
    );

    // A host that is told only of a scroll's start would look at nothing again.
    it.each([
        ['onScrollEndDrag', 'dragEnd'],
        ['onMomentumScrollBegin', 'momentumBegin'],
        ['onMomentumScrollEnd', 'momentumEnd'],
    ] as const)('tells the reveal host of the scroll`s end: %s', (event, told) => {
        renderBody(true);

        act(() => {
            seam[event]?.();
        });

        expect(seam.told).toEqual([told]);
    });

    it('still brings back a field that a shorter body covers after the cook scrolled', async () => {
        await holdThenScroll('onScrollBeginDrag');

        seam.measures = [{ top: 280, height: 48, offset: 0 }];
        await layOutBody(300);

        expect(seam.scrolls).toEqual([{ y: 328 + REVEAL_GAP_DP - 300, animated: true }]);
    });

    it('lets go on blur: a later shorter body measures nothing', async () => {
        renderBody(true);
        await layOutBody(400);
        seam.measures = [{ top: 280, height: 48, offset: 0 }];
        await focusField();
        await act(async () => {
            fireEvent.blur(field());
            await Promise.resolve();
        });
        const measuredBefore = seam.measured;

        await layOutBody(300);

        expect(seam.measured).toBe(measuredBefore);
        expect(seam.scrolls).toEqual([]);
    });

    it('does not scroll a body that has no field by itself, however short it gets', async () => {
        renderBody(false);

        await layOutBody(400);
        await layOutBody(300);

        expect(seam.measured).toBe(0);
        expect(seam.scrolls).toEqual([]);
    });

    it('lets the scroll go past the body height, because iOS cuts a reveal short while the keyboard shrinks the body', () => {
        renderBody(true);

        expect(seam.overflow).toBe(true);
    });
});

/** A host as a dialog writes it: one footer element, placed by the frame's rule. */
function MovingHost(): React.JSX.Element {
    const footer = (
        <DialogFooter>
            <button type="button">Erase</button>
        </DialogFooter>
    );

    return (
        <>
            <DialogBody>
                <DialogContent>
                    <ProbeField />
                </DialogContent>
                <DialogFooterInBody>{footer}</DialogFooterInBody>
            </DialogBody>
            <DialogFooterPinned>{footer}</DialogFooterPinned>
        </>
    );
}

describe('DialogBody — the pass before the footer moves', () => {
    const boxes = boxStub();

    beforeEach(() => {
        boxes.install();
    });

    afterEach(() => {
        boxes.restore();
    });

    /** Report the card's, the content's and the footer's heights from the nodes on screen. */
    async function layOutBoxes(heights: DialogBoxHeights): Promise<void> {
        boxes.set(heights);
        const heading = screen.getByRole('heading', { name: 'Erase your account?' });

        await act(async () => {
            reportHeightOf(heading.closest('[role="dialog"]') as HTMLElement, heights.card);
            reportHeightOf(heading.parentElement as HTMLElement, heights.content);
            reportHeightOf(screen.getByRole('button', { name: 'Erase' }).parentElement as HTMLElement, heights.footer);
            await Promise.resolve();
        });
    }

    it('F8: a focused 66 dp field is checked once, at the body height after the move, with its whole edge and gap in view', async () => {
        render(
            <DialogFrame open onRequestClose={vi.fn()} title="Erase your account?" role="dialog">
                <MovingHost />
            </DialogFrame>,
        );
        await layOutBoxes({ card: 400, content: 300, footer: 152 });
        await layOutBody(300);
        seam.measures = [{ top: 100, height: 66, offset: 0 }];
        await focusField();
        const measuredAtFocus = seam.measured;

        // The keyboard takes the card down to 126 dp. The body first reports the floor, 48 dp, while the footer is
        // still pinned, and 126 dp after the footer has moved into the scroller.
        seam.measures = [
            { top: 100, height: 66, offset: 0 },
            { top: 100, height: 66, offset: 0 },
        ];
        await layOutBody(48);

        expect(seam.measured).toBe(measuredAtFocus);

        await layOutBoxes({ card: 126, content: 300, footer: 152 });
        await layOutBody(126);
        await settle();

        expect(seam.measured).toBe(measuredAtFocus + 1);
        expect(seam.scrolls).toEqual([{ y: 100 + 66 + REVEAL_GAP_DP - 126, animated: true }]);
    });
});
