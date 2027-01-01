/**
 * The public version's pages and what the cook has done on them. The state is a union of pages: `screenOf` derives the
 * page from the server's reads and this reducer holds only what the cook did, so nothing of the server is copied or
 * kept in step. Rules: `specs/003B-public-rewrite/spec.md` FR-044 and FR-044a, `docs/design/publicVersion/spec.md`.
 *
 * @pattern State - the pages are the states, and `screenOf` with the reducer name every transition
 */
import type { ImportItemRead } from '@kitchensink/recipe-service-client';
import type {
    PublicVersionJobResponse,
    PublicVersionOffer,
    PublicVersionRefusal,
    PublishPublicVersionRequest,
} from '@kitchensink/schema-recipe';

/** The attempts a cook has for one version before the page says it is the last. */
export const PUBLIC_VERSION_ATTEMPT_LIMIT = 3;

/** Where the flow was opened: an import item, or a saved recipe with its latest job. */
export type ImportChoiceEntry =
    | { readonly kind: 'item'; readonly importId: string; readonly ordinal: number }
    | { readonly kind: 'recipe'; readonly recipeId: string; readonly jobId?: string };

/** "For everyone" while nothing is saved; `both` and `later` have a private copy and the same exits. */
export type ImportChoicePath = 'public' | 'both' | 'later';

/** One server read as the page needs it. */
export interface Read<TData> {
    readonly data: TData | undefined;
    /** The server answered "not found". */
    readonly gone: boolean;
    /** The read has no answer and will not get one by waiting: it failed, or there is no connection. */
    readonly failed: boolean;
    readonly fetching: boolean;
}

export interface ImportChoiceFacts {
    readonly entry: ImportChoiceEntry;
    readonly item: Read<ImportItemRead>;
    /** The job of {@link jobIdOf}; not read when there is none. */
    readonly job: Read<PublicVersionJobResponse>;
    /** The later route's offer, asked at `share`. An answer without `offer` holds a word this app does not know. */
    readonly shareOffer: Read<{ readonly offer?: PublicVersionOffer | undefined }>;
    /** The later route's offer, asked once for each version that is ready. */
    readonly versionOffer: Read<{ readonly offer?: PublicVersionOffer | undefined }>;
}

/** Which version an edit or a notice belongs to. It is not applied to another. */
export interface VersionKey {
    readonly jobId: string;
    readonly attempts: number;
}

type Refusal<TCode extends PublicVersionRefusal['code']> = Extract<PublicVersionRefusal, { code: TCode }>;

/** The last thing to tell the cook. With `of`, it is about that version only. */
export type Notice = { readonly of?: VersionKey } & (
    | {
          readonly kind:
              | 'pickOne'
              | 'offerChanged'
              | 'offline'
              | 'itemNotReady'
              | 'laterFailed'
              | 'privateSlotsFull'
              | 'linesChanged'
              | 'copyChanged'
              | 'tooSimilar'
              | 'checkUnavailable'
              | 'attemptsUsed'
              | 'notSent'
              | 'publishNoAnswer'
              | 'saveFailed';
      }
    | { readonly kind: 'allowance'; readonly resetsAt: string | undefined }
    | { readonly kind: 'unsafe'; readonly details: Refusal<'UNSAFE_CHARACTERS'>['details'] }
    | { readonly kind: 'factFlags'; readonly flags: Refusal<'FACT_FLAGS'>['details']['flags'] }
    | { readonly kind: 'publicExists'; readonly recipeId: string | null }
    | { readonly kind: 'unreadLines'; readonly lines: Refusal<'LINES_UNREAD'>['details']['lines'] }
);

export interface VersionEdits {
    readonly of: VersionKey;
    readonly title?: string;
    readonly steps?: readonly { readonly text: string }[];
}

/** The buttons that leave a page or drop its edits. */
export type ExitButton = 'back' | 'keepPrivate' | 'discard' | 'stop' | 'retry' | 'saveCopy' | 'close' | 'done';

/** What the cook did in this visit. */
export interface ImportChoiceLocal {
    readonly selected: 'public' | 'both' | null;
    readonly leaveOut: readonly number[];
    readonly edits: VersionEdits | null;
    readonly notice: Notice | null;
    /** The publish that waits for the age question; `ageAsked` stays after it, so the question is asked once. */
    readonly ageRequest: PublishPublicVersionRequest | null;
    readonly ageAsked: boolean;
    /** The job that this visit started or published. */
    readonly started: { readonly jobId: string; readonly path: ImportChoicePath } | null;
    /** She went back from the reading page. */
    readonly atChoice: boolean;
    /** She pressed "Share a public version". */
    readonly shared: boolean;
    readonly published: { readonly recipeId: string; readonly replayed: boolean } | null;
    /** An answer sent her to a saved recipe. */
    readonly leftFor: string | null;
    readonly discarded: 'discardDone' | 'deadEndClosed' | null;
    /** The button that waits for her to confirm that her edits go. */
    readonly asking: ExitButton | null;
    /** When the private places were read as full, so that the next read of them can say otherwise. */
    readonly slotsFullAt: number | null;
}

