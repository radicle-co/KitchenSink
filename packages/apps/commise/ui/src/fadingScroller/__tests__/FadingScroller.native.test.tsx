/**
 * The native `FadingScroller`, through react-native-web. React Native 0.86 is what gives a text its line boxes and a
 * view its place in the content, and neither runs here: the `Text` under `ScrollerText` is a stub that keeps its
 * `onTextLayout`, and `measureField` answers from the test's table. The line boxes are DERIVED from React Native 0.86's
 * source (`FontMetricsUtil.kt`, `RCTTextLayoutManager.mm`: `y` and `height` from the text's own top), not measured on a
 * phone.
 */
import { act, cleanup, screen } from '@testing-library/react';
import { formatRgb } from 'culori';
import type { ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { stubBoundingRects } from '../../testing/boundingRects.js';
import {
    fireScrollAndSettle,
    renderWithTamagui,
    resolvedColour,
    resolvedStyle,
} from '../../testing/tamaguiTesting.native.js';
import { role, roleDark } from '../../tokens/colors.js';
import { FadingScroller } from '../FadingScroller.native.js';
import { ScrollerArea } from '../ScrollerArea.native.js';
import { ScrollerText } from '../ScrollerText.native.js';

interface Line {
    readonly y: number;
    readonly height: number;
}

type TextLayoutHandler = (event: { nativeEvent: { lines: readonly Line[] } }) => void;

const textLayouts = new Map<string, TextLayoutHandler | undefined>();

/** A view's place in the content, by its text: [top, height]. */
let places: Record<string, readonly [number, number]> = {};
let offset = 0;
let contentHeight = 300;

vi.mock('../../text/Text.native.js', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../../text/Text.native.js')>();

    return {
        ...actual,
        Text: ({
            onTextLayout,
            ref,
            children,
            ...props
        }: ComponentProps<typeof actual.Text> & { onTextLayout?: TextLayoutHandler }) => {
            textLayouts.set(String(children), onTextLayout);

            return (
                <actual.Text {...props} ref={ref}>
                    {children}
                </actual.Text>
            );
        },
    };
});

vi.mock('../../fieldReveal/measureField.native.js', () => ({
    revealScrollerOf: (node: object | null) => node,
    measureField: (node: Element) => {
        const found = places[node.textContent ?? ''];

        return Promise.resolve(found ? { top: found[0] - offset, height: found[1], offset } : null);
    },
}));

let restoreRects: () => void;

beforeEach(() => {
    textLayouts.clear();
    offset = 0;
    contentHeight = 300;
    // The first area holds one text, the second starts at 150 and holds the other.
    places = { 'Simmer the sauce': [0, 150], 'Then drain': [150, 150] };
    // A Fabric host view has `measureLayout`; a DOM node has none. `measureField` is mocked, so it is never called.
    Object.assign(HTMLElement.prototype, { measureLayout: () => undefined });
    restoreRects = stubBoundingRects((element) => {
        if (!(element instanceof HTMLElement)) {
            return undefined;
        }

        if (element.style.overflowY === 'auto') {
            return { width: 300, height: 100 };
        }

        return element.parentElement?.style.overflowY === 'auto' ? { width: 300, height: contentHeight } : undefined;
    });
});

afterEach(() => {
    cleanup();
    restoreRects();
    Reflect.deleteProperty(HTMLElement.prototype, 'measureLayout');
});

async function mount(scheme: 'light' | 'dark' = 'light') {
    const result = renderWithTamagui(
        <FadingScroller label="Step">
            <ScrollerArea ground="paper">
                <ScrollerText>Simmer the sauce</ScrollerText>
            </ScrollerArea>
            <ScrollerArea ground="paperRaised">
                <ScrollerText>Then drain</ScrollerText>
            </ScrollerArea>
        </FadingScroller>,
        scheme,
    );

    await act(async () => undefined);

    return result;
}

/** The first element that scrolls vertically. */
function scroller(container: HTMLElement): HTMLElement {
    const found = [...container.querySelectorAll('div')].find((element) => element.style.overflowY === 'auto');

    if (found === undefined) {
        throw new Error('no scroller was rendered');
    }

    return found;
}

/** The edge layers: [fade, cover] of each, top first where both show. */
const edges = (container: HTMLElement): HTMLElement[] =>
    [...container.querySelectorAll<HTMLElement>('[aria-hidden="true"]')].filter(
        (element) => element.childElementCount === 2,
    );

