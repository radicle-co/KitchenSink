/**
 * @module home/homeSeen — what Home's section last showed, and what it says aloud when that changes (KTD11): it says what
 * the cook did not do, and nothing while Home is not on the screen.
 */
import { fillTemplate } from '@commise/i18n';

export interface HomeSeen {
    readonly ids: readonly string[];
    readonly titles: Readonly<Partial<Record<string, string>>>;
    /** The count of the last Undo taken in. */
    readonly undos: number;
    /** The dishes the cook ended here: their going needs no words. */
    readonly mine: readonly string[];
    readonly announcement: { readonly text: string; readonly occurrence: number };
}

export interface HomeFacts {
    /** The open dishes, or `undefined` while there is no record: loading, or signed out. */
    readonly ids: readonly string[] | undefined;
    /** The titles read now, by recipe id. */
    readonly titles: Readonly<Partial<Record<string, string>>>;
    readonly shown: boolean;
    readonly undone: { readonly occurrence: number; readonly announcement: string | undefined } | undefined;
    readonly words: { readonly ended: string; readonly endedUnnamed: string };
}

export const NOTHING_SEEN: HomeSeen = {
    ids: [],
    titles: {},
    undos: 0,
    mine: [],
    announcement: { text: '', occurrence: 0 },
};

/** What is said about this change, if anything. Pure. */
function saidOf(seen: HomeSeen, ids: readonly string[], { shown, undone, words }: HomeFacts): string | undefined {
    if (!shown) {
        return undefined;
    }

    if (undone !== undefined && undone.occurrence !== seen.undos) {
        return undone.announcement;
    }

    const removed = seen.ids.find((id) => !ids.includes(id) && !seen.mine.includes(id));

    if (removed === undefined) {
        return undefined;
    }

    const title = seen.titles[removed];

    return title === undefined ? words.endedUnnamed : fillTemplate(words.ended, { recipe: title });
}

/**
 * What is seen after a render's facts. Pure.
 *
 * @param seen - What was seen before.
 * @param facts - What the record, the reads and the host say now.
 * @returns The same value when nothing changed, so a caller can keep it as state.
 */
export function seenAfter(seen: HomeSeen, facts: HomeFacts): HomeSeen {
    const { ids, undone } = facts;

    // No record is not a dish that ended.
    if (ids === undefined) {
        return seen.ids.length === 0 ? seen : { ...NOTHING_SEEN, undos: seen.undos };
    }

    const undos = undone?.occurrence ?? 0;
    const titles = { ...seen.titles, ...facts.titles };
    const back = ids.filter((id) => !seen.ids.includes(id));
    const mine = seen.mine.filter((id) => !back.includes(id));
    const unchanged =
        undos === seen.undos &&
        mine.length === seen.mine.length &&
        ids.length === seen.ids.length &&
        ids.every((id, at) => id === seen.ids[at]) &&
        Object.entries(titles).every(([id, title]) => seen.titles[id] === title);

    if (unchanged) {
        return seen;
    }

    const text = saidOf(seen, ids, facts);

    return {
        ids,
        titles,
        undos,
        mine,
        announcement: text === undefined ? seen.announcement : { text, occurrence: seen.announcement.occurrence + 1 },
    };
}