export const INITIAL_IMPORT_CHOICE: ImportChoiceLocal = {
    selected: null,
    leaveOut: [],
    edits: null,
    notice: null,
    ageRequest: null,
    ageAsked: false,
    started: null,
    atChoice: false,
    shared: false,
    published: null,
    leftFor: null,
    discarded: null,
    asking: null,
    slotsFullAt: null,
};

export type ImportChoiceEvent =
    | { readonly type: 'selected'; readonly choice: 'public' | 'both' }
    | { readonly type: 'leaveOutToggled'; readonly place: number }
    | {
          readonly type: 'edited';
          readonly of: VersionKey;
          readonly title?: string;
          readonly steps?: VersionEdits['steps'];
      }
    | { readonly type: 'noticed'; readonly notice: Notice | null }
    | { readonly type: 'started'; readonly jobId: string; readonly path: ImportChoicePath }
    | { readonly type: 'published'; readonly recipeId: string; readonly replayed: boolean }
    | { readonly type: 'leftFor'; readonly recipeId: string }
    | { readonly type: 'discarded'; readonly announce: 'discardDone' | 'deadEndClosed' }
    | { readonly type: 'offerChanged' }
    | { readonly type: 'wentToChoice' }
    | { readonly type: 'shared' }
    | { readonly type: 'ageNeeded'; readonly request: PublishPublicVersionRequest }
    | { readonly type: 'ageAnswered' }
    | { readonly type: 'asked'; readonly button: ExitButton }
    | { readonly type: 'unasked' }
    | { readonly type: 'editsDropped' }
    | { readonly type: 'slotsFull'; readonly at: number };

/** The same key, or not. Pure. */
export function sameVersion(left: VersionKey, right: VersionKey): boolean {
    return left.jobId === right.jobId && left.attempts === right.attempts;
}

function toggled(places: readonly number[], place: number): readonly number[] {
    return places.includes(place) ? places.filter((other) => other !== place) : [...places, place];
}

function edited(state: ImportChoiceLocal, event: Extract<ImportChoiceEvent, { type: 'edited' }>): ImportChoiceLocal {
    const { of, title, steps } = event;
    const kept = state.edits !== null && sameVersion(state.edits.of, of) ? state.edits : { of };

    return {
        ...state,
        edits: { ...kept, ...(title !== undefined && { title }), ...(steps !== undefined && { steps }) },
    };
}

/** What the cook did, applied. Pure. A refusal, a read and a lost connection leave her edits alone. */
export function importChoiceReducer(state: ImportChoiceLocal, event: ImportChoiceEvent): ImportChoiceLocal {
    switch (event.type) {
        case 'selected':
            return { ...state, selected: event.choice, notice: null };
        case 'leaveOutToggled':
            return { ...state, leaveOut: toggled(state.leaveOut, event.place) };
        case 'edited':
            return edited(state, event);
        case 'noticed':
            return { ...state, notice: event.notice };
        case 'started':
            return {
                ...state,
                started: { jobId: event.jobId, path: event.path },
                atChoice: false,
                notice: null,
                ageAsked: false,
            };
        case 'published':
            return { ...state, published: { recipeId: event.recipeId, replayed: event.replayed }, edits: null };
        case 'leftFor':
            return { ...state, leftFor: event.recipeId, edits: null };
        case 'discarded':
            return { ...state, discarded: event.announce, edits: null };
        case 'offerChanged':
            return { ...state, selected: null, notice: { kind: 'offerChanged' } };
        case 'wentToChoice':
            return { ...state, atChoice: true, notice: null };
        case 'shared':
            return { ...state, shared: true, notice: null };
        case 'ageNeeded':
            return { ...state, ageRequest: event.request, ageAsked: true, notice: null };
        case 'ageAnswered':
            return { ...state, ageRequest: null };
        case 'asked':
            return { ...state, asking: event.button };
        case 'unasked':
            return { ...state, asking: null };
        case 'editsDropped':
            return { ...state, edits: null, asking: null };
        case 'slotsFull':
            return { ...state, slotsFullAt: event.at, notice: { kind: 'privateSlotsFull' } };
    }
}

/** The job the flow follows: this visit's, then the item's or the entry's. Pure. */
export function jobIdOf(
    entry: ImportChoiceEntry,
    local: ImportChoiceLocal,
    item: ImportItemRead | undefined,
): string | undefined {
    if (local.started !== null) {
        return local.started.jobId;
    }

    return entry.kind === 'recipe' ? entry.jobId : item?.item.publicVersionJob?.jobId;
}

/** `both` after a Both Start, `later` on a saved recipe, else "For everyone". Pure. */
export function pathOf(entry: ImportChoiceEntry, local: ImportChoiceLocal): ImportChoicePath {
    return entry.kind === 'recipe' ? 'later' : (local.started?.path ?? 'public');
}
