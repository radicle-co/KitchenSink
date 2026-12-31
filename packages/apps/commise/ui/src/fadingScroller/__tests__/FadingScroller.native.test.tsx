/**
 * The native `FadingScroller`, through react-native-web. React Native 0.86 is what gives a text its line boxes and a
 * view its place in the content, and neither runs here: the `Text` under `ScrollerText` is a stub that keeps its
 * `onTextLayout`, and `measureField` answers from the test's table. The line boxes are DERIVED from React Native 0.86's
 * source (`FontMetricsUtil.kt`, `RCTTextLayoutManager.mm`: `y` and `height` from the text's own top), not measured on a
 * phone.
 */
import { act, cleanup, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { stubBoundingRects } from '../../testing/boundingRects.js';
import { fireScrollAndSettle, renderWithTamagui, resolvedStyle } from '../../testing/tamaguiTesting.native.js';
import { role, roleDark } from '../../tokens/colors.js';
import { FadingScroller } from '../FadingScroller.native.js';
import { ScrollerArea } from '../ScrollerArea.native.js';
import { ScrollerText } from '../ScrollerText.native.js';

interface Line {
    readonly y: number;
    readonly height: number;
}

const textLayouts = new Map<string, (event: { nativeEvent: { lines: readonly Line[] } }) => void>();

/** A view's place in the content, by its text: [top, height]. */
let places: Record<string, readonly [number, number]> = {};
let offset = 0;

vi.mock('../../text/Text.native.js', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../../text/Text.native.js')>();

    return {
        ...actual,
        Text: ({ onTextLayout, ref, children, ...props }: ComponentProps<typeof actual.Text>) => {
            textLayouts.set(String(children), onTextLayout as never);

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
    // The first area holds one text, the second starts at 150 and holds the other.
    places = { 'Simmer the sauceThen drain': [0, 300], 'Simmer the sauce': [0, 150], 'Then drain': [150, 150] };
    places['Simmer the sauce'] = [0, 150];
    restoreRects = stubBoundingRects((element) => {
        if (!(element instanceof HTMLElement)) {
            return undefined;
        }

        if (element.style.overflowY === 'auto') {
            return { width: 300, height: 100 };
        }

        return element.parentElement?.style.overflowY === 'auto' ? { width: 300, height: 300 } : undefined;
    });
});

afterEach(() => {
    cleanup();
    restoreRects();
});

async function mount(scheme: 'light' | 'dark' = 'light') {
    const result = renderWithTamagui(
        <FadingScroller label="Step">
            <ScrollerArea ground="paper">
                <ScrollerText>Simmer the sauce</ScrollerText>
            </ScrollerArea>
            <ScrollerArea ground="canvas">
                <ScrollerText>Then drain</ScrollerText>
            </ScrollerArea>
        </FadingScroller>,
        scheme,
    );

    await act(async () => undefined);

    return result;
}

const scroller = (container: HTMLElement): HTMLElement =>
    container.querySelector<HTMLElement>('[style*="overflow-y"]') ??
    ([...container.querySelectorAll<HTMLElement>('div')].find(
        (element) => getComputedStyle(element).overflowY === 'auto',
    ) as HTMLElement);

/** The edge layers: [fade, cover] of each, top first where both show. */
const edges = (container: HTMLElement): HTMLElement[] =>
    [...container.querySelectorAll<HTMLElement>('[aria-hidden="true"]')].filter(
        (element) => element.childElementCount === 2,
    );

const fadeOf = (edge: HTMLElement): string => resolvedStyle(edge.firstElementChild as Element, 'backgroundImage');

const coverHeight = (edge: HTMLElement): string => resolvedStyle(edge.lastElementChild as Element, 'height');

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
        const [bottom, ...rest] = edges(container);

        expect(rest).toEqual([]);
        expect(fadeOf(bottom as HTMLElement)).toContain('paper');
    });

    it.each(['light', 'dark'] as const)('resolves the ground’s role in %s', async (scheme) => {
        const { container } = await mount(scheme);
        const value = (scheme === 'light' ? role : roleDark).paper;

        expect(fadeOf(edges(container)[0] as HTMLElement)).toContain(value);
    });

    it('gives each edge its own colour, and follows a scroll', async () => {
        const { container } = await mount();

        await scrollTo(container, 100);
        const [top, bottom] = edges(container);

        expect(fadeOf(top as HTMLElement)).toContain('paper');
        expect(fadeOf(bottom as HTMLElement)).toContain('canvas');
    });

    it('covers a line by its text’s place in the content, at a scroll offset', async () => {
        const { container } = await mount();

        // The second text stands at 150: its line at y 20 is 170..200. At offset 80 it shows 10 of 30 px.
        await layText('Then drain', [{ y: 20, height: 30 }]);
        await scrollTo(container, 80);

        expect(coverHeight(edges(container).at(-1) as HTMLElement)).toBe('10px');
    });

    it('is a plain text outside a scroller', () => {
        renderWithTamagui(<ScrollerText>Alone</ScrollerText>, 'light');

        expect(screen.getByText('Alone')).toBeTruthy();
    });
});
