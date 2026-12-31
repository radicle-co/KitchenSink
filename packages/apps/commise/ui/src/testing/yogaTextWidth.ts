/**
 * @module testing/yogaTextWidth — the width the real Yoga engine gives one text of a rendered native tree, from the
 * styles the browser build resolves for each box around it. A declared-style test cannot say how wide a text's column
 * comes out. The engine and its errata are those of `yogaSnackbarLayout.ts`; a device run stays the authority.
 */
import Yoga, { type Node } from 'yoga-layout';

import { resolvedStyle } from './tamaguiTesting.native.js';
import { applyStyle } from './yogaSnackbarLayout.js';

/**
 * Lay `root` out at `rootWidth` and read the width of `text`, which must be inside it. The text is a leaf laid out as
 * `flex: 1`, which is assumed and not read: jsdom drops the `flex` shorthand Tamagui declares. So the width is all its
 * column offers, and what it holds inline is not laid out.
 *
 * @sideEffect Creates and frees native Yoga nodes.
 * @param root - The outermost box.
 * @param text - The element that draws the words.
 * @param rootWidth - The width `root` is given, in points.
 * @returns The text's laid-out width, in points.
 */
export function layOutTextWidth(root: HTMLElement, text: HTMLElement, rootWidth: number): number {
    const config = Yoga.Config.create();
    config.setErrata(Yoga.ERRATA_ALL);
    config.setPointScaleFactor(1);

    let textNode: Node | undefined;

    const build = (element: HTMLElement): Node => {
        const node = Yoga.Node.create(config);

        if (element === text) {
            textNode = node;
            node.setFlex(1);
            node.setMeasureFunc((available) => ({
                width: Number.isFinite(available) ? available : rootWidth,
                height: 1,
            }));

            return node;
        }

        applyStyle(node, element);

        // An absolute box takes no width from its siblings.
        if (resolvedStyle(element, 'position') === 'absolute') {
            node.setPositionType(Yoga.POSITION_TYPE_ABSOLUTE);
        }

        const width = Number.parseFloat(resolvedStyle(element, 'width'));

        if (!Number.isNaN(width) && !resolvedStyle(element, 'width').endsWith('%')) {
            node.setWidth(width);
        }

        let index = 0;

        for (const child of element.children) {
            if (child instanceof HTMLElement) {
                node.insertChild(build(child), index);
                index += 1;
            }
        }

        return node;
    };

    const tree = build(root);
    tree.setWidth(rootWidth);
    tree.calculateLayout(rootWidth, undefined, Yoga.DIRECTION_LTR);

    if (textNode === undefined) {
        throw new Error('layOutTextWidth: the text is not inside the root.');
    }

    const { width } = textNode.getComputedLayout();
    tree.freeRecursive();

    return width;
}
