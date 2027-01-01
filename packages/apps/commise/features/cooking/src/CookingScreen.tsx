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
import { Button } from '@commise/ui/button';
import { ScrollerArea } from '@commise/ui/fading-scroller';
import type { FC } from 'react';

import { loadingFrame } from './cookingLoadingFrame.js';
import { CookingSessionScreen } from './CookingSessionScreen.js';
import { CookingStateNotice } from './CookingStateNotice.js';
import type { CookingScreenProps } from './cookingViewProps.js';
import { CookingBody } from './page/CookingBody.js';
import { CookingDock } from './page/CookingDock.js';
import { CookingDockActions } from './page/CookingDockActions.js';
import { CookingDockSingle } from './page/CookingDockSingle.js';
import { CookingEndReading } from './page/CookingEndReading.js';
import { CookingHeading } from './page/CookingHeading.js';
import { CookingPage } from './page/CookingPage.js';
import { StepRule } from './page/StepRule.js';
import { exitOf } from './cookingCopy.js';
import { cookingMessages, type CookingMessages } from './messages.js';
import { useCookingEntry } from './cookingEntry.js';
import { cookingEntryViewOf, type CookingNotice } from './cookingEntryView.js';
import { useExitMessageWays } from './timer/useExitMessageWays.js';

/** A full-screen notice, drawn as the end page (D203): its ways out stand where Back and Next step stand (R33). */
const noticeFrame = ({ title, body, primary, secondary }: CookingNotice, copy: CookingMessages) => (
    <CookingPage>
        {/* Exit goes where the quiet way out goes: a recipe that is gone has no page to return to. */}
        <CookingHeading exit={exitOf(copy.top, secondary.onPress)} />
        <CookingBody>
            <CookingEndReading label={title}>
                <ScrollerArea ground="readingGround">
                    <CookingStateNotice title={title} {...(body === undefined ? {} : { body })} />
                    <StepRule />
                </ScrollerArea>
                <ScrollerArea ground="paperCalm">{null}</ScrollerArea>
            </CookingEndReading>
        </CookingBody>
        <CookingDock ground="paperRaised" beyond="paperCalm">
            {noticeActions({ title, body, primary, secondary })}
        </CookingDock>
    </CookingPage>
);

/** The dock's buttons for a notice: the pair, its first action described by the body, or the one way out alone. */
const noticeActions = ({ body, primary, secondary }: CookingNotice) =>
    primary === undefined ? (
        <CookingDockSingle>
            <Button size="lgSnug" width="fill" icon={null} onPress={secondary.onPress}>
                {secondary.label}
            </Button>
        </CookingDockSingle>
    ) : (
        <CookingDockActions
            quiet={secondary}
            primary={body === undefined ? primary : { ...primary, description: body }}
        />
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
    );
    const entry = useCookingEntry(read, onEdit);

    const view = cookingEntryViewOf({ ...entry, read, copy, unavailable, onLeave, onEdit, onHome });

    switch (view.kind) {
        case 'loading':
            return loadingFrame({ copy, phase: view.phase, onLeave });
        case 'notice':
            return noticeFrame(view.notice, copy);
        case 'session':
            return <CookingSessionScreen key={view.recipe.id} recipe={view.recipe} onLeave={onLeave} />;
    }
};
