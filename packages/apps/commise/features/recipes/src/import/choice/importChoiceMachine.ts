/**
 * The public version's pages and what the cook has done on them. The state is a union of pages: `screenOf` derives the
 * page from the server's reads and this reducer holds only what the cook did, so nothing of the server is copied or
 * kept in step. Rules: `specs/003B-public-rewrite/spec.md` FR-044 and FR-044a, `docs/design/publicVersion/spec.md`.
 *
 * @pattern State - the pages are the states, and `screenOf` with the reducer name every transition
 */
import { PUBLIC_VERSION_LIVE_JOB_STATES, type PrivateFoodLine } from '@kitchensink/recipe-core';
import { MAX_PUBLIC_ATTEMPTS } from '@kitchensink/recipe-core/public-version/job-expiry';
import type { ImportItemRead } from '@kitchensink/recipe-service-client';
import type {
    PublicVersionJobResponse,
    PublicVersionOffer,
    PublicVersionRefusal,
    PublishPublicVersionRequest,
    ShownPublicVersionOffer,
} from '@kitchensink/schema-recipe';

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
    /** The last try failed, whether or not an earlier answer is still held. */
    readonly lastFailed: boolean;
}

export interface ImportChoiceFacts {
    readonly entry: ImportChoiceEntry;
    readonly item: Read<ImportItemRead>;
    /** The job of {@link jobIdOf}; not read when there is none. */
    readonly job: Read<PublicVersionJobResponse>;
    /** The later route's offer, asked at `share`. An answer without `offer` holds a word this app does not know. */
    readonly shareOffer: Read<{ readonly offer?: PublicVersionOffer }>;
    /** The later route's offer, asked once for each version that is ready. */
    readonly versionOffer: Read<{ readonly offer?: PublicVersionOffer }>;
}

/** Which version an edit or a notice belongs to. It is not applied to another. */
export interface VersionKey {
    readonly jobId: string;
    readonly attempts: number;
}

type Refusal<TCode extends PublicVersionRefusal['code']> = Extract<PublicVersionRefusal, { code: TCode }>;

/** Something to tell the cook. With `of` it is about that version only; with `on`, about that page only. */
export type Notice = { readonly of?: VersionKey; readonly on?: ImportChoiceScreen['kind'] } & (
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
              | 'titleRequired'
              | 'saveFailed';
      }
    | { readonly kind: 'allowance'; readonly resetsAt: string }
    | { readonly kind: 'unsafe'; readonly details: Refusal<'UNSAFE_CHARACTERS'>['details'] }
    | { readonly kind: 'factFlags'; readonly flags: Refusal<'FACT_FLAGS'>['details']['flags'] }
    | { readonly kind: 'publicExists'; readonly recipeId: string | null }
    | { readonly kind: 'unreadLines'; readonly lines: Refusal<'LINES_UNREAD'>['details']['lines'] }
    /** A public recipe cannot use a food only she can see. A window over the page, so it does not stand. */
    | { readonly kind: 'privateFoods'; readonly lines: readonly PrivateFoodLine[] }
);

export interface VersionEdits {
    readonly of: VersionKey;
    readonly title?: string;
    readonly steps?: readonly { readonly text: string }[];
}

/** The buttons that leave a page or drop its edits. */
export type ExitButton = 'back' | 'keepPrivate' | 'discard' | 'stop' | 'retry' | 'saveCopy' | 'close' | 'done';

/** What a discard says once the import is gone. */
export type DiscardAnnouncement = 'discardDone' | 'deadEndClosed';

/** How the visit ended; a later end takes the place of an earlier one. */
type Outcome =
    | { readonly kind: 'published'; readonly recipeId: string; readonly replayed: boolean }
    /** An answer sent her to a saved recipe. */
    | { readonly kind: 'leftFor'; readonly recipeId: string }
    /** The server said that the import is deleted. */
    | { readonly kind: 'discarded'; readonly announce: DiscardAnnouncement | null };

/** The age question: a Publish waits in it, and it is asked once. */
type AgeState =
    | { readonly kind: 'notAsked' | 'asked' }
    | { readonly kind: 'asking'; readonly request: PublishPublicVersionRequest };

