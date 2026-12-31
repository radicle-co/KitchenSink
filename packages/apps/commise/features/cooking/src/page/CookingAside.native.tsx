/**
 * @module page/CookingAside (native) — the ingredients column at the right of a wide page. Its parent draws it only
 * where the room holds one.
 */
import { FadingScroller, ScrollerArea } from '@commise/ui/fading-scroller';
import type { FC } from 'react';
import { YStack } from 'tamagui';

import type { CookingScrollProps } from './pageProps.js';

/**
 * The column.
 *
 * @componentKind orchestration
 */
export const CookingAside: FC<CookingScrollProps> = ({ label, children }) => (
    <YStack
        role="complementary"
        aria-label={label}
        collapsable={false}
        flex={1}
        minHeight={0}
        borderLeftWidth={1}
        borderColor="$lineRule"
    >
        <FadingScroller label={label}>
            <ScrollerArea ground="readingGround">{children}</ScrollerArea>
        </FadingScroller>
    </YStack>
);
