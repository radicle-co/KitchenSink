import { act, cleanup, screen } from '@testing-library/react';
import type { ComponentType, FC } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

// A design-system text declares its face and leading, which the Yoga layout needs.
import { Text } from '../../text/Text.native.js';
import { render, resolvedStyle } from '../../testing/tamaguiTesting.native.js';
import { layOutPage } from '../../testing/yogaPageLayout.js';
// Explicit `.native.js` — tsc and the native config's resolver both map it to the `.native.tsx` leaf.
import { CardStrip } from '../CardStrip.native.js';
import { CardStripItem } from '../CardStripItem.native.js';
import { CardStripWide } from '../CardStripWide.native.js';
import { useCardWidth } from '../cardStripContext.js';

/**
 * The native `CardStrip` (`plans/0006-r2`, D1). react-native-web drops the snap props, so the `ScrollView` is doubled by
 * one that keeps what the strip gave it. The widths are typed, not computed: a window of 320 gives a 264 px card.
 */
const scrollProps = vi.hoisted(() => ({ current: undefined as Record<string, unknown> | undefined }));

const sideInsets = vi.hoisted(() => ({ current: { top: 0, right: 0, bottom: 0, left: 0 } }));

vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => sideInsets.current }));

vi.mock('tamagui', async (importOriginal) => {
    const actual = await importOriginal<{ ScrollView: ComponentType<Record<string, unknown>> }>();

    return {
        ...actual,
        ScrollView: (props: Record<string, unknown>) => {
            scrollProps.current = props;

            return <actual.ScrollView {...props} />;
        },
    };
});

function windowWidth(width: number): void {
    Object.defineProperty(document.documentElement, 'clientWidth', { value: width, configurable: true });
    act(() => {
        window.dispatchEvent(new Event('resize'));
    });
}

afterEach(() => {
    cleanup();
    scrollProps.current = undefined;
    sideInsets.current = { top: 0, right: 0, bottom: 0, left: 0 };
    Reflect.deleteProperty(document.documentElement, 'clientWidth');
    act(() => {
        window.dispatchEvent(new Event('resize'));
    });
});

const Width: FC = () => <Text>{`width ${String(useCardWidth())}`}</Text>;

function mount(width: number, cards = 2) {
    windowWidth(width);

    return render(
        <CardStrip label="Pick up where you left off">
            {Array.from({ length: cards }, (_, index) => (
                <CardStripItem key={index}>
                    <Width />
                </CardStripItem>
            ))}
            {null}
        </CardStrip>,
    );
}

const itemWidth = (index = 0): string => resolvedStyle(screen.getAllByRole('listitem')[index], 'width');

describe('CardStrip (native)', () => {
    it.each([
        [320, 264, 276],
        [390, 334, 346],
    ])('at %i shows a %i px card and snaps every %i px, one card for each swipe', (window, card, interval) => {
        mount(window);

        expect(scrollProps.current).toMatchObject({
            horizontal: true,
            snapToInterval: interval,
            snapToAlignment: 'start',
            disableIntervalMomentum: true,
            scrollsToTop: false,
            // 16 px over each side of the column and 8 px above and below, so no shadow is cut off.
            marginHorizontal: -16,
            marginVertical: -8,
        });
        const row = screen.getByRole('list');
        expect(resolvedStyle(row, 'paddingLeft')).toBe('16px');
        expect(resolvedStyle(row, 'paddingTop')).toBe('8px');
        // The snap counts this gap: without it each swipe drifts by 12.
        expect(resolvedStyle(row, 'gap')).toBe('12px');
        expect(screen.getAllByText(`width ${String(card)}`)).toHaveLength(2);
        expect(itemWidth()).toBe(`${String(card)}px`);
    });

    it('is a named list', () => {
        mount(320);

        expect(screen.getByRole('list', { name: 'Pick up where you left off' })).toBeDefined();
        expect(screen.getAllByRole('listitem')).toHaveLength(2);
    });

    // The one card keeps the same tree, so going from two cards to one does not remount the survivor. The strip does not
    // count its cards: they grow into free room, which only a single card has. Yoga lays the strip out at 320.
    it.each([
        [1, 288, 320],
        [2, 264, 572],
    ])('lays %i card(s) out %i px wide in a row of %i px', (cards, width, rowWidth) => {
        mount(320, cards);
        const list = screen.getByRole('list');
        const content = list.parentElement;
        const strip = content?.parentElement;

        expect(strip).toBeInstanceOf(HTMLElement);
        // The strip is its column's 288 px and 16 px over each side.
        const boxOf = layOutPage(strip as HTMLElement, { width: 320 });

        // A row no wider than the strip is what does not scroll.
        expect(boxOf(list).width).toBe(rowWidth);

        for (const item of screen.getAllByRole('listitem')) {
            expect(boxOf(item).width).toBe(width);
        }

        expect(scrollProps.current).toMatchObject({ alwaysBounceHorizontal: false });
    });

    // A window of 744 leaves 696 for content: (696 - 16) / 2. One of 1100 leaves 1036: (1036 - 48) / 3, floored.
    it.each([
        [744, '50%', 340, 16],
        [1100, '33.3333%', 329, 24],
    ])('at %i is a wrapped row of %s columns', (window, column, card, gap) => {
        mount(window);
        const list = screen.getByRole('list', { name: 'Pick up where you left off' });
        const item = screen.getAllByRole('listitem')[0];

        expect(scrollProps.current).toBeUndefined();
        expect(itemWidth()).toBe(column);
        expect(screen.getAllByText(`width ${String(card)}`)).toHaveLength(2);
        // Half the gap on each side of a cell, taken back at the list's own sides.
        expect(resolvedStyle(list, 'rowGap')).toBe(`${String(gap)}px`);
        expect(resolvedStyle(list, 'marginInline')).toBe(`-${String(gap / 2)}px`);
        expect(resolvedStyle(item, 'paddingLeft')).toBe(`${String(gap / 2)}px`);
    });

    // A phone held sideways: the page loses the room beside the notch too. 844 - 94 = 750, less 24 at each side = 702.
    it('takes the side insets off the window before it measures the column', () => {
        sideInsets.current = { top: 0, right: 47, bottom: 0, left: 47 };
        mount(844);

        expect(screen.getAllByText('width 343')).toHaveLength(2);
    });

    it('gives the closing tile a whole row of the grid, and a card of the strip', () => {
        const tile = (window: number): readonly string[] => {
            windowWidth(window);
            const { unmount } = render(
                <CardStrip label="Sessions">
                    <CardStripItem>
                        <Text>card</Text>
                    </CardStripItem>
                    <CardStripWide>
                        <Text>Show all 8</Text>
                    </CardStripWide>
                </CardStrip>,
            );
            const wide = screen.getAllByRole('listitem')[1];
            const style = [resolvedStyle(wide, 'width'), resolvedStyle(wide, 'paddingLeft')];
            unmount();

            return style;
        };

        expect(tile(744)).toEqual(['100%', '8px']);
        // jsdom answers an undeclared padding with nothing.
        expect(tile(320)).toEqual(['264px', '0px']);
    });
});
