'use client';

/**
 * @module useResumeCard — one card's read of its recipe. It shows the recipe as it is now (redteam2, 6), so it does not
 * hold the first answer as cooking mode does, and it writes nothing: no read on Home ends a session (P30).
 *
 * @pattern Adapter — the recipe query's facts to the pure `homeCardOf`
 */
import { isNotFoundError, recipeQueries } from '@kitchensink/recipe-service-client';
import { useRecipeServiceClient } from '@kitchensink/recipe-service-client/hooks';
import { useLocale, useMessages } from '@commise/i18n/react';
import { onlineManager, useQuery } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';

import { cookingReadOf, cookingReadSourceOf } from '../cookingRead.js';
import type { CookingScreenRead } from '../cookingViewProps.js';
import { cookingMessages } from '../messages.js';
import { timerNameOf } from '../timer/timerCopy.js';
import { timerStepOf } from '../timer/timerStep.js';
import { homeCardOf, type HomeCard } from './homeCard.js';
import type { HomeSession } from './homeSessions.js';
import { homeTimerLineOf } from './homeTimerLine.js';
import { homeResumeMessages } from './messages.js';
import { resumeTimerViewOf, type ResumeTimerView } from './resumeTimerView.js';

/** Who is looking, by the recipe page's one viewer rule, and whether that is known yet. */
export interface ResumeViewer {
    readonly id: string | undefined;
    readonly known: boolean;
}

export interface ResumeCardData {
    readonly card: HomeCard;
    /** The recipe's name and photo, once read and still available. */
    readonly title: string | undefined;
    readonly photoUrl: string | undefined;
    readonly cuisine: string | undefined;
    readonly timer: ResumeTimerView | undefined;
}

const isOnline = (): boolean => onlineManager.isOnline();

/**
 * What one dish's card draws.
 *
 * @param session - The dish: its recipe, entry and timers.
 * @param viewer - Who is looking.
 * @param nowMs - Home's clock.
 * @returns The card form, the recipe's facts and the timer view.
 * @sideEffect Reads the recipe through the shared recipe-detail query.
 */
export function useResumeCard(session: HomeSession, viewer: ResumeViewer, nowMs: number): ResumeCardData {
    const { recipeId, entry, timers } = session;
    const client = useRecipeServiceClient();
    const { data, error, fetchStatus, refetch } = useQuery(recipeQueries(client).detail(recipeId));
    const online = useSyncExternalStore((notify) => onlineManager.subscribe(notify), isOnline, isOnline);
    const copy = useMessages(cookingMessages);
    const home = useMessages(homeResumeMessages);
    const locale = useLocale();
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
                const name = timerNameOf(timer, timerStepOf(timer, recipe), copy.timer);

                // The fallback "Step 4" is no name: the card says the step already (redteam2, 3).
                return name.isFallback ? undefined : name.text;
            }),
        nowMs,
    );

    return {
        card,
        title: recipe?.title,
        photoUrl: recipe?.coverPhotoUrl,
        cuisine: recipe?.cuisine,
        timer: line && resumeTimerViewOf(line, { home, duration: copy.duration, locale }),
    };
}
