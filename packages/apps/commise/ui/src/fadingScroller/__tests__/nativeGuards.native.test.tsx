/**
 * The native `FadingScroller`: where the edges stand, what it does outside a scroller or before a measure, and that it
 * reads again when a size or a ground changes. As in `FadingScroller.native.test.tsx`, a text's line boxes and a view's
 * place are stated by the test.
 */
import { act, cleanup, screen } from '@testing-library/react';
import { type ComponentProps, type FC, type ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { stubBoundingRects } from '../../testing/boundingRects.js';
import { fireScrollAndSettle, renderWithTamagui, resolvedStyle } from '../../testing/tamaguiTesting.native.js';
import { DesignSystemTheme } from '../../tamagui/DesignSystemTheme.native.js';
import { TextScaleContext } from '../../text/textScaleContext.native.js';
import { FadingScroller } from '../FadingScroller.native.js';
import { ScrollerArea } from '../ScrollerArea.native.js';
import { ScrollerHostContext, type ScrollerHost } from '../scrollerHostContext.native.js';
import { ScrollerText } from '../ScrollerText.native.js';

/** The other colour where a row needs two. */
const FIRST = 'readingGround';

type TextLayoutHandler = (event: { nativeEvent: { lines: readonly { y: number; height: number }[] } }) => void;

const textLayouts = new Map<string, TextLayoutHandler | undefined>();
const textBoxLayouts = new Map<string, (() => void) | undefined>();
const groundProps: Record<string, unknown>[] = [];
const measured = vi.fn();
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
            children,
            ...props
        }: ComponentProps<typeof actual.Text> & { onTextLayout?: TextLayoutHandler; onLayout?: () => void }) => {
            textLayouts.set(String(children), onTextLayout);
            textBoxLayouts.set(String(children), onLayout);

            return <actual.Text {...props}>{children}</actual.Text>;
        },
    };
});

vi.mock('../GroundView.native.js', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../GroundView.native.js')>();

    return {
        GroundView: (props: ComponentProps<typeof actual.GroundView>) => {
            groundProps.push(props);

            return <actual.GroundView {...props} />;
        },
    };
});

vi.mock('../../fieldReveal/measureField.native.js', () => ({
    revealScrollerOf: (node: object | null) => node,
    measureField: (node: Element) => {
        measured();
        const found = places[node.textContent];

        return Promise.resolve(found ? { top: found[0] - offset, height: found[1], offset } : null);
    },
}));

let restoreRects: () => void;

