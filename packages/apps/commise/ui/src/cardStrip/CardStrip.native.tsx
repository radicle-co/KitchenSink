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
import type { FC } from 'react';
import { useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ScrollView, styled, XStack } from 'tamagui';

import { containerClassOf, contentWidthOf } from '../layout/containerClass.js';
import { CardWidthContext } from './cardStripContext.js';
import { GRID, GridContext } from './gridContext.js';
import type { CardStripProps } from './props.js';

/** The gap between cards in the sideways strip. */
const STRIP_GAP = 12;
/** What a card leaves of the column, so the next card shows. */
const PEEK = 24;
/** How far the strip reaches over its column at each side, and above and below, with the same room inside. */
const ROOM = { side: 16, edge: 8 } as const;

/** The sideways row: the cards stretch to the tallest. */
const Row = styled(XStack, {
    name: 'CardStripRow',
    gap: STRIP_GAP,
    paddingHorizontal: ROOM.side,
    paddingVertical: ROOM.edge,
});

/**
 * The native card strip.
 *
 * @componentKind orchestration
 */
export const CardStrip: FC<CardStripProps> = ({ label, children }) => {
    const window = useWindowDimensions().width;
    const insets = useSafeAreaInsets();
    // A phone held sideways: the page loses the room beside the notch too.
    const content = contentWidthOf(window - insets.left - insets.right);
    const containerClass = containerClassOf(content);
    const grid = containerClass === 'narrow' ? undefined : GRID[containerClass];
    // A lone card of the strip grows to the column, so the width it reads is short by the peek: safe for a label.
    const cardWidth =
        grid === undefined ? content - PEEK : Math.floor((content - grid.gap * (grid.columns - 1)) / grid.columns);

    return (
        <GridContext.Provider value={grid}>
            <CardWidthContext.Provider value={cardWidth}>
                {grid === undefined ? (
                    // One `scrollsToTop` per screen: a row never takes the iOS status-bar tap from the screen's scroller.
                    <ScrollView
                        horizontal
                        marginHorizontal={-ROOM.side}
                        marginVertical={-ROOM.edge}
                        scrollsToTop={false}
                        keyboardShouldPersistTaps="handled"
                        // A lone card has nothing to scroll, and must not bounce.
                        alwaysBounceHorizontal={false}
                        snapToInterval={cardWidth + STRIP_GAP}
                        snapToAlignment="start"
                        disableIntervalMomentum
                        decelerationRate="fast"
                    >
                        {/* At least as wide as the strip, so a lone card can grow into it. */}
                        <Row role="list" aria-label={label} collapsable={false} minWidth={content + ROOM.side * 2}>
                            {children}
                        </Row>
                    </ScrollView>
                ) : (
                    <XStack
                        role="list"
                        aria-label={label}
                        // Android drops a view that only names or groups, and a screen reader then finds no list.
                        collapsable={false}
                        flexWrap="wrap"
                        marginHorizontal={-grid.gap / 2}
                        rowGap={grid.gap}
                    >
                        {children}
                    </XStack>
                )}
            </CardWidthContext.Provider>
        </GridContext.Provider>
    );
};
