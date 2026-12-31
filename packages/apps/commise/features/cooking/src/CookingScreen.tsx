'use client';

/**
 * @module CookingScreen — the web cooking screen: the read-level orchestration of cooking mode. It decides which screen to draw before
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
import type { StateNoticeProps } from '@commise/ui/state-notice';
import type { FC } from 'react';

import { CookingFrame } from './CookingFrame.js';
import { loadingFrame } from './cookingLoadingFrame.js';
import { CookingSessionScreen } from './CookingSessionScreen.js';
import { CookingStateNotice } from './CookingStateNotice.js';
import type { CookingScreenProps } from './cookingViewProps.js';
import { cookingMessages } from './messages.js';
import { useCookingEntry } from './cookingEntry.js';
import { cookingEntryViewOf } from './cookingEntryView.js';
import { useExitMessageWays } from './timer/useExitMessageWays.js';

/** A full-screen notice: no top bar, no foot. */
const noticeFrame = (notice: StateNoticeProps) => (
    <CookingFrame topBar={null} busy={false} body={<CookingStateNotice {...notice} />} />
);

/**
 * The web cooking screen.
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
        copy.exit.timerRunningWeb,
    );
    const entry = useCookingEntry(read, onEdit);

    const view = cookingEntryViewOf({ ...entry, read, copy, unavailable, onLeave, onEdit, onHome });

    switch (view.kind) {
        case 'loading':
            return loadingFrame({ copy, phase: view.phase, onLeave });
        case 'notice':
            return noticeFrame(view.notice);
        case 'session':
            return <CookingSessionScreen key={view.recipe.id} recipe={view.recipe} onLeave={onLeave} />;
    }
};
