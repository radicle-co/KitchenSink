'use client';

/**
 * @module useResumeSection — what Home's section of open dishes draws and does, on both platforms. It holds End and its
 * Undo, because the card the cook pressed is gone when Undo is pressed, and it stays with no dish left, to say what
 * happened.
 *
 * @pattern Mediator — the cards, End with Undo and the announcements meet here, and no card knows another.
 */
import { useEndSession, useKeptSession, type EndSession } from '@commise/features-recipes/session';
import { useMessages } from '@commise/i18n/react';
import { useContext, useState } from 'react';

import { useAlarmSound } from '../timer/alarmSound.js';
import { ResumeOfflineContext } from './resumeOfflineContext.js';
import { ResumeShownContext } from './resumeShownContext.js';
import { NOTHING_SEEN, seenAfter, type HomeSeen } from './homeSeen.js';
import { homeResumeMessages, type HomeResumeMessages } from './messages.js';
import { useHomeSessions } from './useHomeSessions.js';
import { useResumeCards, type ResumeCardData, type ResumeViewer } from './useResumeCards.js';

/** How many cards stand before "Show all". */
const FIRST_CARDS = 6;

export interface ResumeSectionInput {
    /** Counts the visits of Home. */
    readonly visit: number;
    /** Who is looking. */
    readonly viewer: ResumeViewer;
    /** Where the focus goes when the last card is gone. */
    readonly focusAfterSection: () => void;
}

export interface ResumeSectionCard extends ResumeCardData {
    /** The words of End, which count the recipe's timers. */
    readonly endLabel: string;
    /** The same on a narrow control. */
    readonly shortEnd: ReturnType<EndSession['shortEndOf']>;
    /** Whether this card's first control is asked to take the focus. */
    readonly focusRequested: boolean;
}

export interface ResumeSectionState {
    readonly copy: HomeResumeMessages;
    readonly cards: readonly ResumeSectionCard[];
    /** How many dishes are open, drawn or not. */
    readonly count: number;
    readonly stripKey: number;
    /** Say once that the device is offline: some card has no recipe to show. */
    readonly offline: boolean;
    readonly announcement: HomeSeen['announcement'];
    readonly showAll: () => void;
    readonly end: (recipeId: string) => void;
    readonly onFocusRequestHandled: () => void;
}

/**
 * The section's state.
 *
 * @param input - The visit, the viewer and where the focus goes at the end.
 * @returns What to draw and what the cards can do.
 * @sideEffect Reads the recipes; End and Undo write the kept record.
 */
export function useResumeSection({ visit, viewer, focusAfterSection }: ResumeSectionInput): ResumeSectionState {
    // While Home is not on the screen, nothing is said and no card takes the focus.
    const shown = useContext(ResumeShownContext);
    const online = !useContext(ResumeOfflineContext);
    const { doc } = useKeptSession();
    const { sessions, nowMs, stripKey } = useHomeSessions(visit);
    const [expanded, setExpanded] = useState(false);
    const drawn = expanded ? sessions : sessions.slice(0, FIRST_CARDS);
    const cards = useResumeCards(drawn, viewer, nowMs, online);
    const sound = useAlarmSound();
    // A browser lets only a press make the alarm sound ready, and Undo brings a dish's timers back.
    const { end, endLabelOf, shortEndOf, undone } = useEndSession(() => {
        sound.prime();
    });
    const copy = useMessages(homeResumeMessages);
    const [focusFor, setFocusFor] = useState<string>();
    const [seen, setSeen] = useState(NOTHING_SEEN);

    const titles = Object.create(null) as Record<string, string>;

    for (const { recipeId, card } of cards) {
        if (card.kind === 'full') {
            titles[recipeId] = card.title;
        }
    }

    const next = seenAfter(seen, {
        ids: doc === undefined ? undefined : sessions.map(({ recipeId }) => recipeId),
        titles,
        shown,
        undone,
        words: copy,
    });

    // State replaced during render, as React allows for state derived from a changed input; no effect, no ref.
    if (next !== seen) {
        setSeen(next);

        if (shown && next.undos !== seen.undos && undone !== undefined) {
            setFocusFor(undone.recipeId);
        }
    }

    // A request for a card that is not drawn, or made before Home left the screen, would take the focus later.
    if (focusFor !== undefined && (!shown || !drawn.some(({ recipeId }) => recipeId === focusFor))) {
        setFocusFor(undefined);
    }

    const endDish = async (recipeId: string): Promise<void> => {
        const at = drawn.findIndex((session) => session.recipeId === recipeId);
        // Chosen before the card is gone.
        const neighbour = (drawn.at(at + 1) ?? (at > 0 ? drawn.at(at - 1) : undefined))?.recipeId;
        setSeen((last) => ({ ...last, mine: [...last.mine, recipeId] }));

        if (!(await end(recipeId))) {
            setSeen((last) => ({ ...last, mine: last.mine.filter((id) => id !== recipeId) }));
        } else if (neighbour === undefined) {
            focusAfterSection();
        } else {
            setFocusFor(neighbour);
        }
    };

    return {
        copy,
        cards: cards.map((data) => ({
            ...data,
            endLabel: endLabelOf(data.recipeId),
            shortEnd: shortEndOf(data.recipeId),
            focusRequested: data.recipeId === focusFor,
        })),
        count: sessions.length,
        stripKey,
        offline: !online && cards.some(({ card }) => card.kind === 'fallback'),
        announcement: seen.announcement,
        showAll: () => {
            // The pressed button goes away, so the focus goes to the first card it brought (KTD6).
            setFocusFor(sessions[FIRST_CARDS]?.recipeId);
            setExpanded(true);
        },
        end: (recipeId) => {
            void endDish(recipeId);
        },
        onFocusRequestHandled: () => {
            setFocusFor(undefined);
        },
    };
}
