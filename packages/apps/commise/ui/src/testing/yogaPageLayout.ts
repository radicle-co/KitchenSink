/**
 * @module testing/yogaPageLayout — lays out a rendered native tree with the real Yoga layout engine and the real faces,
 * from the styles the browser build resolves for each element, so a test can see where a box lands and how tall a
 * wrapped text comes out, and not only what style was declared. A browser lays a wrapping row out the CSS way; Yoga does
 * not (an item that may shrink stays on the line and is squeezed), and a declared-style test cannot tell the two apart.
 *
 * `yoga-layout` is pinned to 3.2.1, the newest published 3.x, which is the closest to the Yoga that React Native 0.86
 * vendors in `node_modules/react-native/ReactCommon/yoga`. React Native's default conformance turns every erratum on
 * (`YogaLayoutableShadowNode::resolveErrata` answers `YGErrataAll`), so the config does the same. The npm build and the
 * vendored build can still differ in a detail, and line breaking here is greedy, so a device run stays the authority.
 */
import Yoga, { type Node as YogaNode } from 'yoga-layout';

import { asLoadedFace, measureTextWidth, type LoadedFace } from './measureText.js';
import { resolvedStyle, type StyleProperty } from './tamaguiTesting.native.js';

/** A laid-out box, in points, from the top left of the root. */
export interface LaidOutBox {
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
}

/** The size the root is laid out in, in points. Without a height the root is as tall as its content. */
export interface PageSize {
    readonly width: number;
    readonly height?: number;
}

const SOFT_HYPHEN = '\u00ad';

/** Looks a resolved value up in the values the harness can reproduce, and refuses any other. */
function supported<T>(property: string, value: string, table: Readonly<Record<string, T>>): T {
    const found = table[value];

    if (found === undefined) {
        throw new Error(`yogaPageLayout cannot model ${property}=${JSON.stringify(value)}.`);
    }

    return found;
}

/** A number the style declares: an unset value answers the fallback, and anything that is not a number is refused. */
function numberOf(property: string, value: string, unset: number): number {
    if (value === '' || value === 'normal') {
        return unset;
    }

    const number = Number.parseFloat(value);

    if (Number.isNaN(number)) {
        throw new Error(`yogaPageLayout cannot model ${property}=${JSON.stringify(value)}.`);
    }

    return number;
}

/** Reads a length: points, a percentage string, `'auto'`, or `undefined` when nothing is set. */
function lengthOf(property: string, value: string): number | `${number}%` | 'auto' | undefined {
    if (value === '' || value === 'none' || value === 'normal') {
        return undefined;
    }

    if (value === 'auto') {
        return 'auto';
    }

    const number = numberOf(property, value, 0);

    return value.endsWith('%') ? `${number}%` : number;
}

/** The `flex` number of each Tamagui flex class, by class name. */
const tamaguiFlex = new Map<string, number>();

// Tamagui writes `flex: n 0 0`, and jsdom drops that rule's body for its unitless basis. So the number is read from the
// rule on its way into the sheet. @sideEffect Wraps `insertRule` once, when a test imports this module.
const insertRule = CSSStyleSheet.prototype.insertRule;

