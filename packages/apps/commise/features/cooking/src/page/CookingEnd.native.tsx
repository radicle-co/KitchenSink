/**
 * @module page/CookingEnd (native) — the end of the recipe, in the reading area: the title, a short word, and whether the
 * screen may sleep again. The two buttons stand in the dock.
 *
 * @pattern Adapter — the title's focus target over the platform's screen-reader focus, an external system
 */
import { useFocusTarget } from '@commise/ui/focus-request';
import { moveScreenReaderFocus, useScreenReaderFocusOnMount } from '@commise/ui/screen-reader-focus';
import { ScrollerText } from '@commise/ui/scroller-text';
import type { FC } from 'react';
import { View } from 'react-native';
import { YStack } from 'tamagui';

import { COOKING_DONE_TITLE_FOCUS_ID } from '../cookingFocusIds.js';
import { useCookingRoom } from '../room/useCookingRoom.native.js';
import type { CookingEndProps } from './dockProps.js';
import { frameEdges } from './pageLayout.js';

/**
 * The end view. Mounting it moves the screen reader onto its title.
 *
 * @componentKind orchestration
 */
export const CookingEnd: FC<CookingEndProps> = ({ title, enjoy, screenNote }) => {
    const heading = useScreenReaderFocusOnMount<View>();
    const { side } = frameEdges(useCookingRoom()).header;

    // Native reports no keyboard focus for a screen-reader move, so `take` says false.
    useFocusTarget(COOKING_DONE_TITLE_FOCUS_ID, () => {
        moveScreenReaderFocus(heading.current);

        return false;
    });

    return (
        <YStack
            role="region"
            aria-label={title}
            collapsable={false}
            gap="$3"
            paddingHorizontal={side}
            paddingVertical="$5"
        >
            {/* The mount hook takes a host node, which a Tamagui Text's ref is not typed as. */}
            <View ref={heading} accessible role="heading" aria-level={1}>
                <ScrollerText typeRole="largeTitle" color="$ink">
                    {title}
                </ScrollerText>
            </View>
            <ScrollerText typeRole="body" color="$inkSoft">
                {enjoy}
            </ScrollerText>
            {screenNote === undefined ? null : (
                <ScrollerText typeRole="meta" color="$inkMuted">
                    {screenNote}
                </ScrollerText>
            )}
        </YStack>
    );
};
