/**
 * @module @commise/ui/testing/layout-report — report a height to the component that draws a node, as a device's layout
 * pass does.
 *
 * Tamagui's web build reads `onLayout` through an `IntersectionObserver`, which jsdom lacks, so a Tamagui box never
 * reports its size here (react-native-web's own `View` does, through `testing/resizeObserver`). This helper finds the
 * `onLayout` prop of the nearest component above a DOM node, as far as the components that draw that one node, and
 * calls it. That keeps the WIRING under test: which node reports which height. The height is the only part of the event
 * that the design system reads.
 *
 * @pattern Test Double (Stub) — serves a layout report from outside, to the handler a component declared
 */
import { vi } from 'vitest';

/** The key React gives a DOM node for its fiber. */
const FIBER_KEY_PREFIX = '__reactFiber$';

/** Whether a value is an object that can be read by key. */
const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
    typeof value === 'object' && value !== null;

/**
 * The `onLayout` handler of the nearest component above a DOM node (the node's own component first). The search stops
 * at the first fiber that drew another DOM element: a box that lost its handler must not report to the box around it.
 *
 * @param node - The DOM node a component drew.
 * @returns The handler.
 * @throws Error when no component that draws only this node declares one.
 */
function layoutHandlerAbove(node: Element): (event: unknown) => void {
    const key = Object.keys(node).find((name) => name.startsWith(FIBER_KEY_PREFIX));
    let fiber: unknown = key === undefined ? undefined : Reflect.get(node, key);

    while (isRecord(fiber)) {
        const drawn = fiber['stateNode'];

        if (drawn instanceof Element && drawn !== node) {
            break;
        }

        const props = fiber['memoizedProps'];

        const handler = isRecord(props) ? props['onLayout'] : undefined;

        if (typeof handler === 'function') {
            return (event) => {
                Reflect.apply(handler, undefined, [event]);
            };
        }

        fiber = fiber['return'];
    }

    throw new Error('No component that draws only this node declares onLayout.');
}

/**
 * Report a height for the box that a node belongs to.
 *
 * @sideEffect Calls the box's `onLayout`. Wrap it in `act`.
 * @param node - A DOM node inside the box, or the box's own node.
 * @param height - The height to report, in dp.
 */
export function reportHeightOf(node: Element, height: number): void {
    layoutHandlerAbove(node)({ nativeEvent: { layout: { x: 0, y: 0, width: 0, height } } });
}

/** The heights a dialog's three measured boxes have. */
export interface DialogBoxHeights {
    readonly card: number;
    readonly content: number;
    readonly footer: number;
}

/**
 * The height a dialog box has, for a test that serves `getBoundingClientRect`: the card (the dialog or alert, not the
 * window around it), the content (the box that holds the heading as its child) or the footer (a box with buttons and
 * no heading and no field). Every other node has none. Pure.
 *
 * @param laid - The height each box has.
 * @param node - The node whose rectangle is asked for.
 * @returns The node's height in dp.
 */
export function dialogBoxHeightOf(laid: DialogBoxHeights, node: Element): number {
    const role = node.getAttribute('role');

    if ((role === 'dialog' || role === 'alert') && node.getAttribute('aria-modal') !== 'true') {
        return laid.card;
    }

    if (node.querySelector('[role="heading"]') !== null) {
        return node.querySelector(':scope > [role="heading"]') === null ? 0 : laid.content;
    }

    return node.querySelector('button') !== null && node.querySelector('input') === null ? laid.footer : 0;
}

/** A stub for `getBoundingClientRect` that serves the heights a test lays out. */
export interface BoxStub {
    /** Serve no heights, and install the stub. Call it in `beforeEach`; `vi.restoreAllMocks` undoes it. */
    readonly install: () => void;
    /** Serve these heights from now on, to the nodes that are asked. */
    readonly set: (heights: DialogBoxHeights) => void;
}

/**
 * Make a stub that serves the dialog boxes' heights through `getBoundingClientRect`, which is what a Tamagui box reads
 * when it mounts. The one place that knows how a test lays boxes out, so each footer test does not repeat it.
 *
 * @sideEffect `install` replaces `Element.prototype.getBoundingClientRect` with a spy.
 * @returns The stub.
 */
export function boxStub(): BoxStub {
    const none: DialogBoxHeights = { card: 0, content: 0, footer: 0 };
    let laid = none;

    return {
        install: () => {
            laid = none;
            vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function boxOf(this: Element) {
                return new DOMRect(0, 0, 0, dialogBoxHeightOf(laid, this));
            });
        },
        set: (heights) => {
            laid = heights;
        },
    };
}