/** What the cook did in this visit. */
export interface ImportChoiceLocal {
    readonly selected: 'public' | 'both' | null;
    readonly leaveOut: readonly number[];
    readonly edits: VersionEdits | null;
    /** A passing message. */
    readonly notice: Notice | null;
    /** A refusal that is a page, or stands for the version: a passing message never takes its place. */
    readonly standing: Notice | null;
    readonly age: AgeState;
    /** The job that this visit started or published. */
    readonly started: { readonly jobId: string; readonly path: ImportChoicePath } | null;
    /** The version she left when she went back to the choice; another version shows. */
    readonly atChoice: VersionKey | null;
    /** She pressed "Share a public version". */
    readonly shared: boolean;
    /** She closed a notice's window. A notice that is gone says nothing of a Start that is still under way. */
    readonly noticeClosed: boolean;
    readonly outcome: Outcome | null;
    /** A discard she pressed that has no answer yet. */
    readonly discard: { readonly kind: 'pending'; readonly announce: DiscardAnnouncement } | null;
    /** The job of a Publish that got no answer, until a read shows it published. */
    readonly unansweredPublish: string | null;
    /** When the offer on the page was read, if the server has since called it changed without saying to what. */
    readonly offerStaleAt: number | null;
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
    standing: null,
    age: { kind: 'notAsked' },
    started: null,
    atChoice: null,
    shared: false,
    noticeClosed: false,
    outcome: null,
    discard: null,
    unansweredPublish: null,
    offerStaleAt: null,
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
          readonly steps?: NonNullable<VersionEdits['steps']>;
      }
    | { readonly type: 'noticed'; readonly notice: Notice | null }
    /** A Start got no answer: it may have replaced the job this visit followed. */
    | { readonly type: 'startLost' }
    | { readonly type: 'started'; readonly jobId: string; readonly path: ImportChoicePath }
    | { readonly type: 'published'; readonly recipeId: string; readonly replayed: boolean }
    | { readonly type: 'leftFor'; readonly recipeId: string }
    /** A Publish goes out: its job counts as this visit's, so a lost answer still ends on `done`. */
    | { readonly type: 'publishing'; readonly jobId: string; readonly path: ImportChoicePath }
    | { readonly type: 'discarding'; readonly announce: DiscardAnnouncement }
    | { readonly type: 'discarded' }
    /** A discard got no answer, or found the version published: nothing is announced. */
    | { readonly type: 'discardNotDone' }
    | { readonly type: 'publishUnanswered'; readonly jobId: string }
    | { readonly type: 'publishSettled' }
    | { readonly type: 'offerChanged'; readonly staleAt?: number }
    | { readonly type: 'wentToChoice'; readonly from: VersionKey | null }
    | { readonly type: 'shared' }
    | { readonly type: 'noticeClosed' }
    | { readonly type: 'ageNeeded'; readonly request: PublishPublicVersionRequest }
    | { readonly type: 'ageAnswered' }
    /** "Not now": nothing was confirmed, so the next Publish asks again. */
    | { readonly type: 'ageDismissed' }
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

const STANDING: readonly Notice['kind'][] = [
    'tooSimilar',
    'copyChanged',
    'unreadLines',
    'publicExists',
    'attemptsUsed',
];

