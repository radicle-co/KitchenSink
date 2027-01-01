/**
 * @module home/ResumeCookingHost — the Home surface's render-map entry for the open dishes (mobile): the viewer, the
 * visit, whether Home is on the screen and the ways out.
 *
 * @pattern Adapter — the session, the navigator and the app's state, to `ResumeSection`'s props
 */
import { ResumeSection, ResumeShownContext } from '@commise/features-cooking/home';
import { claimedViewerIdOf, viewerIdOf, viewerKnown } from '@commise/features-recipes/detail';
import { useFocusEffect, useIsFocused } from '@react-navigation/native';
import { useCallback, useContext, useEffect, useState, type JSX } from 'react';
import { AppState } from 'react-native';

import { useSessionClaims } from '../../hooks/useSessionClaims.js';
import { useUserProfile } from '../../hooks/useUserProfile.js';
import { ResumeCookingRoutesContext } from './resumeCookingRoutes.js';

/**
 * How many times Home came back into view: the tab gets the focus, or the app returns with Home mounted.
 *
 * @sideEffect Listens to the navigator's focus and to the app's state.
 */
function useVisits(): number {
    const [visits, setVisits] = useState(0);

    useFocusEffect(
        useCallback(() => {
            setVisits((last) => last + 1);
        }, []),
    );
    // A subscription to the operating system, which has no declarative form.
    useEffect(() => {
        const subscription = AppState.addEventListener('change', (state) => {
            if (state === 'active') {
                setVisits((last) => last + 1);
            }
        });

        return () => {
            subscription.remove();
        };
    }, []);

    return visits;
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

    const visit = useVisits();
    // A tab keeps Home mounted behind another screen.
    const focused = useIsFocused();
    const sessionClaims = useSessionClaims();
    const profile = useUserProfile();
    const viewerId = viewerIdOf(claimedViewerIdOf(sessionClaims), profile.data?.user.id);

    return (
        <ResumeShownContext value={focused}>
            <ResumeSection
                visit={visit}
                viewer={{ id: viewerId, known: viewerKnown(viewerId, profile.isLoading) }}
                {...routes}
            />
        </ResumeShownContext>
    );
}
