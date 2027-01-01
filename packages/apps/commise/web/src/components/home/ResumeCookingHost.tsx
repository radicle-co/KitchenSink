'use client';

/**
 * @module home/ResumeCookingHost — the Home surface's render-map entry for the open dishes (web): the routes, the viewer,
 * the visit and where the focus goes when the last card is gone.
 *
 * @pattern Adapter — the router, the session and the page's visibility, to `ResumeSection`'s props
 */
import { useAuth } from '@clerk/nextjs';
import { ResumeSection } from '@commise/features-cooking/home';
import { claimedViewerIdOf, viewerIdOf, viewerKnown } from '@commise/features-recipes/detail';
import { useRouteLocale } from '@commise/i18n/react';
import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type JSX } from 'react';

import { useUserProfile } from '@/hooks/useUserProfile';
import { withBasePath } from '@/lib/basePath';

import { HOME_TITLE_ID, HOME_WIDGETS_ID } from './homeIds';

const HOST_ID = 'home-open-dishes';

/**
 * How many times the page came back into view while Home was mounted.
 *
 * @sideEffect Listens to the document's visibility.
 */
function useVisits(): number {
    const [visits, setVisits] = useState(0);

    // A subscription to the browser, which has no declarative form.
    useEffect(() => {
        const onChange = (): void => {
            if (document.visibilityState === 'visible') {
                setVisits((last) => last + 1);
            }
        };

        document.addEventListener('visibilitychange', onChange);

        return () => {
            document.removeEventListener('visibilitychange', onChange);
        };
    }, []);

    return visits;
}

/**
 * The heading of the next widget, else Home's title (D7).
 *
 * @sideEffect Moves the focus.
 */
function focusAfterSection(): void {
    const own = document.getElementById(HOST_ID);
    const next = [...document.querySelectorAll<HTMLElement>(`#${HOME_WIDGETS_ID} h2`)].find(
        (heading) => own?.contains(heading) !== true,
    );

    if (next !== undefined) {
        next.tabIndex = -1;
    }

    (next ?? document.getElementById(HOME_TITLE_ID))?.focus();
}

/**
 * The open dishes' render-map entry.
 *
 * @returns The section, wired to this app's routes.
 * @componentKind orchestration
 */
export function ResumeCookingHost(): JSX.Element {
    const router = useRouter();
    const locale = useRouteLocale();
    const visit = useVisits();
    const { sessionClaims } = useAuth();
    const profile = useUserProfile();
    const viewerId = viewerIdOf(claimedViewerIdOf(sessionClaims), profile.data?.user.id);
    const recipePath = (recipeId: string): string => `/${locale}/recipes/${encodeURIComponent(recipeId)}`;
    const cookPath = (recipeId: string): string => `${recipePath(recipeId)}/cook`;

    // No box of its own, so an empty section adds no gap to the column.
    return (
        <div id={HOST_ID} className="contents">
            <ResumeSection
                visit={visit}
                viewer={{ id: viewerId, known: viewerKnown(viewerId, profile.isLoading) }}
                focusAfterSection={focusAfterSection}
                recipeHref={(recipeId) => withBasePath(recipePath(recipeId))}
                cookHref={(recipeId) => withBasePath(cookPath(recipeId))}
                onOpenRecipe={(recipeId) => router.push(recipePath(recipeId) as Route)}
                onContinue={(recipeId) => router.push(cookPath(recipeId) as Route)}
            />
        </div>
    );
}
