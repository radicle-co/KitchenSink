/**
 * @module CookingScreen — the native cooking screen: the read-level orchestration of cooking mode. It decides which screen to draw before
 * a session exists (`useCookingEntry`: loading, error, gone, no steps) and mounts `CookingSessionScreen` only once the
 * recipe is ready to cook. Where to go (the recipe, the editor, Home) is the route adapter's: it hands callbacks in.
 *
 * Because the session is mounted below this switch and keyed by the recipe, the read always wins at the join: a read
 * that goes back to loading, or arrives with no steps, replaces Done rather than sitting under it.
 *
 * @pattern Visitor — an exhaustive switch over the read-level screen state, each case picking one render component
 */
import { commonMessages } from '@commise/features-core/common';
import { useMessages } from '@commise/i18n/react';
import { useBackIntercept } from '@commise/ui/back-intercept';
import type { StateNoticeProps } from '@commise/ui/state-notice';
import type { FC } from 'react';
import { useWindowDimensions } from 'react-native';

import { NARROW_ROW, PREVIEW_IN_BODY, SHORT_SCREEN } from './cookingLayout.js';
import { CookingFrame } from './CookingFrame.native.js';
import { CookingSessionScreen } from './CookingSessionScreen.native.js';
import { CookingStateNotice } from './CookingStateNotice.native.js';
import type { CookingScreenProps } from './cookingViewProps.js';
import { cookingMessages } from './messages.js';
import { useCookingEntry } from './cookingEntry.js';
import { loadingFrame } from './cookingLoadingFrame.native.js';
import { cookingEntryViewOf } from './cookingEntryView.js';
import { useExitMessageWays } from './timer/useExitMessageWays.js';

/** A full-screen notice: no top bar, no foot. */
const noticeFrame = (notice: StateNoticeProps) => (
    <CookingFrame topBar={null} busy={false} body={<CookingStateNotice {...notice} />} />
);

/**
 * The native cooking screen.
 *
 * @componentKind orchestration
 */
export const CookingScreen: FC<CookingScreenProps> = ({ read, recipeId, ...routeWays }) => {
    const copy = useMessages(cookingMessages);
    const { recipeUnavailable: unavailable } = useMessages(commonMessages);
    // Every way out says so first when this recipe's timer is still going: the one place, for the loading frame, the
    // notices and the session alike.
    const { onLeave, onEdit, onHome } = useExitMessageWays(
        routeWays,
        recipeId,
        read.kind === 'ready' ? read.recipe : undefined,
        copy.exit.timerRunningNative,
    );
    // Android Back leaves like the Back control, so it says so too: it goes through the same wrapped `onLeave`.
    useBackIntercept(() => {
        onLeave();

        return true;
    });
    const entry = useCookingEntry(read, onEdit);
    // The window is read once, here, because a leaf never reads the device. Both rules are measured in text, like web's
    // rem container queries: the width and height are divided by the cook's text size, so the largest text on a wide phone
    // still takes the narrow layout.
    const { width, height, fontScale } = useWindowDimensions();
    const narrow = width / fontScale < NARROW_ROW.maxPx;
    const short = height / fontScale < SHORT_SCREEN.maxHeightPx;
    const previewInBody = height / fontScale < PREVIEW_IN_BODY.maxHeightPx;

    const view = cookingEntryViewOf({ ...entry, read, copy, unavailable, onLeave, onEdit, onHome });

    switch (view.kind) {
        case 'loading':
            return loadingFrame({ copy, phase: view.phase, narrow, onLeave });
        case 'notice':
            return noticeFrame(view.notice);
        case 'session':
            return (
                <CookingSessionScreen
                    key={view.recipe.id}
                    recipe={view.recipe}
                    onLeave={onLeave}
                    narrow={narrow}
                    short={short}
                    previewInBody={previewInBody}
                    width={width}
                />
            );
    }
};
