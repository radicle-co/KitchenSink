/**
 * @module page/ComingBeside (native) — the coming steps in their own scroller beside a sideways step.
 *
 * @pattern Policy — `pageLayout` says where the coming steps stand
 */
import { FadingScroller } from '@commise/ui/fading-scroller';
import type { FC } from 'react';
import { YStack } from 'tamagui';

import { useCookingRoom } from '../room/useCookingRoom.native.js';
import { pageLayout } from './pageLayout.js';
import type { CookingScrollProps } from './pageProps.js';

/**
 * The column beside the step.
 *
 * @componentKind orchestration
 */
export const ComingBeside: FC<CookingScrollProps> = ({ label, children }) =>
    pageLayout(useCookingRoom()).comingBeside ? (
        <YStack flex={1} minHeight={0} borderStartWidth={1} borderColor="$lineRule">
            <FadingScroller label={label}>{children}</FadingScroller>
        </YStack>
    ) : null;