CSSStyleSheet.prototype.insertRule = function record(this: CSSStyleSheet, rule: string, index?: number): number {
    const [, name, flex] = /^\.(_f-\d+)[^{]*\{\s*flex:\s*([\d.]+)/u.exec(rule) ?? [];

    if (name !== undefined) {
        tamaguiFlex.set(name, Number(flex));
    }

    return insertRule.call(this, rule, index);
};

/**
 * The `flex` number Tamagui declares on an element, or `undefined`. `_f-` marks the whole flex family, so only a class
 * whose `flex:` rule was recorded counts; direction, wrap, grow and basis are read as they stand.
 */
function tamaguiFlexOf(element: HTMLElement): number | undefined {
    const name = [...element.classList].find((each) => tamaguiFlex.has(each));

    return name === undefined ? undefined : tamaguiFlex.get(name);
}

const ALIGN = {
    center: Yoga.ALIGN_CENTER,
    'flex-start': Yoga.ALIGN_FLEX_START,
    stretch: Yoga.ALIGN_STRETCH,
    normal: Yoga.ALIGN_STRETCH,
    '': Yoga.ALIGN_STRETCH,
} as const;

/** Applies the flex style an element declares to a node. */
export function applyStyle(node: YogaNode, element: HTMLElement): void {
    const read = (property: StyleProperty): string => resolvedStyle(element, property);
    const length = (property: StyleProperty): ReturnType<typeof lengthOf> => lengthOf(property, read(property));

    /** A length that cannot be `auto`. */
    const size = (property: StyleProperty): number | `${number}%` | undefined => {
        const value = length(property);

        return value === 'auto' ? undefined : value;
    };

    node.setFlexDirection(
        supported('flexDirection', read('flexDirection'), {
            row: Yoga.FLEX_DIRECTION_ROW,
            column: Yoga.FLEX_DIRECTION_COLUMN,
            '': Yoga.FLEX_DIRECTION_COLUMN,
        }),
    );
    node.setFlexWrap(
        supported('flexWrap', read('flexWrap'), {
            wrap: Yoga.WRAP_WRAP,
            nowrap: Yoga.WRAP_NO_WRAP,
            '': Yoga.WRAP_NO_WRAP,
        }),
    );
    node.setAlignItems(supported('alignItems', read('alignItems'), ALIGN));

    const alignSelf = read('alignSelf');

    if (alignSelf !== '' && alignSelf !== 'auto') {
        node.setAlignSelf(supported('alignSelf', alignSelf, { ...ALIGN, 'flex-end': Yoga.ALIGN_FLEX_END }));
    }

    node.setJustifyContent(
        supported('justifyContent', read('justifyContent'), {
            center: Yoga.JUSTIFY_CENTER,
            'flex-start': Yoga.JUSTIFY_FLEX_START,
            'flex-end': Yoga.JUSTIFY_FLEX_END,
            'space-between': Yoga.JUSTIFY_SPACE_BETWEEN,
            normal: Yoga.JUSTIFY_FLEX_START,
            '': Yoga.JUSTIFY_FLEX_START,
        }),
    );

    const flex = tamaguiFlexOf(element);

    if (flex === undefined) {
        node.setFlexGrow(numberOf('flexGrow', read('flexGrow'), 0));
        node.setFlexShrink(numberOf('flexShrink', read('flexShrink'), 1));
    } else {
        node.setFlex(flex);
    }

    const basis = length('flexBasis');

    if (basis !== undefined && basis !== 'auto') {
        node.setFlexBasis(basis);
    }

    node.setGap(Yoga.GUTTER_COLUMN, numberOf('columnGap', read('columnGap'), 0));
    node.setGap(Yoga.GUTTER_ROW, numberOf('rowGap', read('rowGap'), 0));

    for (const [edge, side] of [
        [Yoga.EDGE_LEFT, 'Left'],
        [Yoga.EDGE_RIGHT, 'Right'],
        [Yoga.EDGE_TOP, 'Top'],
        [Yoga.EDGE_BOTTOM, 'Bottom'],
    ] as const) {
        node.setPadding(edge, numberOf(`padding${side}`, read(`padding${side}`), 0));
        node.setBorder(edge, numberOf(`border${side}Width`, read(`border${side}Width`), 0));

        const margin = length(`margin${side}`);

        if (margin !== undefined) {
            node.setMargin(edge, margin);
        }
    }

    if (read('position') === 'absolute') {
        node.setPositionType(Yoga.POSITION_TYPE_ABSOLUTE);

        for (const [edge, property] of [
            [Yoga.EDGE_LEFT, 'left'],
            [Yoga.EDGE_RIGHT, 'right'],
            [Yoga.EDGE_TOP, 'top'],
            [Yoga.EDGE_BOTTOM, 'bottom'],
        ] as const) {
            const inset = size(property);

            if (inset !== undefined) {
                node.setPosition(edge, inset);
            }
        }
    }

    const width = size('width');
    const height = size('height');
    const minWidth = size('minWidth');
    const minHeight = size('minHeight');
    const maxWidth = size('maxWidth');
    const maxHeight = size('maxHeight');

    for (const [value, set] of [
        [width, node.setWidth],
        [height, node.setHeight],
        [minWidth, node.setMinWidth],
        [minHeight, node.setMinHeight],
        [maxWidth, node.setMaxWidth],
        [maxHeight, node.setMaxHeight],
    ] as const) {
        if (value !== undefined) {
            set.call(node, value);
        }
    }
}

/** How one paragraph breaks in `limit` points: its line count and its widest line. */
function breakParagraph(
    paragraph: string,
    limit: number,
    widthOf: (words: string) => number,
): { readonly lines: number; readonly widest: number } {
    let lines = 1;
    let widest = 0;
    let line = '';

    const take = (next: string): void => {
        line = next;
        widest = Math.max(widest, widthOf(line));
    };

    const wrap = (): void => {
        lines += 1;
        line = '';
    };

    for (const word of paragraph.split(' ')) {
        let gap = line === '' ? '' : ' ';

        // A piece ends where the word may break. The hyphen is drawn only when the line does break there.
        const pieces = word.split(SOFT_HYPHEN);

        while (pieces.length > 0) {
            const whole = pieces.join('');

            if (widthOf(line + gap + whole) <= limit) {
                take(line + gap + whole);
                break;
            }

            let fitting = pieces.length - 1;

            while (fitting > 0 && widthOf(`${line}${gap}${pieces.slice(0, fitting).join('')}-`) > limit) {
                fitting -= 1;
            }

            if (fitting > 0) {
                take(`${line}${gap}${pieces.splice(0, fitting).join('')}-`);
                wrap();
            } else if (line !== '') {
                wrap();
            } else {
                // Not even one piece fits an empty line: React Native breaks it between two characters.
                const first = pieces[0] ?? '';
                let cut = first.length;

                while (cut > 1 && widthOf(first.slice(0, cut)) > limit) {
                    cut -= 1;
                }

                take(first.slice(0, cut));

                if (cut < first.length) {
                    pieces[0] = first.slice(cut);
                    wrap();
                } else {
                    pieces.shift();
                }
            }

            gap = '';
        }
    }

    return { lines, widest };
}

/** The face, size and leading a text is drawn in, read from the tree. A text without all three is refused. */
function fontOf(element: HTMLElement): { face: LoadedFace; fontSize: number; leading: number } {
    const family = resolvedStyle(element, 'fontFamily');
    const fontSize = resolvedStyle(element, 'fontSize');
    const leading = resolvedStyle(element, 'lineHeight');

    try {
        if (!fontSize.endsWith('px') || !leading.endsWith('px')) {
            throw new Error(`fontSize=${JSON.stringify(fontSize)}, lineHeight=${JSON.stringify(leading)}`);
        }

        return { face: asLoadedFace(family), fontSize: parseFloat(fontSize), leading: parseFloat(leading) };
    } catch (cause) {
        throw new Error(`yogaPageLayout cannot read the text ${JSON.stringify(element.textContent)}.`, { cause });
    }
}

/**
 * A text's measure: its words break as a paragraph does, in the face, size and leading the element is drawn in. A text
 * nested in it is measured in the outer text's font, which is all the pages here need.
 */
function textMeasure(element: HTMLElement): Parameters<YogaNode['setMeasureFunc']>[0] {
    const { face, fontSize, leading } = fontOf(element);
    const paragraphs = (element.textContent ?? '').split('\n');
    const widthOf = (words: string): number => measureTextWidth(words, face, fontSize);

    return (available) => {
        const limit = Number.isFinite(available) ? available : Number.POSITIVE_INFINITY;
        const broken = paragraphs.map((paragraph) => breakParagraph(paragraph, limit, widthOf));

        return {
            width: Math.max(...broken.map(({ widest }) => widest)),
            height: broken.reduce((sum, { lines }) => sum + lines, 0) * leading,
        };
    };
}

/** Whether an element draws words of its own, which makes it one text. */
const drawsText = (element: HTMLElement): boolean =>
    [...element.childNodes].some((child) => child instanceof Text && (child.textContent ?? '') !== '');

/** The element's boxes: a `display: contents` wrapper has none, so its children stand in its place. */
function boxesOf(element: Element): readonly HTMLElement[] {
    if (!(element instanceof HTMLElement) || resolvedStyle(element, 'display') === 'none') {
        return [];
    }

    return resolvedStyle(element, 'display') === 'contents' ? [...element.children].flatMap(boxesOf) : [element];
}

/**
 * Lays `root` out the way React Native's Yoga would.
 *
 * @sideEffect Creates and frees native Yoga nodes, and reads font files.
 * @param root - The outermost box.
 * @param size - The width, and optionally the height, the root is given.
 * @returns The box of any element of the tree. It throws for an element the layout does not hold.
 */
export function layOutPage(root: HTMLElement, size: PageSize): (element: Element) => LaidOutBox {
    const config = Yoga.Config.create();
    config.setErrata(Yoga.ERRATA_ALL);
    config.setPointScaleFactor(1);

    const nodes: [Element, YogaNode, Element | undefined][] = [];

    const build = (element: HTMLElement, parent: Element | undefined): YogaNode => {
        const node = Yoga.Node.create(config);
        nodes.push([element, node, parent]);
        applyStyle(node, element);

        if (drawsText(element)) {
            node.setMeasureFunc(textMeasure(element));
        } else {
            [...element.children].flatMap(boxesOf).forEach((child, index) => {
                node.insertChild(build(child, element), index);
            });
        }

        return node;
    };

    const tree = build(root, undefined);
    tree.setWidth(size.width);

    if (size.height !== undefined) {
        tree.setHeight(size.height);
    }

    tree.calculateLayout(size.width, size.height, Yoga.DIRECTION_LTR);

    const boxes = new Map<Element, LaidOutBox>();

    // Parents come before their children, so each parent's place in the root is already known.
    for (const [element, node, parent] of nodes) {
        const { left, top, width, height } = node.getComputedLayout();
        const origin = parent === undefined ? undefined : boxes.get(parent);

        boxes.set(element, {
            left: left + (origin?.left ?? 0),
            top: top + (origin?.top ?? 0),
            width,
            height,
        });
    }

    tree.freeRecursive();

    return (element) => {
        const box = boxes.get(element);

        if (box === undefined) {
            throw new Error('yogaPageLayout: the element is not in the tree it laid out.');
        }

        return box;
    };
}