/** The fade and the cover of the `index`th edge layer, top first; negative counts from the end. */
function layersOf(container: HTMLElement, index: number): { edge: Element; fade: Element; cover: Element } {
    const edge = edges(container).at(index);
    const fade = edge?.firstElementChild;
    const cover = edge?.lastElementChild;

    if (!edge || !fade || !cover) {
        throw new Error(`no edge ${index}`);
    }

    return { edge, fade, cover };
}

const fadeOf = (container: HTMLElement, index: number): string =>
    resolvedStyle(layersOf(container, index).fade, 'backgroundImage');

const coverHeight = (container: HTMLElement, index: number): string =>
    resolvedStyle(layersOf(container, index).cover, 'height');

async function scrollTo(container: HTMLElement, y: number): Promise<void> {
    offset = y;
    const node = scroller(container);

    node.scrollTop = y;
    fireScrollAndSettle(node);
    await act(async () => undefined);
}

const layText = async (text: string, lines: readonly Line[]): Promise<void> => {
    await act(async () => textLayouts.get(text)?.({ nativeEvent: { lines } }));
};

describe('FadingScroller (native)', () => {
    it('fades only the bottom at rest, in the colour of the area under it', async () => {
        const { container } = await mount();
        expect(edges(container)).toHaveLength(1);
        expect(fadeOf(container, 0)).toContain('to top, var(--paper)');
    });

    // This lane builds Tamagui for the web, where a token is its theme variable: the cover shows the value the variable
    // holds, and the fade names the same variable. The native build's resolution inside `backgroundImage` is Tamagui's.
    it.each(['light', 'dark'] as const)('draws the fade and the cover in the area’s role, in %s', async (scheme) => {
        const { container } = await mount(scheme);
        const value = (scheme === 'light' ? role : roleDark).paper;

        expect(fadeOf(container, 0)).toBe('linear-gradient(to top, var(--paper), transparent)');
        expect(resolvedColour(layersOf(container, 0).cover, 'backgroundColor')).toBe(formatRgb(value));
    });

    it('takes no taps at an edge', async () => {
        const { container } = await mount();

        expect(resolvedStyle(layersOf(container, 0).edge, 'pointerEvents')).toBe('none');
    });

    it('gives each edge its own colour, and follows a scroll', async () => {
        const { container } = await mount();

        await scrollTo(container, 100);
        expect(fadeOf(container, 0)).toContain('var(--paper)');
        expect(fadeOf(container, 1)).toContain('paperRaised');
    });

    it('covers a line at each edge by its own text’s place in the content, at a scroll offset', async () => {
        const { container } = await mount();

        // At offset 80 the view is 80..180. The first text stands at 0: its line at y 60 shows 10 of 30 px at the top.
        // The second stands at 150: its line at y 20 is 170..200 and shows 10 px at the bottom.
        await layText('Simmer the sauce', [{ y: 60, height: 30 }]);
        await layText('Then drain', [{ y: 20, height: 30 }]);
        await scrollTo(container, 80);

        expect([coverHeight(container, 0), coverHeight(container, 1)]).toEqual(['10px', '10px']);
    });

    it('starts the fade where the cover ends, so that no hard line shows', async () => {
        const { container } = await mount();

        // At rest the view is 0..100: a line at y 85 of the first text shows 15 of 40 px.
        await layText('Simmer the sauce', [{ y: 85, height: 40 }]);

        expect(coverHeight(container, 0)).toBe('15px');
        expect(resolvedStyle(layersOf(container, 0).fade, 'bottom')).toBe('15px');
    });

    it('has no edge while the content fits', async () => {
        contentHeight = 100;
        const { container } = await mount();

        expect(edges(container)).toEqual([]);
    });

    it('still calls the caller’s handler and ref of a text', () => {
        const onTextLayout = vi.fn();
        const ref = vi.fn();

        renderWithTamagui(
            <ScrollerText ref={ref} onTextLayout={onTextLayout}>
                Alone
            </ScrollerText>,
            'light',
        );
        const event = { nativeEvent: { lines: [] } };

        act(() => textLayouts.get('Alone')?.(event));

        expect(onTextLayout).toHaveBeenCalledWith(event);
        expect(ref).toHaveBeenCalledWith(screen.getByText('Alone'));
    });

    it('is a plain text outside a scroller', () => {
        renderWithTamagui(<ScrollerText>Alone</ScrollerText>, 'light');

        expect(screen.getByText('Alone')).toBeTruthy();
    });
});
