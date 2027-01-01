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
import { Button } from '@commise/ui/button';
import { ScrollerArea } from '@commise/ui/fading-scroller';
import type { StateNoticeProps } from '@commise/ui/state-notice';
import type { FC } from 'react';
import { useWindowDimensions } from 'react-native';

import { CookingSessionScreen } from './CookingSessionScreen.native.js';
import { CookingStateNotice } from './CookingStateNotice.native.js';
import type { CookingScreenProps } from './cookingViewProps.js';
import { CookingBody } from './page/CookingBody.native.js';
import { CookingDock } from './page/CookingDock.native.js';
import { CookingDockActions } from './page/CookingDockActions.native.js';
import { CookingPage } from './page/CookingPage.native.js';
import { CookingReading } from './page/CookingReading.native.js';
import { cookingMessages } from './messages.js';
import { useCookingEntry } from './cookingEntry.js';
import { loadingFrame } from './cookingLoadingFrame.native.js';
import { cookingEntryViewOf } from './cookingEntryView.js';
import { useExitMessageWays } from './timer/useExitMessageWays.js';

/** A full-screen notice: its words where the step stands, its ways out where Back and Next step stand (R33). */
const noticeFrame = ({ title, body, primary, secondary }: StateNoticeProps) => (
    <CookingPage>
        <CookingBody>
            <CookingReading label={title}>
                <ScrollerArea ground="readingGround">
                    <CookingStateNotice title={title} {...(body === undefined ? {} : { body })} />
                </ScrollerArea>
            </CookingReading>
        </CookingBody>
        <CookingDock ground="paperRaised">{noticeActions(primary, secondary)}</CookingDock>
    </CookingPage>
);

/** The dock's buttons for a notice: the pair, or the one way out alone. */
const noticeActions = (primary: StateNoticeProps['primary'], secondary: StateNoticeProps['secondary']) => {
    if (primary !== undefined && secondary !== undefined) {
        return <CookingDockActions quiet={secondary} primary={primary} />;
    }

    const only = primary ?? secondary;

    return only === undefined ? undefined : (
        <Button size="lgSnug" width="fill" icon={only.icon} onPress={only.onPress}>
            {only.label}
        </Button>
    );
};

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
    );
    // Android Back leaves like the Back control, so it says so too: it goes through the same wrapped `onLeave`.
    useBackIntercept(() => {
        onLeave();

        return true;
    });
    const entry = useCookingEntry(read, onEdit);
    const { width } = useWindowDimensions();

    const view = cookingEntryViewOf({ ...entry, read, copy, unavailable, onLeave, onEdit, onHome });

    switch (view.kind) {
        case 'loading':
            return loadingFrame({ copy, phase: view.phase, onLeave });
        case 'notice':
            return noticeFrame(view.notice);
        case 'session':
            return <CookingSessionScreen key={view.recipe.id} recipe={view.recipe} onLeave={onLeave} width={width} />;
    }
};
