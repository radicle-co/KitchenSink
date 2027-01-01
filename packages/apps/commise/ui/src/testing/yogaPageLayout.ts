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
 * A wrapped text has the width of its widest line, as on iOS; Android answers the whole width it was given.
 */
import Yoga, { type Node as YogaNode } from 'yoga-layout';

import { BREAKS, ZERO_WIDTH_SPACE } from '../lineFit/breaks.js';
import { asLoadedFace, measureTextWidth, type LoadedFace } from './measureText.js';
import { resolvedStyle, tamaguiFlexOf, type StyleProperty } from './tamaguiTesting.native.js';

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

    if (!/^-?(?:\d+|\d*\.\d+)(?:px)?$/u.test(value)) {
        throw new Error(`yogaPageLayout cannot model ${property}=${JSON.stringify(value)}.`);
    }

    return Number.parseFloat(value);
}

type Length = number | `${number}%`;

const isPercent = (value: string): value is `${number}%` => value.endsWith('%');

/** Reads a length: points, a percentage string, `'auto'`, or `undefined` when nothing is set. */
function lengthOf(property: string, value: string): Length | 'auto' | undefined {
    if (value === '' || value === 'none' || value === 'normal') {
        return undefined;
    }

    let length: Length | 'auto' = 'auto';

    if (isPercent(value)) {
        numberOf(property, value.slice(0, -1), 0);
        length = value;
    } else if (value !== 'auto') {
        length = numberOf(property, value, 0);
    }

    return length;
}

const ALIGN = {
    center: Yoga.ALIGN_CENTER,
    'flex-start': Yoga.ALIGN_FLEX_START,
    stretch: Yoga.ALIGN_STRETCH,
    normal: Yoga.ALIGN_STRETCH,
    '': Yoga.ALIGN_STRETCH,
} as const;

/** The styles that move a box or a word and that this helper does not model, with the values that change nothing. */
const NEUTRAL: readonly (readonly [StyleProperty, readonly string[]])[] = [
    ['alignContent', ['', 'normal', 'flex-start']],
    ['letterSpacing', ['', 'normal', '0px']],
    ['textTransform', ['', 'none']],
    ['boxSizing', ['', 'border-box']],
];

/** Refuses the styles that change a layout in a way this helper does not model. */
function refuseUnmodelled(element: HTMLElement): void {
    const computed = getComputedStyle(element);
    const clamp = computed.getPropertyValue('-webkit-line-clamp');

    if (clamp !== '' || computed.textOverflow === 'ellipsis') {
        throw new Error(`yogaPageLayout cannot model a line clamp: ${JSON.stringify(element.textContent)}.`);
    }

    for (const [property, neutral] of NEUTRAL) {
        const value = resolvedStyle(element, property);

        if (!neutral.includes(value)) {
            throw new Error(`yogaPageLayout cannot model ${property}=${JSON.stringify(value)}.`);
        }
    }

    const position = resolvedStyle(element, 'position');

    if (position === 'fixed' || position === 'sticky') {
        throw new Error(`yogaPageLayout cannot model position=${JSON.stringify(position)}.`);
    }

    const flowOnly = position === 'absolute' ? [] : (['left', 'right', 'top', 'bottom'] as const);

    for (const property of [...flowOnly, 'aspectRatio' as const]) {
        const value = resolvedStyle(element, property);

        if (value !== '' && value !== 'auto') {
            throw new Error(`yogaPageLayout cannot model ${property}=${JSON.stringify(value)}.`);
        }
    }
}

/** How an element clips: a scroller's content is measured with no limit, as React Native measures it. */
function overflowOf(element: HTMLElement): Parameters<YogaNode['setOverflow']>[0] {
    const values = [resolvedStyle(element, 'overflowX'), resolvedStyle(element, 'overflowY')];

    if (values.some((value) => value === 'auto' || value === 'scroll')) {
        return Yoga.OVERFLOW_SCROLL;
    }

    return values.includes('hidden') ? Yoga.OVERFLOW_HIDDEN : Yoga.OVERFLOW_VISIBLE;
}

const readerOf =
    (element: HTMLElement) =>
    (property: StyleProperty): string =>
        resolvedStyle(element, property);

/** A length that cannot be `auto`. */
function sizeOf(element: HTMLElement, property: StyleProperty): Length | undefined {
    const value = lengthOf(property, resolvedStyle(element, property));

    return value === 'auto' ? undefined : value;
}

/** Which way a box runs, and where it places what it holds and itself. */
function applyAlignment(node: YogaNode, element: HTMLElement): void {
    const read = readerOf(element);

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
}