beforeEach(() => {
    textLayouts.clear();
    textBoxLayouts.clear();
    groundProps.length = 0;
    measured.mockClear();
    offset = 0;
    contentHeight = 300;
    places = { 'Simmer the sauce': [0, 300] };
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

const settle = (change: () => void = () => undefined): Promise<void> =>
    act(() => {
        change();

        return Promise.resolve();
    });

const Page: FC<{ ground?: 'readingGround' | 'paperRaised'; textScale?: number }> = ({
    ground = 'paperRaised',
    textScale = 1,
}) => (
    <TextScaleContext.Provider textScale={textScale}>
        <FadingScroller label="Step">
            <ScrollerArea ground={ground}>
                <ScrollerText>Simmer the sauce</ScrollerText>
            </ScrollerArea>
        </FadingScroller>
    </TextScaleContext.Provider>
);

const inTheme = (page: ReactElement) => (
    <DesignSystemTheme scheme="light" textScale={1}>
        {page}
    </DesignSystemTheme>
);

async function mount() {
    const result = renderWithTamagui(<Page />, 'light');
    await settle();

    return result;
}

function scroller(container: HTMLElement): HTMLElement {
    const found = [...container.querySelectorAll('div')].find((element) => element.style.overflowY === 'auto');

    if (found === undefined) {
        throw new Error('no scroller was rendered');
    }

    return found;
}

const edges = (container: HTMLElement): HTMLElement[] =>
    [...container.querySelectorAll<HTMLElement>('[aria-hidden="true"]')].filter(
        (element) => element.childElementCount === 2,
    );

function layer(container: HTMLElement, part: 'edge' | 'fade' | 'cover'): Element {
    const edge = edges(container).at(0);
    const parts = { edge, fade: edge?.firstElementChild, cover: edge?.lastElementChild };
    const found = parts[part];

    if (!found) {
        throw new Error(`no ${part}`);
    }

    return found;
}

async function scrollTo(container: HTMLElement, y: number): Promise<void> {
    offset = y;
    const node = scroller(container);

    node.scrollTop = y;
    fireScrollAndSettle(node);
    await settle();
}

const layLine = (y: number, height: number): Promise<void> =>
    settle(() => {
        textLayouts.get('Simmer the sauce')?.({ nativeEvent: { lines: [{ y, height }] } });
    });

describe('FadingScroller (native): where the edges stand', () => {
    it('pins the bottom layer and its cover to the bottom', async () => {
        const { container } = await mount();

        expect(resolvedStyle(layer(container, 'edge'), 'bottom')).toBe('0px');
        expect(resolvedStyle(layer(container, 'cover'), 'bottom')).toBe('0px');
    });

    it('pins the top layer and its cover to the top', async () => {
        const { container } = await mount();
        await scrollTo(container, 200);

        expect(resolvedStyle(layer(container, 'edge'), 'top')).toBe('0px');
        expect(resolvedStyle(layer(container, 'cover'), 'top')).toBe('0px');
    });
});

describe('FadingScroller (native): guards', () => {
    it('only paints an area outside a scroller', () => {
        renderWithTamagui(
            <ScrollerArea ground="paperRaised">
                <ScrollerText>Alone</ScrollerText>
            </ScrollerArea>,
            'light',
        );

        expect(screen.getByText('Alone')).toBeTruthy();
    });

    it('keeps an area’s view in the native tree, so that it can be measured', async () => {
        await mount();

        expect(groundProps.some((props) => props['collapsable'] === false)).toBe(true);
    });

    it('takes a line of a text that has no place yet, and one whose measure answers nothing', async () => {
        places = {};
        const { container } = await mount();

        await layLine(60, 30);

        expect(edges(container)).toEqual([]);
    });

    it('measures nothing while the scroller is not there', async () => {
        const host: ScrollerHost = {
            scroller: null,
            contentHeight: 300,
            layouts: 0,
            remeasure: vi.fn(),
            setLines: vi.fn(),
            setArea: vi.fn(),
        };

        renderWithTamagui(
            <ScrollerHostContext value={host}>
                <ScrollerArea ground="paperRaised">
                    <ScrollerText>Simmer the sauce</ScrollerText>
                </ScrollerArea>
            </ScrollerHostContext>,
            'light',
        );
        await settle();

        expect(measured).not.toHaveBeenCalled();
    });

    it('takes an area’s new box when only its bottom moves', async () => {
        const { container } = await mount();
        places = { 'Simmer the sauce': [0, 150] };
        await settle(() => {
            textBoxLayouts.get('Simmer the sauce')?.();
        });
        await scrollTo(container, 150);

        expect(edges(container)).toEqual([]);
    });
});

describe('FadingScroller (native): reading again', () => {
    it('covers by the new lines after the text size changes', async () => {
        const view = renderWithTamagui(<Page />, 'light');
        await settle();
        await layLine(85, 40);
        expect(resolvedStyle(layer(view.container, 'cover'), 'height')).toBe('15px');

        view.rerender(inTheme(<Page textScale={2} />));
        await settle();
        await layLine(80, 80);

        expect(resolvedStyle(layer(view.container, 'cover'), 'height')).toBe('20px');
    });

    it('takes the new colour when an area changes its ground', async () => {
        const view = renderWithTamagui(<Page ground={FIRST} />, 'light');
        await settle();

        view.rerender(inTheme(<Page />));
        await settle();

        expect(resolvedStyle(layer(view.container, 'fade'), 'backgroundImage')).toContain('paperRaised');
    });
});
