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
import { useQueries, type UseQueryResult } from '@tanstack/react-query';
import { dequal } from 'dequal/lite';
import { useState } from 'react';

import { cookingReadOf, cookingReadSourceOf } from '../cookingRead.js';
import { cookingMessages, type CookingMessages } from '../messages.js';
import { timerNameOf } from '../timer/timerCopy.js';
import { timerStepOf } from '../timer/timerStep.js';
import { homeCardOf, settledCardOf, type HomeCard } from './homeCard.js';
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
    readonly timer: ResumeTimerView | undefined;
}

/** The form each recipe's card last settled in, for one viewer. */
interface SettledCards {
    readonly viewerId: string | undefined;
    readonly cards: Readonly<Record<string, HomeCard>>;
}

/** No prototype: a recipe id is data. */
const noCards = (from: Readonly<Record<string, HomeCard>> = {}): Record<string, HomeCard> =>
    Object.assign(Object.create(null) as Record<string, HomeCard>, from);

const NONE_SETTLED: SettledCards = { viewerId: undefined, cards: noCards() };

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
    settled: HomeCard | undefined,
): ResumeCardData {
    const gone = error !== null && isNotFoundError(error);

    const retry = (): void => {
        void refetch();
    };

    // One rule decides gone and failed, for a read with a recipe and for one without.
    const read = cookingReadOf(
        data === undefined
            ? {
                  recipeId,
                  subject: viewer.id,
                  recipe: undefined,
                  failure: error === null ? undefined : { gone, offline: !online },
                  viewer: { known: viewer.known, isOwner: false },
                  retry,
              }
            : cookingReadSourceOf(data, viewer, retry, gone),
    );
    const answer = homeCardOf({
        entry,
        read,
        ...(data === undefined ? {} : { cover: data }),
        parked: fetchStatus === 'paused',
        online,
    });
    const card = settledCardOf(settled, answer);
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
 * @param online - Whether the device has a network, which the host reads.
 * @returns Each card's data.
 * @sideEffect Reads each recipe through the shared recipe-detail query.
 */
export function useResumeCards(
    sessions: readonly HomeSession[],
    viewer: ResumeViewer,
    nowMs: number,
    online: boolean,
): readonly ResumeCardData[] {
    const client = useRecipeServiceClient();
    const results = useQueries({
        queries: sessions.map(({ recipeId }) => recipeQueries(client).detail(recipeId)),
    });
    const cooking = useMessages(cookingMessages);
    const home = useMessages(homeResumeMessages);
    const locale = useLocale();
    const context = { viewer, nowMs, online, copy: { cooking, home, locale } };

    const [held, setHeld] = useState(NONE_SETTLED);
    // Another cook starts from nothing.
    const kept = held.viewerId === viewer.id ? held.cards : NONE_SETTLED.cards;
    const cards = sessions.flatMap((session, at) => {
        const result = results.at(at);

        return result === undefined ? [] : resumeCardDataOf(session, result, context, kept[session.recipeId]);
    });
    const settled = noCards(kept);

    for (const { recipeId, card } of cards) {
        if (card.kind !== 'loading') {
            settled[recipeId] = card;
        }
    }

    // State replaced during render, as React allows for state derived from a changed input.
    if (held.viewerId !== viewer.id || !dequal(settled, kept)) {
        setHeld({ viewerId: viewer.id, cards: settled });
    }

    return cards;
}
