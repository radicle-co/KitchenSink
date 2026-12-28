'use client';

/**
 * The one chooser of the `/legal/sources` frame (003A-DATASOURCES2): the cook's page for a session, the public page for
 * anything else, from the live session. It is the same element for both, so `router.refresh()` after a session ends
 * keeps this component, its focus hook and the focused title.
 *
 * @pattern State — the session, read in one place, selects which frame is drawn
 */
import { useAuth } from '@clerk/nextjs';
import type { FC } from 'react';

import { FocusSurvivesFrame, useFocusOnFrameChange } from './focusOnFrameChange';
import { PublicSourcesContent } from './PublicSourcesContent';
import { SourcesContent } from './SourcesContent';

/**
 * Draws the cook's page for a session and the public page without one.
 *
 * @componentKind orchestration
 */
export const SourcesRouteContent: FC = () => {
    const { isSignedIn } = useAuth();
    const cook = isSignedIn === true;
    const { rootRef, lostFocusRef } = useFocusOnFrameChange(cook);

    return (
        <div ref={rootRef} className="contents">
            <FocusSurvivesFrame key={cook ? 'cook' : 'public'} lostFocusRef={lostFocusRef}>
                {cook ? <SourcesContent /> : <PublicSourcesContent />}
            </FocusSurvivesFrame>
        </div>
    );
};
