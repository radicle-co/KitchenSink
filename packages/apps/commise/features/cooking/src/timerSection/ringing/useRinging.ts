'use client';

/**
 * @module useRinging — the sound of a ringing timer and the one announcement for each (id, run) (R23, R58). It holds no
 * silence rule and draws nothing, so it can be called once, wherever a timer may ring.
 *
 * The host keeps a house `LiveRegion` mounted, assertive, with `occurrence`, and passes `announceOnMount` when a timer
 * may already ring as it mounts.
 *
 * @pattern Mediator — the timer store, the sound and the copy meet here
 */
import { fillTemplate } from '@commise/i18n';
import { useMessages, useRouteLocale } from '@commise/i18n/react';
import type { RingingTimer } from '@kitchensink/cooking-core';
import { useState } from 'react';

import { useAlarmSoundDriver } from '../../alarm/useAlarmSoundDriver.js';
import { cookingMessages } from '../../messages.js';
import { useCookingTimers } from '../../timer/useCookingTimers.js';
import { useTimerStore } from '../../timer/useTimerStore.js';
import { timerSectionMessages } from '../timerSectionMessages.js';
import { timerIdentityOf, type TimerRecipe } from '../trayRows.js';

/** What the caller knows. */
export interface RingingInput {
    /** Whether a section with "Stop" is on screen: no sound plays without one (D101). */
    readonly sectionShown: boolean;
    /** The recipe on screen. */
    readonly recipeId: string;
    /** Any recipe by its id, or `undefined` while it cannot be read. */
    readonly recipeOf: (recipeId: string) => TimerRecipe | undefined;
}

/** What the host's live region says. */
export interface RingingAnnouncement {
    readonly announcement: string;
    /** Goes up at each announcement, so the same words are said again. */
    readonly occurrence: number;
}

/** One ring of one timer. */
const ringOf = ({ id, run }: RingingTimer): string => `${id}:${String(run)}`;

/**
 * Sounds the alarm while a timer rings, and words each new ring once.
 *
 * @param input - Whether the section is on screen, and the recipes the names are read from.
 * @returns The latest announcement. Its words are fixed when it is made.
 * @throws {Error} When no `TimerProvider` is above.
 * @sideEffect Starts and stops the alarm sound.
 */
export function useRinging({ sectionShown, recipeId, recipeOf }: RingingInput): RingingAnnouncement {
    const copy = useMessages(timerSectionMessages);
    const cooking = useMessages(cookingMessages);
    const locale = useRouteLocale();
    const store = useTimerStore();
    const { alarmQueue } = useCookingTimers();
    const head = alarmQueue.at(0);

    useAlarmSoundDriver(sectionShown && head !== undefined ? ringOf(head) : undefined);

    const [said, setSaid] = useState<RingingAnnouncement & { readonly rings: ReadonlySet<string> }>({
        rings: new Set(),
        announcement: '',
        occurrence: 0,
    });
    const fresh = alarmQueue.filter((timer) => !said.rings.has(ringOf(timer)));

    if (fresh.length > 0) {
        const words = fresh.map((timer) => {
            const who = timerIdentityOf(timer, {
                state: store.getSnapshot(),
                recipeId,
                recipeOf,
                nowMs: timer.endedAt,
                copy,
                cooking,
                locale,
            });
            const where =
                who.recipe ??
                (who.isFallback ? undefined : fillTemplate(cooking.timer.stepLabel, { n: who.step.number }));
            const done = fillTemplate(copy.bar.ringing, { names: who.name });

            return where === undefined ? `${done}.` : `${done}. ${where}.`;
        });

        setSaid({
            rings: new Set([...said.rings, ...fresh.map(ringOf)]),
            announcement: words.join(' '),
            occurrence: said.occurrence + 1,
        });
    }

    return { announcement: said.announcement, occurrence: said.occurrence };
}