/** How a box grows, shrinks and spaces its children. */
function applyFlex(node: YogaNode, element: HTMLElement): void {
    const read = readerOf(element);
    const flex = tamaguiFlexOf(element);

    if (flex === undefined) {
        node.setFlexGrow(numberOf('flexGrow', read('flexGrow'), 0));
        node.setFlexShrink(numberOf('flexShrink', read('flexShrink'), 0));
    } else {
        if (flex < 0 || !['', '0'].includes(read('flexGrow'))) {
            throw new Error(`yogaPageLayout cannot model the flex ${String(flex)} with flexGrow=${read('flexGrow')}.`);
        }

        node.setFlex(flex);
    }

    const basis = lengthOf('flexBasis', read('flexBasis'));

    if (basis !== undefined && basis !== 'auto') {
        node.setFlexBasis(basis);
    }

    node.setGap(Yoga.GUTTER_COLUMN, numberOf('columnGap', read('columnGap'), 0));
    node.setGap(Yoga.GUTTER_ROW, numberOf('rowGap', read('rowGap'), 0));
}

/** The padding, border and margin of each edge. */
function applyEdges(node: YogaNode, element: HTMLElement): void {
    const read = readerOf(element);

    for (const [edge, side] of [
        [Yoga.EDGE_LEFT, 'Left'],
        [Yoga.EDGE_RIGHT, 'Right'],
        [Yoga.EDGE_TOP, 'Top'],
        [Yoga.EDGE_BOTTOM, 'Bottom'],
    ] as const) {
        node.setPadding(edge, numberOf(`padding${side}`, read(`padding${side}`), 0));
        node.setBorder(edge, numberOf(`border${side}Width`, read(`border${side}Width`), 0));

        const margin = lengthOf(`margin${side}`, read(`margin${side}`));

        if (margin !== undefined) {
            node.setMargin(edge, margin);
        }
    }
}

/** Where an absolute box stands. */
function applyInset(node: YogaNode, element: HTMLElement): void {
    if (resolvedStyle(element, 'position') !== 'absolute') {
        return;
    }

    node.setPositionType(Yoga.POSITION_TYPE_ABSOLUTE);

    for (const [edge, property] of [
        [Yoga.EDGE_LEFT, 'left'],
        [Yoga.EDGE_RIGHT, 'right'],
        [Yoga.EDGE_TOP, 'top'],
        [Yoga.EDGE_BOTTOM, 'bottom'],
    ] as const) {
        const inset = sizeOf(element, property);

        if (inset !== undefined) {
            node.setPosition(edge, inset);
        }
    }
}

/** An icon stand-in is an empty box, so it takes the room of the size it was drawn with, 24 as Lucide's default is. */
function applyGlyph(node: YogaNode, element: HTMLElement): void {
    if (element.dataset['commiseStub'] === 'icon') {
        const size = Number(element.dataset['iconSize'] ?? 24);

        node.setWidth(size);
        node.setHeight(size);
    }
}

/** The width and height a box declares, and their limits. */
function applySizes(node: YogaNode, element: HTMLElement): void {
    const setters: readonly (readonly [StyleProperty, (value: Length) => void])[] = [
        [
            'width',
            (value) => {
                node.setWidth(value);
            },
        ],
        [
            'height',
            (value) => {
                node.setHeight(value);
            },
        ],
        [
            'minWidth',
            (value) => {
                node.setMinWidth(value);
            },
        ],
        [
            'minHeight',
            (value) => {
                node.setMinHeight(value);
            },
        ],
        [
            'maxWidth',
            (value) => {
                node.setMaxWidth(value);
            },
        ],
        [
            'maxHeight',
            (value) => {
                node.setMaxHeight(value);
            },
        ],
    ];

    for (const [property, set] of setters) {
        const value = sizeOf(element, property);

        if (value !== undefined) {
            set(value);
        }
    }
}

/** Applies the flex style an element declares to a node. */
export function applyStyle(node: YogaNode, element: HTMLElement): void {
    refuseUnmodelled(element);
    node.setOverflow(overflowOf(element));
    applyAlignment(node, element);
    applyFlex(node, element);
    applyEdges(node, element);
    applyInset(node, element);
    applySizes(node, element);
    applyGlyph(node, element);
}

/**
 * The words of a paragraph, each with the space before it. The capture leaves what separates two words at the odd
 * places; a zero-width space separates them too.
 */