function noticed(state: ImportChoiceLocal, notice: Notice | null): ImportChoiceLocal {
    if (notice === null || !STANDING.includes(notice.kind)) {
        return { ...state, notice };
    }

    const leaveOut =
        notice.kind === 'unreadLines'
            ? state.leaveOut.filter((place) => notice.lines.some((line) => line.place === place))
            : state.leaveOut;

    // A Start that finds every attempt used leaves the choice: the version she has is all there is.
    return {
        ...state,
        notice: null,
        standing: notice,
        atChoice: notice.kind === 'attemptsUsed' ? null : state.atChoice,
        leaveOut,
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
            return noticed(state, event.notice);
        case 'startLost':
            return { ...state, started: null };
        case 'started':
            return {
                ...state,
                started: { jobId: event.jobId, path: event.path },
                atChoice: null,
                notice: null,
                standing: null,
                age: { kind: 'notAsked' },
            };
        case 'publishing':
            return { ...state, started: { jobId: event.jobId, path: event.path }, notice: null };
        case 'published':
            return {
                ...state,
                outcome: { kind: 'published', recipeId: event.recipeId, replayed: event.replayed },
                edits: null,
            };
        case 'leftFor':
            return { ...state, outcome: { kind: 'leftFor', recipeId: event.recipeId }, edits: null };
        case 'discardNotDone':
            return { ...state, discard: null };
        case 'publishUnanswered':
            return { ...state, unansweredPublish: event.jobId };
        case 'publishSettled':
            return { ...state, unansweredPublish: null };
        case 'discarding':
            return { ...state, discard: { kind: 'pending', announce: event.announce } };
        case 'discarded':
            return {
                ...state,
                outcome: { kind: 'discarded', announce: state.discard?.announce ?? null },
                discard: null,
                edits: null,
            };
        case 'offerChanged':
            return {
                ...state,
                selected: null,
                notice: { kind: 'offerChanged' },
                offerStaleAt: event.staleAt ?? null,
            };
        case 'wentToChoice':
            return { ...state, atChoice: event.from, notice: null, standing: null };
        case 'noticeClosed':
            return { ...state, notice: null, noticeClosed: true };
        case 'shared':
            // A new visit of the flow: where the last one ended is forgotten.
            return { ...INITIAL_IMPORT_CHOICE, shared: true, leaveOut: state.leaveOut };
        case 'ageNeeded':
            return { ...state, age: { kind: 'asking', request: event.request }, notice: null };
        case 'ageAnswered':
            return { ...state, age: { kind: 'asked' } };
        case 'ageDismissed':
            return { ...state, age: { kind: 'notAsked' } };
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

/**
 * The state without a Start that was replaced: its job is `cancelled` and the item names another. Else `local` itself.
 * Pure.
 */
export function withoutLostStart(
    local: ImportChoiceLocal,
    item: ImportItemRead | undefined,
    startedJobState: PublicVersionJobResponse['state'] | undefined,
): ImportChoiceLocal {
    const latestJobId = item?.item.publicVersionJob?.jobId;
    const lost =
        local.started !== null &&
        startedJobState === 'cancelled' &&
        latestJobId !== undefined &&
        latestJobId !== local.started.jobId;

    return lost ? { ...local, started: null } : local;
}

/** The offer a Start or a Publish names, if this one takes a public version. Pure. */
export function shownOfferOf(offer: PublicVersionOffer | undefined): ShownPublicVersionOffer | undefined {
    return offer?.kind === 'choice' || offer?.kind === 'publicOnly'
        ? { kind: offer.kind, credit: offer.credit }
        : undefined;
}

/** `both` after a Both Start, `later` on a saved recipe, else "For everyone". Pure. */
export function pathOf(entry: ImportChoiceEntry, local: ImportChoiceLocal): ImportChoicePath {
    return entry.kind === 'recipe' ? 'later' : (local.started?.path ?? 'public');
}

type Offer<TKind extends PublicVersionOffer['kind']> = Extract<PublicVersionOffer, { kind: TKind }>;
export type ReadyJob = Extract<PublicVersionJobResponse, { state: 'ready' }>;

/** One page, with what it draws and nothing else. */
export type ImportChoiceScreen =
    | { readonly kind: 'loading' | 'notLoaded' | 'idle' }
    | { readonly kind: 'gone'; readonly announce: DiscardAnnouncement | null }
    | { readonly kind: 'saved'; readonly recipeId: string }
    | { readonly kind: 'choice'; readonly offer: Offer<'choice'> }
    | {
          readonly kind: 'oneWay';
          readonly offer: Offer<'privateOnly' | 'publicExists' | 'publicOnly'>;
          /** A job at rest, which "Done" ends. */
          readonly jobId: string | null;
      }
    | { readonly kind: 'deadEnd'; readonly offer: Offer<'deadEnd'> }
    | { readonly kind: 'noChoice' }
    | { readonly kind: 'unreadLines'; readonly lines: Refusal<'LINES_UNREAD'>['details']['lines'] }
    | { readonly kind: 'writing'; readonly version: VersionKey }
    | {
          readonly kind: 'review';
          readonly version: VersionKey;
          readonly job: ReadyJob;
          /** What the page shows, and what Publish sends; `undefined` until it is read. */
          readonly offer: PublicVersionOffer | undefined;
          readonly edits: VersionEdits | null;
          readonly canPublish: boolean;
      }
    | { readonly kind: 'blocked' | 'failed'; readonly version: VersionKey | null; readonly final: boolean }
    | { readonly kind: 'budget' | 'unknown'; readonly version: VersionKey }
    | { readonly kind: 'done'; readonly recipeId: string | null; readonly replayed: boolean };

/** The page for an offer. `null` jobId means no job is at rest. Pure. */
function offerScreen(offer: PublicVersionOffer | undefined, jobId: string | null): ImportChoiceScreen {
    switch (offer?.kind) {
        case undefined:
            return { kind: 'noChoice' };
        case 'choice':
            return { kind: 'choice', offer };
        case 'privateOnly':
        case 'publicExists':
        case 'publicOnly':
            return { kind: 'oneWay', offer, jobId };
        case 'deadEnd':
            return { kind: 'deadEnd', offer };
    }
}

/** What a read that has no data yet shows. Pure. */
function unread<TData>(read: Read<TData>, announce: DiscardAnnouncement | null = null): ImportChoiceScreen {
    if (read.gone) {
        return { kind: 'gone', announce };
    }

    return { kind: read.failed ? 'notLoaded' : 'loading' };
}

/** The job has no answer, or is deleted: then her recipe stands, if she has one. Pure. */
function noJob<TData>(job: Read<TData>, savedRecipeId: string | null): ImportChoiceScreen {
    return job.gone && savedRecipeId !== null ? { kind: 'saved', recipeId: savedRecipeId } : unread(job);
}

interface JobPage {
    readonly job: PublicVersionJobResponse;
    readonly jobId: string;
    readonly offer: PublicVersionOffer | undefined;
    readonly savedRecipeId: string | null;
}

/** Whether the standing refusal of this kind is about this version. Pure. */
const standsFor = ({ standing }: ImportChoiceLocal, kind: Notice['kind'], version: VersionKey): boolean =>
    standing?.kind === kind && standing.of !== undefined && sameVersion(standing.of, version);

/** The page of a job that is not `cancelled`. Pure. */
function jobScreen(page: JobPage, local: ImportChoiceLocal): ImportChoiceScreen {
    const { job, jobId, offer, savedRecipeId } = page;
    const version = { jobId, attempts: job.attempts };
    const final = job.attempts >= MAX_PUBLIC_ATTEMPTS;
    const similar = standsFor(local, 'tooSimilar', version);

    switch (job.state) {
        case 'pending':
        case 'writing':
            return { kind: 'writing', version };

        case 'ready': {
            const edits = local.edits !== null && sameVersion(local.edits.of, version) ? local.edits : null;

            const canPublish = shownOfferOf(offer) !== undefined && !standsFor(local, 'copyChanged', version);

            return similar
                ? { kind: 'blocked', version, final }
                : { kind: 'review', version, job, offer, edits, canPublish };
        }

        case 'checkRefused':
            return { kind: job.refusal === 'tooSimilar' ? 'blocked' : 'failed', version, final };
        case 'failed':
            return { kind: 'failed', version, final };
        case 'budgetSpent':
            return { kind: 'budget', version };
        case 'published':
            // After a Start for both, the item's recipe is her private copy, not the public one.
            return {
                kind: 'done',
                recipeId: local.started === null || local.started.path === 'public' ? savedRecipeId : null,
                replayed: false,
            };
        case 'cancelled':
        case 'unrecognised':
            return { kind: 'unknown', version };
    }
}

const isLive = (job: PublicVersionJobResponse): boolean =>
    PUBLIC_VERSION_LIVE_JOB_STATES.some((state) => state === job.state);

/** The page that says a public version exists, with the offer's own status when it states one. Pure. */
function existsScreen(
    recipeId: string | null,
    read: PublicVersionOffer | undefined,
    jobId: string | null,
): ImportChoiceScreen {
    const offer =
        read?.kind === 'publicExists' ? read : ({ kind: 'publicExists', status: 'published', recipeId } as const);

    return { kind: 'oneWay', offer, jobId };
}

/** The notices that stand as a page of their own. Pure. */
function noticeScreen(
    local: ImportChoiceLocal,
    offer: PublicVersionOffer | undefined,
    jobId: string | null,
    job: PublicVersionJobResponse | undefined,
): ImportChoiceScreen | null {
    const { standing } = local;

    switch (standing?.kind) {
        case 'publicExists':
            return existsScreen(standing.recipeId, offer, jobId);
        case 'unreadLines':
            return { kind: 'unreadLines', lines: standing.lines };
        // A refused Start leaves no version to show, unless one is ready.
        case 'attemptsUsed':
            return job?.state === 'ready' ? null : { kind: 'failed', version: null, final: true };
        default:
            return null;
    }
}

/** Back from a finished or refused version shows the choice again; a writing under way is left by leaving. Pure. */
const wentBack = ({ atChoice }: ImportChoiceLocal, jobId: string, job: PublicVersionJobResponse): boolean =>
    atChoice !== null &&
    sameVersion(atChoice, { jobId, attempts: job.attempts }) &&
    job.state !== 'pending' &&
    job.state !== 'writing' &&
    job.state !== 'published';

/** The item still names a job that is cancelled: it is older than the job, and never shows the choice. Pure. */
const behind = (item: Read<ImportItemRead>): ImportChoiceScreen => ({
    // While it is read again the cache still holds the last try's error.
    kind: item.lastFailed && !item.fetching ? 'notLoaded' : 'loading',
});

/** The job of this visit, which goes before everything else the item says while it is not `cancelled`. Pure. */
function startedScreen(
    facts: ImportChoiceFacts,
    local: ImportChoiceLocal,
    read: ImportItemRead,
): ImportChoiceScreen | null {
    if (local.started === null) {
        return null;
    }

    const { data } = facts.job;
    const { offer, recipeId: savedRecipeId } = read.item;

    if (data === undefined || facts.job.gone) {
        return noJob(facts.job, savedRecipeId);
    }

    const { jobId } = local.started;

    if (data.state === 'cancelled') {
        const latest = read.item.publicVersionJob;

        return latest?.jobId === jobId && latest.state !== 'cancelled' ? behind(facts.item) : null;
    }

    return wentBack(local, jobId, data) ? null : jobScreen({ job: data, jobId, offer, savedRecipeId }, local);
}

/** An item's latest job, unless it is at rest for good or she went back to the choice. Pure. */
function itemJobScreen(
    facts: ImportChoiceFacts,
    local: ImportChoiceLocal,
    read: ImportItemRead,
): ImportChoiceScreen | null {
    const latest = read.item.publicVersionJob;

    if (latest === null || latest === undefined || latest.state === 'cancelled') {
        return null;
    }

    const { data } = facts.job;

    if (data === undefined || facts.job.gone) {
        return noJob(facts.job, read.item.recipeId);
    }

    if (data.state === 'cancelled') {
        return behind(facts.item);
    }

    const page = { job: data, jobId: latest.jobId, offer: read.item.offer, savedRecipeId: read.item.recipeId };

    return wentBack(local, latest.jobId, data) ? null : jobScreen(page, local);
}

function itemScreen(facts: ImportChoiceFacts, local: ImportChoiceLocal): ImportChoiceScreen {
    const read = facts.item.data;

    if (facts.item.gone || read === undefined) {
        return unread(facts.item, local.discard?.announce);
    }

    const restingJob = read.item.publicVersionJob?.jobId ?? null;

    // The server says that a public version exists: that is the page, though this visit's job is still ready.
    if (local.standing?.kind === 'publicExists') {
        return existsScreen(local.standing.recipeId, read.item.offer, restingJob);
    }

    const started = startedScreen(facts, local, read);

    if (started !== null) {
        return started;
    }

    const { item } = read;

    if (item.stage === 'saved') {
        return item.recipeId === null ? { kind: 'gone', announce: null } : { kind: 'saved', recipeId: item.recipeId };
    }

    // Only a paste has these pages: a file import holds hundreds of items and its delete takes all of them.
    if (item.channel !== 'paste') {
        return { kind: 'noChoice' };
    }

    const notice = noticeScreen(local, item.offer, restingJob, facts.job.data);

    if (notice !== null) {
        return notice;
    }

    return itemJobScreen(facts, local, read) ?? offerScreen(item.offer, restingJob);
}

/** A saved recipe's job, with the offer its route answers. Pure. */
function recipeJobScreen(
    facts: ImportChoiceFacts,
    local: ImportChoiceLocal,
    job: PublicVersionJobResponse,
    jobId: string,
): ImportChoiceScreen {
    // Without its offer the page cannot say what Publish would send.
    if (job.state === 'ready' && facts.versionOffer.failed) {
        return { kind: 'notLoaded' };
    }

    return jobScreen({ job, jobId, offer: facts.versionOffer.data?.offer, savedRecipeId: null }, local);
}

/** After "Share a public version": only a live job goes before the offer's answer. Pure. */
function sharedScreen(facts: ImportChoiceFacts, local: ImportChoiceLocal, jobId: string): ImportChoiceScreen {
    const job = facts.job.gone ? undefined : facts.job.data;

    if (jobId !== '' && job === undefined && !facts.job.gone) {
        return unread(facts.job);
    }

    if (job !== undefined && isLive(job)) {
        return recipeJobScreen(facts, local, job, jobId);
    }

    const { data, failed } = facts.shareOffer;

    if (data === undefined) {
        return { kind: failed ? 'idle' : 'loading' };
    }

    // A `choice` answer sends Start; a refused Start leaves its notice, closed or not, and nothing under way.
    if (data.offer?.kind === 'choice') {
        return { kind: local.notice === null && !local.noticeClosed ? 'loading' : 'idle' };
    }

    const resting = job === undefined || job.state === 'cancelled' || job.state === 'published';

    return offerScreen(data.offer, resting ? null : jobId);
}

function recipeScreen(facts: ImportChoiceFacts, local: ImportChoiceLocal): ImportChoiceScreen {
    const jobId = jobIdOf(facts.entry, local, undefined);
    const offer = facts.shareOffer.data?.offer ?? facts.versionOffer.data?.offer;
    const notice = noticeScreen(local, offer, jobId ?? null, facts.job.data);

    if (notice !== null) {
        return notice;
    }

    if (local.shared && local.started === null) {
        return sharedScreen(facts, local, jobId ?? '');
    }

    if (jobId === undefined) {
        return { kind: 'idle' };
    }

    const { data } = facts.job;

    if (data === undefined || facts.job.gone) {
        return noJob(facts.job, facts.entry.kind === 'recipe' ? facts.entry.recipeId : null);
    }

    if (data.state === 'cancelled') {
        return { kind: 'idle' };
    }

    return recipeJobScreen(facts, local, data, jobId);
}

/** The page that stands for these facts and what the cook did. Pure. */
export function screenOf(facts: ImportChoiceFacts, local: ImportChoiceLocal): ImportChoiceScreen {
    const { outcome } = local;

    switch (outcome?.kind) {
        case 'discarded':
            return { kind: 'gone', announce: outcome.announce };
        case 'leftFor':
            return { kind: 'saved', recipeId: outcome.recipeId };
        case 'published':
            return { kind: 'done', recipeId: outcome.recipeId, replayed: outcome.replayed };
        case undefined:
            return facts.entry.kind === 'item' ? itemScreen(facts, local) : recipeScreen(facts, local);
    }
}

/** The version a page stands on, if it stands on one. Pure. */
export function versionOf(screen: ImportChoiceScreen): VersionKey | null {
    return 'version' in screen ? screen.version : null;
}

/** The notice to show on a page: one about another version or page is dropped. Pure. */
export function noticeFor(screen: ImportChoiceScreen, notice: Notice | null): Notice | null {
    if (notice?.on !== undefined && notice.on !== screen.kind) {
        return null;
    }

    if (notice?.of === undefined) {
        return notice;
    }

    const version = versionOf(screen);

    return version !== null && sameVersion(notice.of, version) ? notice : null;
}
