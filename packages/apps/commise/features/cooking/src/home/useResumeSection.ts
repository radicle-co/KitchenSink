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
import { useState } from 'react';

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
    /** Runs inside the press on Undo. */
    readonly onUndoPress?: (recipeId: string) => void;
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
    readonly announcement: { readonly text: string; readonly occurrence: number };
    readonly showAll: () => void;
    readonly end: (recipeId: string) => void;
    readonly onFocusRequestHandled: () => void;
}

interface Seen {
    readonly ids: readonly string[];
    readonly titles: Readonly<Record<string, string>>;
    readonly undos: number;
    readonly announcement: ResumeSectionState['announcement'];
}

const NOTHING_SEEN: Seen = { ids: [], titles: {}, undos: 0, announcement: { text: '', occurrence: 0 } };

/**
 * The section's state.
 *
 * @param input - The visit, the viewer and the host's two callbacks.
 * @returns What to draw and what the cards can do.
 * @sideEffect Reads the recipes; End and Undo write the kept record.
 */
export function useResumeSection({
    visit,
    viewer,
    focusAfterSection,
    onUndoPress,
}: ResumeSectionInput): ResumeSectionState {
    const { doc } = useKeptSession();
    const { sessions, nowMs, stripKey } = useHomeSessions(visit);
    const [expanded, setExpanded] = useState(false);
    const drawn = expanded ? sessions : sessions.slice(0, FIRST_CARDS);
    const { cards, online } = useResumeCards(drawn, viewer, nowMs);
    const { end, endLabelOf, shortEndOf, undone } = useEndSession(onUndoPress);
    const copy = useMessages(homeResumeMessages);
    const [focusFor, setFocusFor] = useState<string>();
    // The dishes this screen ended: their going needs no announcement.
    const [mine, setMine] = useState<readonly string[]>([]);
    const [seen, setSeen] = useState(NOTHING_SEEN);

    const ids = sessions.map(({ recipeId }) => recipeId);
    const titles = { ...seen.titles };

    for (const { recipeId, title } of cards) {
        if (title !== undefined) {
            titles[recipeId] = title;
        }
    }

    const next = nextSeen();

    // State replaced during render, as React allows for state derived from a changed input; no effect, no ref.
    if (next !== seen) {
        setSeen(next);

        if (next.undos !== seen.undos && undone !== undefined) {
            setFocusFor(undone.recipeId);
            setMine(mine.filter((id) => id !== undone.recipeId));
        }
    }

    function nextSeen(): Seen {
        // No record (loading, or signed out) is not a dish that ended.
        if (doc === undefined) {
            return seen.ids.length === 0 ? seen : { ...NOTHING_SEEN, undos: seen.undos };
        }

        const undos = undone?.occurrence ?? 0;
        const removed = seen.ids.filter((id) => !ids.includes(id) && !mine.includes(id));
        let text: string | undefined;

        if (undos !== seen.undos) {
            text = undone?.announcement;
        } else if (removed[0] !== undefined) {
            const title = titles[removed[0]];

            text = title === undefined ? copy.endedUnnamed : copy.ended.replace('{recipe}', title);
        }

        const unchanged =
            undos === seen.undos &&
            ids.length === seen.ids.length &&
            ids.every((id, at) => id === seen.ids[at]) &&
            Object.keys(titles).length === Object.keys(seen.titles).length;

        if (unchanged) {
            return seen;
        }

        return {
            ids,
            titles,
            undos,
            announcement:
                text === undefined ? seen.announcement : { text, occurrence: seen.announcement.occurrence + 1 },
        };
    }

    const endDish = async (recipeId: string): Promise<void> => {
        const at = drawn.findIndex((session) => session.recipeId === recipeId);
        // Chosen before the card is gone.
        const neighbour = (drawn[at + 1] ?? drawn[at - 1])?.recipeId;
        setMine((ended) => [...ended, recipeId]);

        if (!(await end(recipeId))) {
            setMine((ended) => ended.filter((id) => id !== recipeId));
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
