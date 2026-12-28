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

import { exitOf } from './cookingCopy.js';
import { NARROW_ROW, PREVIEW_IN_BODY, SHORT_SCREEN } from './cookingLayout.js';
import { CookingFrame } from './CookingFrame.native.js';
import { CookingLoading } from './CookingLoading.native.js';
import { CookingNav } from './CookingNav.native.js';
import { CookingSessionScreen } from './CookingSessionScreen.native.js';
import { CookingStateNotice } from './CookingStateNotice.native.js';
import { CookingTopBar } from './CookingTopBar.native.js';
import type { CookingScreenProps } from './cookingViewProps.js';
import type { LoadingPhase } from './loadingPhase.js';
import { cookingMessages, type CookingMessages } from './messages.js';
import { useCookingEntry } from './cookingEntry.js';
import { cookingEntryViewOf } from './cookingEntryView.js';
import { useExitMessageWays } from './timer/useExitMessageWays.js';

/** The disabled pair's handler while loading: a disabled control is never pressed. */
const noop = (): void => undefined;

/** A full-screen notice: no top bar, no foot. */
const noticeFrame = (notice: StateNoticeProps) => (
    <CookingFrame topBar={null} busy={false} body={<CookingStateNotice {...notice} />} />
);

/** What {@link loadingFrame} draws from. */
interface LoadingFrameInput {
    readonly copy: CookingMessages;
    readonly phase: Exclude<LoadingPhase, 'slow'>;
    readonly narrow: boolean;
    readonly onLeave: () => void;
}

/** The loading frame: Exit live, the place muted, Back and Next drawn and disabled, the skeleton in the body. Pure. */
const loadingFrame = ({ copy, phase, narrow, onLeave }: LoadingFrameInput) => (
    <CookingFrame
        busy
        topBar={
            <CookingTopBar
                exit={exitOf(copy.top, onLeave)}
                place={{ text: copy.loading.place, tone: 'muted' }}
                narrow={narrow}
            />
        }
        body={<CookingLoading phase={phase} label={copy.loading.label} />}
        foot={{
            actions: (
                <CookingNav
                    disabled
                    narrow={narrow}
                    back={{ label: copy.nav.back, onPress: noop }}
                    forward={{ label: copy.nav.next, onPress: noop, tone: 'quiet' }}
                />
            ),
        }}
    />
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
                    fontScale={fontScale}
                />
            );
    }
};
