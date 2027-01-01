/**
 * @module @commise/ui/scroll-host — the last thing in a `ScrollHost` scroller's content (or a list's footer): the field
 * reveal's blank space, then the room the snackbar needs. It draws nothing while neither is needed, so a content
 * container's `gap` never shifts a page.
 *
 * @pattern Strut — an invisible box of a set height that reserves room
 */
import { useContext, useLayoutEffect, type FC } from 'react';
import { View } from 'tamagui';

import { RevealSpacer } from '../fieldReveal/RevealSpacer.native.js';
import { ScrollCoverContext } from './scrollCoverContext.js';

/**
 * The scroller's end.
 *
 * @componentKind orchestration
 */
export const ScrollEnd: FC = () => {
    const cover = useContext(ScrollCoverContext);
    const join = cover?.join;

    // @sideEffect Tells the host its scroller has an end, before any field's effect asks for a reveal.
    useLayoutEffect(() => join?.(), [join]);

    if (cover === null) {
        return null;
    }

    return (
        <>
            {cover.spacer === null ? null : <RevealSpacer {...cover.spacer} />}
            {cover.room > 0 ? (
                <View aria-hidden importantForAccessibility="no-hide-descendants" height={cover.room} />
            ) : null}
        </>
    );
};
