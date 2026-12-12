/**
 * The cooking-mode screen, an orchestration screen: it reads the recipe and the viewer, and hands `CookingScreen` the read and where each way out
 * goes. The same shape as the web cook route (`CookingRoute`), so one rule decides who is cooking on both platforms.
 *
 * The read is the SAME `recipeQueries(client).detail(id)` the recipe page reads. A 404 is "not available", any other
 * failure is "try again", which resets the boundary and reads again. TanStack's `focusManager` is driven by `AppState`
 * (`query/connectivity.ts`), so returning to the app refetches under a cook on a step; `useCookingRead` holds the first
 * ready read, so that refetch never moves them.
 *
 * @pattern Adapter — the route's params, session and query, to `CookingScreen`'s read and callbacks
 */
import {
    CookingScreen,
    DockHeightContext,
    cookingReadSourceOf,
    useCookingRead,
    type CookingScreenProps,
} from '@commise/features-cooking/mobile';
import { claimedViewerIdOf, viewerIdOf, viewerKnown } from '@commise/features-recipes/detail';
import { ReportPageFootContext } from '@commise/ui/popup-insets';
import { QueryBoundary } from '@commise/query/boundary';
import { isNotFoundError, recipeQueries } from '@kitchensink/recipe-service-client';
import { useRecipeServiceClient } from '@kitchensink/recipe-service-client/hooks';
import { onlineManager, useQueryClient, useSuspenseQuery } from '@tanstack/react-query';
import { useCallback, useContext, type FC } from 'react';

import { useSessionClaims } from '../hooks/useSessionClaims.js';
import { useUserProfile } from '../hooks/useUserProfile.js';
import { useScreenTrace } from '../screenTrace/useScreenTrace.js';

/** Props for {@link CookingModeScreen}. */
export interface CookingModeScreenProps extends Pick<CookingScreenProps, 'onLeave' | 'onEdit' | 'onHome'> {
    /** The recipe being cooked. */
    readonly recipeId: string;
    /** The route's own key, from the route adapter: the foot's reports travel under it, so the screen is not routed. */
    readonly routeKey: string;
}

/**
 * The cooking screen's read boundary around the settled screen.
 *
 * @param props - The recipe id and where each way out goes.
 * @returns The cooking screen in the read's state.
 * @componentKind orchestration
 */
export const CookingModeScreen: FC<CookingModeScreenProps> = ({ recipeId, routeKey, onLeave, onEdit, onHome }) => {
    useScreenTrace('CookingModeScreen');
    const client = useRecipeServiceClient();
    const queryClient = useQueryClient();
    const ways = { onLeave, onEdit, onHome };
    // ONE rule decides who is cooking, for the key below and for the hold inside: the detail page's `viewerIdOf`. A
    // different cook is a different session, so the settled subtree is keyed by it and built again.
    const sessionClaims = useSessionClaims();
    const profile = useUserProfile();
    const viewerId = viewerIdOf(claimedViewerIdOf(sessionClaims), profile.data?.user.id);
    const viewer = { id: viewerId, known: viewerKnown(viewerId, profile.isLoading) };
    const detail = recipeQueries(client).detail(recipeId);

    // The navigator draws the one snackbar host above the dock: this screen's reports carry the route's key it is given.
    const reportFoot = useContext(ReportPageFootContext);
    const reportDock = useCallback(
        (height: number) => {
            reportFoot({ routeKey, height });
        },
        [reportFoot, routeKey],
    );

    const readAgain = (): void => {
        void queryClient.invalidateQueries({ queryKey: detail.queryKey });
    };

    return (
        <DockHeightContext value={reportDock}>
            <QueryBoundary
                loading={<CookingScreen read={{ kind: 'pending', retry: readAgain }} recipeId={recipeId} {...ways} />}
                renderError={({ error, resetErrorBoundary }) => (
                    <CookingScreen
                        recipeId={recipeId}
                        read={
                            isNotFoundError(error)
                                ? { kind: 'gone' }
                                : { kind: 'failed', offline: !onlineManager.isOnline(), retry: resetErrorBoundary }
                        }
                        {...ways}
                    />
                )}
                resetKeys={[recipeId]}
            >
                <SettledCooking
                    key={`${recipeId}|${viewerId ?? ''}`}
                    detail={detail}
                    viewer={viewer}
                    ways={ways}
                    recipeId={recipeId}
                    readAgain={readAgain}
                />
            </QueryBoundary>
        </DockHeightContext>
    );
};

/** Props for {@link SettledCooking}. */
interface SettledCookingProps {
    readonly detail: ReturnType<ReturnType<typeof recipeQueries>['detail']>;
    /** Who is cooking, by the one rule in {@link CookingModeScreen}. */
    readonly viewer: { readonly id: string | undefined; readonly known: boolean };
    readonly ways: Pick<CookingScreenProps, 'onLeave' | 'onEdit' | 'onHome'>;
    /** The route's recipe id, which the exit message names the timer's recipe by. */
    readonly recipeId: string;
    readonly readAgain: () => void;
}

/**
 * The screen once the read has settled: the recipe, and who is looking at it. `useCookingRead` holds the first ready
 * read, so a later refetch that returns a draft, blank steps or a different status does not move a cook off their step.
 */
const SettledCooking: FC<SettledCookingProps> = ({ detail, viewer, ways, recipeId, readAgain }) => {
    const { data: recipe, error } = useSuspenseQuery(detail);
    // The cache keeps the recipe through a failed refetch; only a 404 withholds it on a fresh mount (S43, po P10).
    const lastReadGone = error !== null && isNotFoundError(error);
    const read = useCookingRead(cookingReadSourceOf(recipe, viewer, readAgain, lastReadGone));

    return <CookingScreen read={read} recipeId={recipeId} {...ways} />;
};
