'use client';

/**
 * @module useResumeCards — the reads of the recipes on the drawn cards. A card shows the recipe as it is now (redteam2, 6),
 * so it does not hold the first answer as cooking mode does, and it writes nothing: no read on Home ends a session (P30).
 *
 * @pattern Adapter — the recipe query's facts to the pure `homeCardOf`
 */
import { isNotFoundError, recipeQueries } from '@kitchensink/recipe-service-client';
import type { RecipeDetail } from '@kitchensink/recipe-core';
import { useRecipeServiceClient } from '@kitchensink/recipe-service-client/hooks';
import type { Locale } from '@commise/i18n';
import { useLocale, useMessages } from '@commise/i18n/react';
import { onlineManager, useQueries, type UseQueryResult } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';

import { cookingReadOf, cookingReadSourceOf } from '../cookingRead.js';
import type { CookingScreenRead } from '../cookingViewProps.js';
import { cookingMessages, type CookingMessages } from '../messages.js';
import { timerNameOf } from '../timer/timerCopy.js';
import { timerStepOf } from '../timer/timerStep.js';
import { homeCardOf, type HomeCard } from './homeCard.js';
import type { HomeSession } from './homeSessions.js';
import { homeTimerLineOf } from './homeTimerLine.js';
import { homeResumeMessages, type HomeResumeMessages } from './messages.js';
import { resumeTimerViewOf, type ResumeTimerView } from './resumeTimerView.js';

/** Who is looking, by the recipe page's one viewer rule, and whether that is known yet. */
export interface ResumeViewer {
    readonly id: string | undefined;
    readonly known: boolean;
}

export interface ResumeCardData {
    readonly recipeId: string;
    readonly card: HomeCard;
    /** The recipe's name and photo, once read and still available. */
    readonly title: string | undefined;
    readonly photoUrl: string | undefined;
    readonly cuisine: string | undefined;
    readonly timer: ResumeTimerView | undefined;
}

const isOnline = (): boolean => onlineManager.isOnline();

interface ResumeCopy {
    readonly cooking: CookingMessages;
    readonly home: HomeResumeMessages;
    readonly locale: Locale;
}

/** One dish's card from its recipe read. Pure. */
function resumeCardDataOf(
    { recipeId, entry, timers }: HomeSession,
    { data, error, fetchStatus, refetch }: UseQueryResult<RecipeDetail>,
    { viewer, nowMs, online, copy }: { viewer: ResumeViewer; nowMs: number; online: boolean; copy: ResumeCopy },
): ResumeCardData {
    const gone = error !== null && isNotFoundError(error);

    const retry = (): void => {
        void refetch();
    };

    let read: CookingScreenRead = { kind: 'pending', retry };

    if (data !== undefined) {
        read = cookingReadOf(cookingReadSourceOf(data, viewer, retry, gone));
    } else if (error !== null) {
        read = gone ? { kind: 'gone' } : { kind: 'failed', offline: !online, retry };
    }

    const card = homeCardOf({ entry, read, parked: fetchStatus === 'paused', online });
    const recipe = card.kind === 'unavailable' ? undefined : data;
    const line = homeTimerLineOf(
        timers,
        recipeId,
        recipe &&
            ((timer) => {
                const name = timerNameOf(timer, timerStepOf(timer, recipe), copy.cooking.timer);

                // The fallback "Step 4" is no name: the card says the step already (redteam2, 3).
                return name.isFallback ? undefined : name.text;
            }),
        nowMs,
    );

    return {
        recipeId,
        card,
        title: recipe?.title,
        photoUrl: recipe?.coverPhotoUrl,
        cuisine: recipe?.cuisine,
        timer:
            line && resumeTimerViewOf(line, { home: copy.home, duration: copy.cooking.duration, locale: copy.locale }),
    };
}

/**
 * What the drawn dishes' cards draw.
 *
 * @param sessions - The drawn dishes, in order.
 * @param viewer - Who is looking.
 * @param nowMs - Home's clock.
 * @returns Each card's data, and whether the device has a network.
 * @sideEffect Reads each recipe through the shared recipe-detail query.
 */
export function useResumeCards(
    sessions: readonly HomeSession[],
    viewer: ResumeViewer,
    nowMs: number,
): { readonly cards: readonly ResumeCardData[]; readonly online: boolean } {
    const client = useRecipeServiceClient();
    const results = useQueries({
        queries: sessions.map(({ recipeId }) => recipeQueries(client).detail(recipeId)),
    });
    const online = useSyncExternalStore((notify) => onlineManager.subscribe(notify), isOnline, isOnline);
    const cooking = useMessages(cookingMessages);
    const home = useMessages(homeResumeMessages);
    const locale = useLocale();
    const context = { viewer, nowMs, online, copy: { cooking, home, locale } };

    return {
        cards: sessions.flatMap((session, at) => {
            const result = results[at];

            return result === undefined ? [] : resumeCardDataOf(session, result, context);
        }),
        online,
    };
}
