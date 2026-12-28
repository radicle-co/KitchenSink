/**
 * @module @commise/ui/testing/layout-report — report a height to the component that draws a node, as a device's layout
 * pass does.
 *
 * Tamagui's web build reports a box's `onLayout` once, at mount, from `getBoundingClientRect` (`testing/boundingRects`
 * serves that), so a box never reports a CHANGE of size here (react-native-web's own `View` does, through
 * `testing/resizeObserver`). A footer that moves needs a size change after mount, and no platform double in
 * `testing/` drives one for a Tamagui box, so this helper reads the `onLayout` prop off React's fiber: that of the
 * nearest component above a DOM node, as far as the components that draw that one node, and calls it. That keeps the
 * WIRING under test: which node reports which height. The height is the only part of the event
 * that the design system reads.
 *
 * @pattern Test Double (Stub) — serves a layout report from outside, to the handler a component declared
 */
import { stubBoundingRects } from './boundingRects.js';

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
function dialogBoxHeightOf(laid: DialogBoxHeights, node: Element): number {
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
interface BoxStub {
    /** Serve no heights, and install the stub. Call it in `beforeEach`. */
    readonly install: () => void;
    /** Put `getBoundingClientRect` back. Call it in `afterEach`. */
    readonly restore: () => void;
    /** Serve these heights from now on, to the nodes that are asked. */
    readonly set: (heights: DialogBoxHeights) => void;
}

/**
 * Make a stub that serves the dialog boxes' heights through `getBoundingClientRect`, which is what a Tamagui box reads
 * when it mounts. It is the house `stubBoundingRects` with a rule for the dialog's boxes, so there is one double of
 * that API. The one place that knows how a test lays boxes out, so each footer test does not repeat it.
 *
 * @sideEffect `install` replaces `Element.prototype.getBoundingClientRect` until `restore` is called.
 * @returns The stub.
 */
export function boxStub(): BoxStub {
    const none: DialogBoxHeights = { card: 0, content: 0, footer: 0 };
    let laid = none;
    let restoreRects: (() => void) | undefined;

    return {
        install: () => {
            laid = none;
            restoreRects = stubBoundingRects((node) => {
                const height = dialogBoxHeightOf(laid, node);

                return height === 0 ? undefined : { width: 0, height };
            });
        },
        restore: () => {
            restoreRects?.();
            restoreRects = undefined;
        },
        set: (heights) => {
            laid = heights;
        },
    };
}
