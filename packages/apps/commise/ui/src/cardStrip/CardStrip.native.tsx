/**
 * @module @commise/ui/card-strip — the native {@link CardStrip} (`specs/008-cooking-mode`, Home cards).
 *
 * Below the regular container width, a sideways `ScrollView` that settles on one card for each swipe, the next card's
 * edge being the only hint; from it, a wrapped row of two columns, and of three from the wide one. The strip works out the
 * layout and the card width from the window and gives both to its cards by context. It reaches 16 dp over each side of
 * its column and keeps 16 dp of room inside; 8 dp above and below keep the card's shadow.
 *
 * @pattern Compound Component — the list, its cards and its closing tile nest as plain children
 * @pattern Policy — the layout is the shared `containerClassOf` rule over the content width
 */
import { Children, createContext, useContext, type FC } from 'react';
import { useWindowDimensions } from 'react-native';
import { ScrollView, styled, XStack, YStack } from 'tamagui';

import { containerClassOf, contentWidthOf } from '../layout/containerClass.js';
import { CardWidthContext } from './cardStripContext.js';
import type { CardStripItemProps, CardStripProps } from './props.js';

/** The gap between cards in the sideways strip. */
const STRIP_GAP = 12;
/** What a card leaves of the column, so the next card shows. */
const PEEK = 24;

/** The grid of each wide class: its columns, its gap, and a column's share of the row. */
const GRID = {
    regular: { columns: 2, gap: 16, column: '50%' },
    wide: { columns: 3, gap: 24, column: '33.3333%' },
} as const;

interface Layout {
    /** `undefined` in the sideways strip. */
    readonly grid: (typeof GRID)[keyof typeof GRID] | undefined;
    readonly cardWidth: number;
}

const LayoutContext = createContext<Layout>({ grid: undefined, cardWidth: 0 });

/** The sideways row: the cards stretch to the tallest. */
const Row = styled(XStack, {
    name: 'CardStripRow',
    gap: STRIP_GAP,
    paddingHorizontal: '$4',
    paddingVertical: '$2',
});

/** One grid cell: half the gap on each side, so the columns are plain percentages of whatever the column is. */
const Cell = styled(YStack, { name: 'CardStripCell' });

/**
 * The native card strip.
 *
 * @componentKind render
 */
export const CardStrip: FC<CardStripProps> = ({ label, children }) => {
    const content = contentWidthOf(useWindowDimensions().width);
    const containerClass = containerClassOf(content);
    const grid = containerClass === 'narrow' ? undefined : GRID[containerClass];
    const alone = Children.toArray(children).length === 1;
    const cardWidth =
        grid === undefined
            ? content - (alone ? 0 : PEEK)
            : Math.floor((content - grid.gap * (grid.columns - 1)) / grid.columns);
    const list = { role: 'list' as const, 'aria-label': label };

    return (
        <LayoutContext.Provider value={{ grid, cardWidth }}>
            <CardWidthContext.Provider value={cardWidth}>
                {grid === undefined ? (
                    // One `scrollsToTop` per screen: a row never takes the iOS status-bar tap from the screen's scroller.
                    <ScrollView
                        horizontal
                        marginHorizontal="$-4"
                        marginVertical="$-2"
                        scrollsToTop={false}
                        keyboardShouldPersistTaps="handled"
                        showsHorizontalScrollIndicator={false}
                        scrollEnabled={!alone}
                        snapToInterval={cardWidth + STRIP_GAP}
                        snapToAlignment="start"
                        disableIntervalMomentum
                        decelerationRate="fast"
                    >
                        <Row {...list}>{children}</Row>
                    </ScrollView>
                ) : (
                    <XStack {...list} flexWrap="wrap" marginHorizontal={-grid.gap / 2} rowGap={grid.gap}>
                        {children}
                    </XStack>
                )}
            </CardWidthContext.Provider>
        </LayoutContext.Provider>
    );
};

/**
 * One card of the strip.
 *
 * @componentKind render
 */
export const CardStripItem: FC<CardStripItemProps> = ({ children }) => {
    const { grid, cardWidth } = useContext(LayoutContext);

    return grid === undefined ? (
        <YStack role="listitem" width={cardWidth}>
            {children}
        </YStack>
    ) : (
        <Cell role="listitem" width={grid.column} paddingHorizontal={grid.gap / 2}>
            {children}
        </Cell>
    );
};

/**
 * The closing tile: a card in the strip, a whole row under the grid.
 *
 * @componentKind render
 */
export const CardStripWide: FC<CardStripItemProps> = ({ children }) => {
    const { grid, cardWidth } = useContext(LayoutContext);

    return (
        <YStack
            role="listitem"
            width={grid === undefined ? cardWidth : '100%'}
            paddingHorizontal={grid === undefined ? 0 : grid.gap / 2}
        >
            {children}
        </YStack>
    );
};
