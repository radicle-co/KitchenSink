/**
 * @module page/CookingAside (native) — the ingredients column at the right of a wide page. Its parent draws it only
 * where the room holds one.
 */
import { FadingScroller, ScrollerArea } from '@commise/ui/fading-scroller';
import type { FC } from 'react';
import { YStack } from 'tamagui';

import type { CookingAsideProps } from './pageProps.js';

/**
 * The column.
 *
 * @pattern Composite — the landmark, its scroller and the reading ground
 *
 * @componentKind orchestration
 */
export const CookingAside: FC<CookingAsideProps> = ({ label, scrollerLabel, children }) => (
    <YStack
        role="complementary"
        aria-label={label}
        collapsable={false}
        flex={1}
        minHeight={0}
        borderLeftWidth={1}
        borderColor="$lineRule"
    >
        <FadingScroller label={scrollerLabel}>
            <ScrollerArea ground="readingGround">
                <YStack padding="$6">{children}</YStack>
            </ScrollerArea>
        </FadingScroller>
    </YStack>
);