const wordsOf = (paragraph: string): readonly { readonly word: string; readonly space: string }[] =>
    paragraph.split(BREAKS).flatMap((part, at, parts) =>
        at % 2 === 1
            ? []
            : part.split(ZERO_WIDTH_SPACE).map((word, within) => ({
                  word,
                  space: within === 0 ? (parts[at - 1] ?? '') : '',
              })),
    );

/** One step of placing a word: what goes on the line, whether the line then ends, and what is left of the word. */
interface Step {
    readonly text?: string;
    readonly wraps: boolean;
    readonly rest: readonly string[];
}

/** Not even one piece fits an empty line, so React Native breaks it between two characters. */
function cutPiece(pieces: readonly string[], limit: number, widthOf: (words: string) => number): Step {
    const [first = '', ...others] = pieces;
    let cut = first.length;

    while (cut > 1 && widthOf(first.slice(0, cut)) > limit) {
        cut -= 1;
    }

    const wraps = cut < first.length;

    return { text: first.slice(0, cut), wraps, rest: wraps ? [first.slice(cut), ...others] : others };
}

/**
 * The next step for the pieces of a word, after `start`. A piece ends where the word may break, and the hyphen is drawn
 * only when the line does break there.
 */
function placePieces(
    start: string,
    pieces: readonly string[],
    emptyLine: boolean,
    limit: number,
    widthOf: (words: string) => number,
): Step {
    const whole = `${start}${pieces.join('')}`;

    if (widthOf(whole) <= limit) {
        return { text: whole, wraps: false, rest: [] };
    }

    for (let fitting = pieces.length - 1; fitting > 0; fitting -= 1) {
        const text = `${start}${pieces.slice(0, fitting).join('')}-`;

        if (widthOf(text) <= limit) {
            return { text, wraps: true, rest: pieces.slice(fitting) };
        }
    }

    return emptyLine ? cutPiece(pieces, limit, widthOf) : { wraps: true, rest: pieces };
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

    for (const { word, space } of wordsOf(paragraph)) {
        let gap = line === '' ? '' : space;
        let pieces: readonly string[] = word.split(SOFT_HYPHEN);

        while (pieces.length > 0) {
            const step = placePieces(`${line}${gap}`, pieces, line === '', limit, widthOf);

            if (step.text !== undefined) {
                line = step.text;
                widest = Math.max(widest, widthOf(line));
            }

            if (step.wraps) {
                lines += 1;
                line = '';
            }

            pieces = step.rest;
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

/** The element's boxes: a `display: contents` wrapper has none, so its children stand in its place. */
function boxesOf(element: Element): readonly HTMLElement[] {
    if (element instanceof SVGElement) {
        throw new Error('yogaPageLayout cannot model an svg, which has no box here.');
    }

    if (!(element instanceof HTMLElement) || resolvedStyle(element, 'display') === 'none') {
        return [];
    }

    return resolvedStyle(element, 'display') === 'contents' ? [...element.children].flatMap(boxesOf) : [element];
}

/** Whether an element is drawn as a text: a design-system or React Native text, or loose words of its own. */
const drawsText = (element: HTMLElement): boolean =>
    [...element.classList].some((name) => name === 'is_Text' || name.startsWith('css-text')) ||
    [...element.childNodes].some((child) => child instanceof Text && child.textContent !== '');

/** Refuses what a text holds that its own measure would get wrong: a box, or words in another face or size. */
function refuseInText(element: HTMLElement, font: { face: LoadedFace; fontSize: number }): void {
    for (const child of [...element.children].flatMap(boxesOf)) {
        if (!drawsText(child)) {
            throw new Error(
                `yogaPageLayout cannot model a box inside the text ${JSON.stringify(element.textContent)}.`,
            );
        }

        refuseUnmodelled(child);

        const inner = fontOf(child);

        if (inner.face !== font.face || inner.fontSize !== font.fontSize) {
            throw new Error(`yogaPageLayout cannot model a nested text ${JSON.stringify(child.textContent)}.`);
        }

        refuseInText(child, font);
    }
}

/** A text's measure: its words break as a paragraph does, in the face, size and leading the element is drawn in. */
function textMeasure(element: HTMLElement): Parameters<YogaNode['setMeasureFunc']>[0] {
    const { face, fontSize, leading } = fontOf(element);
    refuseInText(element, { face, fontSize });
    const paragraphs = element.textContent.split('\n');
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
                if (
                    resolvedStyle(element, 'position') === 'static' &&
                    resolvedStyle(child, 'position') === 'absolute'
                ) {
                    throw new Error('yogaPageLayout cannot model an absolute child of a static box.');
                }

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
