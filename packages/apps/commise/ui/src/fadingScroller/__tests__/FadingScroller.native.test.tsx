/**
 * The native `FadingScroller`, through react-native-web. React Native 0.86 is what gives a text its line boxes and a
 * view its place in the content, and neither runs here: the `Text` under `ScrollerText` is a stub that keeps its
 * `onTextLayout`, and `measureField` answers from the test's table. The line boxes are DERIVED from React Native 0.86's
 * source (`FontMetricsUtil.kt`, `RCTTextLayoutManager.mm`: `y` and `height` from the text's own top), not measured on a
 * phone.
 */
import { act, cleanup, screen } from '@testing-library/react';
import { formatRgb } from 'culori';
import { useEffect, useState, type ComponentProps, type FC } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { stubBoundingRects } from '../../testing/boundingRects.js';
import {
    fireScrollAndSettle,
    renderWithTamagui,
    resolvedColour,
    resolvedStyle,
} from '../../testing/tamaguiTesting.native.js';
import { role, roleDark } from '../../tokens/colors.js';
import { TextScaleContext } from '../../text/textScaleContext.native.js';
import { FadingScroller } from '../FadingScroller.native.js';
import { ScrollerControl } from '../ScrollerControl.native.js';
import { ScrollerArea } from '../ScrollerArea.native.js';
import { ScrollerHostContext, type ScrollerHost } from '../scrollerHostContext.native.js';
import { ScrollerText } from '../ScrollerText.native.js';

interface Line {
    readonly y: number;
    readonly height: number;
}

type TextLayoutHandler = (event: { nativeEvent: { lines: readonly Line[] } }) => void;

const textLayouts = new Map<string, TextLayoutHandler | undefined>();
const ownLayouts = new Map<string, (() => void) | undefined>();

/** A view's place in the content, by its text: [top, height]. */
let places: Partial<Record<string, readonly [number, number]>> = {};
let offset = 0;
let contentHeight = 300;

vi.mock('../../text/Text.native.js', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../../text/Text.native.js')>();

    return {
        ...actual,
        Text: ({
            onTextLayout,
            onLayout,
            ref,
            children,
            ...props
        }: ComponentProps<typeof actual.Text> & { onTextLayout?: TextLayoutHandler; onLayout?: () => void }) => {
            textLayouts.set(String(children), onTextLayout);
            ownLayouts.set(String(children), onLayout);

            return (
                <actual.Text {...props} ref={ref}>
                    {children}
                </actual.Text>
            );
        },
    };
});

/** While set, a measure's answer waits for it: the answer is from the moment of the call. */
let held: Promise<void> | null = null;

vi.mock('../../fieldReveal/measureField.native.js', () => ({
    revealScrollerOf: (node: object | null) => node,
    measureField: async (node: Element) => {
        const found = places[node.textContent];
        const answer = found ? { top: found[0] - offset, height: found[1], offset } : null;
        await held;

        return answer;
    },
}));

let restoreRects: () => void;

