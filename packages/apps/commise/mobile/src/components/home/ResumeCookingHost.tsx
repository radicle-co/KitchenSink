/**
 * @module home/ResumeCookingHost — the Home surface's render-map entry for the open dishes (mobile): the viewer, the
 * visit, whether Home is on the screen and the ways out.
 *
 * @pattern Adapter — the session, the navigator and the app's state, to `ResumeSection`'s props
 */
import { ResumeSection, ResumeShownContext, useAppReturns } from '@commise/features-cooking/home';
import { claimedViewerIdOf, viewerIdOf, viewerKnown } from '@commise/features-recipes/detail';
import { useFocusEffect, useIsFocused, useNavigation } from '@react-navigation/native';
import { onlineManager } from '@tanstack/react-query';
import { useCallback, useContext, useState, useSyncExternalStore, type JSX } from 'react';

import { useSessionClaims } from '../../hooks/useSessionClaims.js';
import { useUserProfile } from '../../hooks/useUserProfile.js';
import { ResumeCookingRoutesContext } from './resumeCookingRoutes.js';

/**
 * How many times Home came back into view: the tab gets the focus, or the app returns with Home mounted.
 *
 * @sideEffect Listens to the navigator's focus and to the app's focus.
 */
function useVisits(): number {
    const returns = useAppReturns();
    const [focuses, setFocuses] = useState(0);

    useFocusEffect(
        useCallback(() => {
            setFocuses((last) => last + 1);
        }, []),
    );

    return returns + focuses;
}

/**
 * The open dishes' render-map entry.
 *
 * @returns The section, wired to Home's ways out.
 * @throws {Error} Outside a Home surface, which provides them.
 * @componentKind orchestration
 */
export function ResumeCookingHost(): JSX.Element {
    const routes = useContext(ResumeCookingRoutesContext);

    if (routes === null) {
        throw new Error('ResumeCookingHost must render inside a HomeWidgetSurface.');
    }

    const online = useSyncExternalStore(
        (notify) => onlineManager.subscribe(notify),
        () => onlineManager.isOnline(),
        () => onlineManager.isOnline(),
    );
    const visit = useVisits();
    // A tab keeps Home mounted behind another screen.
    const focused = useIsFocused();
    const navigation = useNavigation();
    const sessionClaims = useSessionClaims();
    const profile = useUserProfile();
    const viewerId = viewerIdOf(claimedViewerIdOf(sessionClaims), profile.data?.user.id);

    return (
        <ResumeShownContext value={focused}>
            <ResumeSection
                visit={visit}
                viewer={{ id: viewerId, known: viewerKnown(viewerId, profile.isLoading) }}
                online={online}
                {...routes}
                // It runs after a write: by then another screen may cover Home.
                focusAfterSection={() => {
                    if (navigation.isFocused()) {
                        routes.focusAfterSection();
                    }
                }}
            />
        </ResumeShownContext>
    );
}
