/**
 * @module page/CookingPage (native) — the surface of the cooking page: the header, the reading area and the dock its
 * parent nests. Only the reading area scrolls.
 */
import type { FC } from 'react';
import { YStack } from 'tamagui';

import type { CookingPageProps } from './pageProps.js';

/**
 * The page.
 *
 * @componentKind render
 */
export const CookingPage: FC<CookingPageProps> = ({ busy, children }) => (
    <YStack
        role="main"
        aria-busy={busy ? true : undefined}
        collapsable={false}
        flex={1}
        backgroundColor="$readingGround"
    >
        {children}
    </YStack>
);