beforeEach(() => {
    textLayouts.clear();
    held = null;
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

/** Takes the second area, or only its text, out of the tree. */
let removeSecond: (what: 'text' | 'area') => void = vi.fn();

const Page: FC = () => {
    const [gone, setGone] = useState<'text' | 'area' | null>(null);

    useEffect(() => {
        removeSecond = setGone;
    }, []);

    return (
        <FadingScroller label="Step">
            <ScrollerArea ground="readingGround">
                <ScrollerText>Simmer the sauce</ScrollerText>
            </ScrollerArea>
            {gone === 'area' ? null : (
                <ScrollerArea ground="paperRaised">
                    {gone === 'text' ? null : <ScrollerText>Then drain</ScrollerText>}
                </ScrollerArea>
            )}
        </FadingScroller>
    );
};

async function mount(scheme: 'light' | 'dark' = 'light') {
    const result = renderWithTamagui(<Page />, scheme);

    await settle();

    return result;
}

/** Makes a change and lets what it queued run. */
const settle = (change: () => void = () => undefined): Promise<void> =>
    act(() => {
        change();

        return Promise.resolve();
    });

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
        throw new Error(`no edge ${String(index)}`);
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
    await settle();
}

const layText = async (text: string, lines: readonly Line[]): Promise<void> => {
    await settle(() => {
        textLayouts.get(text)?.({ nativeEvent: { lines } });
    });
};

describe('FadingScroller (native)', () => {
    it('fades only the bottom at rest, in the colour of the area under it', async () => {
        const { container } = await mount();
        expect(edges(container)).toHaveLength(1);
        expect(fadeOf(container, 0)).toContain('to top, var(--readingGround)');
    });

    // This lane builds Tamagui for the web, where a token is its theme variable: the cover shows the value the variable
    // holds, and the fade names the same variable. The native build's resolution inside `backgroundImage` is Tamagui's.
    it.each(['light', 'dark'] as const)('draws the fade and the cover in the area’s role, in %s', async (scheme) => {
        const { container } = await mount(scheme);
        const value = (scheme === 'light' ? role : roleDark).readingGround;

        expect(fadeOf(container, 0)).toBe('linear-gradient(to top, var(--readingGround), transparent)');
        expect(resolvedColour(layersOf(container, 0).cover, 'backgroundColor')).toBe(formatRgb(value));
    });

    it('lets its content fill the frame, so a ground that ends the content reaches the bottom', () => {
        const { container } = renderWithTamagui(
            <FadingScroller label="Step">
                <ScrollerArea ground="paperCalm">
                    <ScrollerText typeRole="body">Coming</ScrollerText>
                </ScrollerArea>
            </FadingScroller>,
            'light',
        );
        const scroll = [...container.querySelectorAll('div')].find(
            (node) => getComputedStyle(node).overflowY === 'auto',
        );
        const content = scroll?.firstElementChild ?? document.body;

        expect(resolvedStyle(content, 'flexGrow')).toBe('1');
        expect(resolvedStyle(content.firstElementChild ?? document.body, 'flexGrow')).toBe('1');
    });

    it.each(['light', 'dark'] as const)('paints an amber area in the ringing role, in %s', (scheme) => {
        const { container } = renderWithTamagui(
            <FadingScroller label="Timers">
                <ScrollerArea ground="ringing">
                    <ScrollerText typeRole="body">Done</ScrollerText>
                </ScrollerArea>
            </FadingScroller>,
            scheme,
        );
        const scroll = [...container.querySelectorAll('div')].find(
            (node) => getComputedStyle(node).overflowY === 'auto',
        );
        const area = scroll?.firstElementChild?.firstElementChild ?? document.body;

        expect(resolvedColour(area, 'backgroundColor')).toBe(formatRgb((scheme === 'light' ? role : roleDark).ringing));
        expect(resolvedStyle(area, 'flexGrow')).not.toBe('1');
    });

    it('takes no taps at an edge', async () => {
        const { container } = await mount();

        expect(resolvedStyle(layersOf(container, 0).edge, 'pointerEvents')).toBe('none');
    });

    it('gives each edge its own colour, and follows a scroll', async () => {
        const { container } = await mount();

        await scrollTo(container, 100);
        expect(fadeOf(container, 0)).toContain('var(--readingGround)');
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

    it('places the lines again when a text moves while it is scrolled', async () => {
        const { container } = await mount();
        await layText('Simmer the sauce', [{ y: 60, height: 30 }]);
        await layText('Then drain', [{ y: 20, height: 30 }]);
        await scrollTo(container, 80);

        places = { 'Simmer the sauce': [3, 150], 'Then drain': [155, 150] };
        await settle(() => {
            ownLayouts.forEach((layout) => {
                layout?.();
            });
        });

        // The first line is now 63..93 and shows 13 px; the second is 175..205 and shows 5.
        expect([coverHeight(container, 0), coverHeight(container, 1)]).toEqual(['13px', '5px']);
    });

    it('measures an area again when only the content’s height changes', async () => {
        const setArea = vi.fn();
        const host: ScrollerHost = {
            scroller: { getNativeScrollRef: () => null, scrollTo: () => undefined },
            contentHeight: 300,
            layouts: 0,
            remeasure: vi.fn(),
            setLines: vi.fn(),
            setArea,
        };
        let grow: (height: number) => void = vi.fn();

        const Host: FC = () => {
            const [height, setHeight] = useState(300);

            useEffect(() => {
                grow = setHeight;
            }, []);

            return (
                <ScrollerHostContext value={{ ...host, contentHeight: height }}>
                    <ScrollerArea ground="readingGround">
                        <ScrollerText>Simmer the sauce</ScrollerText>
                    </ScrollerArea>
                </ScrollerHostContext>
            );
        };

        renderWithTamagui(<Host />, 'light');
        await settle();

        places = { 'Simmer the sauce': [40, 150] };
        await settle(() => {
            grow(340);
        });

        expect(setArea).toHaveBeenLastCalledWith(expect.any(String), { top: 40, bottom: 190, ground: 'readingGround' });
    });

    it('reports a control as a box with no ground, and none of its text as a line', async () => {
        const setArea = vi.fn();
        const setLines = vi.fn();
        const host: ScrollerHost = {
            scroller: { getNativeScrollRef: () => null, scrollTo: () => undefined },
            contentHeight: 300,
            layouts: 0,
            remeasure: vi.fn(),
            setLines,
            setArea,
        };
        places = { Start: [200, 50] };

        renderWithTamagui(
            <ScrollerHostContext value={host}>
                <ScrollerControl>
                    <ScrollerText>Start</ScrollerText>
                </ScrollerControl>
            </ScrollerHostContext>,
            'light',
        );
        await act(() => Promise.resolve());
        await layText('Start', [{ y: 0, height: 30 }]);

        expect(setArea).toHaveBeenLastCalledWith(expect.any(String), { top: 200, bottom: 250, ground: null });
        expect(setLines).not.toHaveBeenCalled();
    });

    it('forgets the lines of a text that goes', async () => {
        places = { 'Simmer the sauce': [0, 150], 'Then drain': [70, 30] };
        const { container } = await mount();
        await layText('Then drain', [{ y: 20, height: 30 }]);
        expect(coverHeight(container, 0)).toBe('10px');

        await settle(() => {
            removeSecond('text');
        });

        expect(coverHeight(container, 0)).toBe('0px');
    });

    it('forgets an area that goes', async () => {
        const { container } = await mount();
        await scrollTo(container, 100);
        expect(edges(container)).toHaveLength(2);

        await settle(() => {
            removeSecond('area');
        });

        // Nothing lies under the bottom edge any more.
        expect(edges(container)).toHaveLength(1);
    });

    it('starts the fade where the cover ends, so that no hard line shows', async () => {
        const { container } = await mount();

        // At rest the view is 0..100: a line at y 85 of the first text shows 15 of 40 px.
        await layText('Simmer the sauce', [{ y: 85, height: 40 }]);

        expect(coverHeight(container, 0)).toBe('15px');
        expect(resolvedStyle(layersOf(container, 0).fade, 'bottom')).toBe('15px');
    });

    it('fades over 12 px after a covered line, so the last whole line stays easy to read, and over 28 else', async () => {
        const { container } = await mount();
        const fadeLength = () => resolvedStyle(layersOf(container, 0).fade, 'height');

        await layText('Simmer the sauce', [{ y: 60, height: 30 }]);
        expect(fadeLength()).toBe('28px');

        await layText('Simmer the sauce', [{ y: 85, height: 40 }]);
        expect(fadeLength()).toBe('12px');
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

    it('measures every text again when any one of them lays out', async () => {
        const { container } = await mount();
        await layText('Then drain', [{ y: 20, height: 30 }]);
        await scrollTo(container, 80);

        places = { 'Simmer the sauce': [0, 150], 'Then drain': [155, 150] };
        await settle(() => {
            ownLayouts.get('Simmer the sauce')?.();
        });

        // The second text did not lay out: only its place in the scroller changed. Its line is 175..205.
        expect(coverHeight(container, -1)).toBe('5px');
    });

    it('drops the answer of a measure that a later one replaced', async () => {
        const { container } = await mount();
        await layText('Simmer the sauce', [{ y: 85, height: 40 }]);
        let release: () => void = () => undefined;
        held = new Promise((resolve) => {
            release = resolve;
        });
        places = { 'Simmer the sauce': [20, 150], 'Then drain': [150, 150] };
        await settle(() => {
            ownLayouts.get('Simmer the sauce')?.();
        });

        held = null;
        places = { 'Simmer the sauce': [0, 150], 'Then drain': [150, 150] };
        await settle(() => {
            ownLayouts.get('Simmer the sauce')?.();
        });
        await settle(() => {
            release();
        });

        expect(coverHeight(container, 0)).toBe('15px');
    });

    it('starts the top fade where the top cover ends, and runs it downward', async () => {
        const { container } = await mount();
        await layText('Simmer the sauce', [{ y: 60, height: 30 }]);
        await scrollTo(container, 80);

        expect(resolvedStyle(layersOf(container, 0).fade, 'top')).toBe('10px');
        expect(fadeOf(container, 0)).toBe('linear-gradient(to bottom, var(--readingGround), transparent)');
    });

    it('lengthens the fade with the cook’s text size', async () => {
        const { container } = renderWithTamagui(
            <TextScaleContext.Provider textScale={2}>
                <Page />
            </TextScaleContext.Provider>,
            'light',
        );
        await settle();

        expect(resolvedStyle(layersOf(container, 0).fade, 'height')).toBe('40px');
    });

    it('stops lengthening the fade where the text stops growing, at twice its size', async () => {
        const { container } = renderWithTamagui(
            <TextScaleContext.Provider textScale={3}>
                <Page />
            </TextScaleContext.Provider>,
            'light',
        );
        await settle();

        expect(resolvedStyle(layersOf(container, 0).fade, 'height')).toBe('40px');
    });

    it('still calls the caller’s layout handler of a text', () => {
        const onLayout = vi.fn();
        renderWithTamagui(<ScrollerText onLayout={onLayout}>Alone</ScrollerText>, 'light');

        act(() => ownLayouts.get('Alone')?.());

        expect(onLayout).toHaveBeenCalledOnce();
    });
});
