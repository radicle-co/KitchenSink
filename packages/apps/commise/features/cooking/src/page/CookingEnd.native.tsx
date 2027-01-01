/**
 * @module page/CookingEnd (native) — the end of the recipe, in the reading area: the title, a short word, and whether the
 * screen may sleep again. The two buttons stand in the dock.
 *
 * @pattern Adapter — the title's focus target over the platform's screen-reader focus, an external system
 */
import { useFocusTarget } from '@commise/ui/focus-request';
import { moveScreenReaderFocus } from '@commise/ui/screen-reader-focus';
import { ScrollerText } from '@commise/ui/scroller-text';
import { useRef, type FC } from 'react';
import { View } from 'react-native';

import { COOKING_DONE_TITLE_FOCUS_ID } from '../cookingFocusIds.js';
import type { CookingEndProps } from './dockProps.js';
import { CookingEndFrame } from './CookingEndFrame.native.js';

/**
 * The end view. The screen's focus store asks for its title when Done opens.
 *
 * @componentKind orchestration
 */
export const CookingEnd: FC<CookingEndProps> = ({ title, words, screenNote }) => {
    const heading = useRef<View>(null);

    // Native reports no keyboard focus for a screen-reader move, so `take` says false.
    useFocusTarget(COOKING_DONE_TITLE_FOCUS_ID, () => {
        moveScreenReaderFocus(heading.current);

        return false;
    });

    return (
        <CookingEndFrame label={title}>
            {/* The focus move takes a host node, which a Tamagui Text's ref is not typed as. */}
            <View ref={heading} accessible role="heading" aria-level={1}>
                <ScrollerText typeRole="largeTitle" color="$ink">
                    {title}
                </ScrollerText>
            </View>
            {words === undefined ? null : (
                <ScrollerText typeRole="body" color="$inkSoft">
                    {words}
                </ScrollerText>
            )}
            {screenNote === undefined ? null : (
                <ScrollerText typeRole="meta" color="$inkMuted">
                    {screenNote}
                </ScrollerText>
            )}
        </CookingEndFrame>
    );
};
