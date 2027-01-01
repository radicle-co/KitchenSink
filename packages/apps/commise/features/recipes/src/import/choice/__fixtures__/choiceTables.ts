/**
 * The exits of every page, written from FR-044 and section 5 of `docs/design/publicVersion/spec.md`: for each button the
 * ONE command that goes out, where she lands and what is announced. The page tests of both platforms read the same rows.
 *
 * An entry is `command>landing`, with `!announcement` when one is made.
 */
export interface ExitRow {
    readonly page:
        | 'writing'
        | 'review'
        | 'blocked'
        | 'failed'
        | 'budget'
        | 'choice'
        | 'privateOnly'
        | 'publicExists'
        | 'publicOnly'
        | 'deadEnd'
        | 'noChoice'
        | 'unreadLines'
        | 'unknown'
        | 'loading'
        | 'notLoaded'
        | 'done'
        | 'idle';
    readonly path: 'public' | 'both' | 'later';
    readonly freeSlot: boolean;
    /** A job that is not cancelled stands behind the page. */
    readonly job: boolean;
    /** Back from a finished or refused page returns to a choice. */
    readonly hasChoice?: boolean;
    readonly final?: boolean;
    readonly exits: Readonly<Record<string, string>>;
}

const SAVED_BACK = 'none>recipe';
const STOP = 'cancel>recipe';
const BACK_PREVIOUS = 'none>previous';
const BACK_CHOICE = 'none>choice';
const KEEP = 'keepPrivate>recipe';
const DISCARD = 'cancel>myRecipes!discardDone';
const DELETE = 'deleteImport>myRecipes!discardDone';
const RETRY = 'retry>stay';
const SAVE = 'save>stay';

export const EXIT_ROWS: readonly ExitRow[] = [
    // "For everyone"
    {
        page: 'writing',
        path: 'public',
        freeSlot: true,
        job: true,
        exits: { discard: DISCARD, back: 'none>previous!leaveSaved' },
    },
    {
        page: 'review',
        path: 'public',
        freeSlot: true,
        job: true,
        hasChoice: true,
        exits: { keepPrivate: KEEP, retry: RETRY, back: BACK_CHOICE },
    },
    {
        page: 'review',
        path: 'public',
        freeSlot: false,
        job: true,
        exits: { discard: DISCARD, retry: RETRY, back: BACK_PREVIOUS },
    },
    {
        page: 'blocked',
        path: 'public',
        freeSlot: true,
        job: true,
        hasChoice: true,
        exits: { keepPrivate: KEEP, retry: RETRY, back: BACK_CHOICE },
    },
    {
        page: 'failed',
        path: 'public',
        freeSlot: false,
        job: true,
        exits: { discard: DISCARD, retry: RETRY, back: BACK_PREVIOUS },
    },
    {
        page: 'failed',
        path: 'public',
        freeSlot: true,
        job: true,
        final: true,
        hasChoice: true,
        exits: { keepPrivate: KEEP, back: BACK_CHOICE },
    },
    {
        page: 'failed',
        path: 'public',
        freeSlot: true,
        job: false,
        final: true,
        exits: { keepPrivate: 'save>stay', back: BACK_PREVIOUS },
    },
    {
        page: 'failed',
        path: 'public',
        freeSlot: false,
        job: false,
        final: true,
        exits: { discard: DELETE, back: BACK_PREVIOUS },
    },
    {
        page: 'budget',
        path: 'public',
        freeSlot: false,
        job: true,
        exits: { discard: DISCARD, back: BACK_PREVIOUS },
    },
    { page: 'choice', path: 'public', freeSlot: true, job: false, exits: { saveCopy: SAVE, back: BACK_PREVIOUS } },
    { page: 'choice', path: 'public', freeSlot: false, job: false, exits: { back: BACK_PREVIOUS } },
    { page: 'privateOnly', path: 'public', freeSlot: true, job: false, exits: { saveCopy: SAVE, back: BACK_PREVIOUS } },
    {
        page: 'publicExists',
        path: 'public',
        freeSlot: false,
        job: false,
        exits: { discard: DELETE, back: BACK_PREVIOUS },
    },
    {
        page: 'publicExists',
        path: 'public',
        freeSlot: true,
        job: false,
        exits: { saveCopy: SAVE, back: BACK_PREVIOUS },
    },
    {
        page: 'publicExists',
        path: 'public',
        freeSlot: false,
        job: true,
        exits: { discard: DISCARD, back: BACK_PREVIOUS },
    },
    { page: 'publicOnly', path: 'public', freeSlot: false, job: false, exits: { back: BACK_PREVIOUS } },
    {
        page: 'deadEnd',
        path: 'public',
        freeSlot: false,
        job: false,
        exits: { close: 'deleteImport>myRecipes!deadEndClosed', back: BACK_PREVIOUS },
    },
    { page: 'noChoice', path: 'public', freeSlot: false, job: false, exits: { back: BACK_PREVIOUS } },
    { page: 'unreadLines', path: 'public', freeSlot: true, job: false, hasChoice: true, exits: { back: BACK_CHOICE } },
    { page: 'unknown', path: 'public', freeSlot: true, job: true, exits: { back: BACK_PREVIOUS } },
    { page: 'loading', path: 'public', freeSlot: true, job: false, exits: { back: BACK_PREVIOUS } },
    { page: 'notLoaded', path: 'public', freeSlot: true, job: false, exits: { back: BACK_PREVIOUS } },
    { page: 'done', path: 'public', freeSlot: true, job: true, exits: {} },
    // A saved copy: Back keeps the job, and only Stop, "Don’t publish" and "Done" cancel it.
    { page: 'writing', path: 'both', freeSlot: true, job: true, exits: { stop: STOP, back: SAVED_BACK } },
    { page: 'review', path: 'both', freeSlot: true, job: true, exits: { stop: STOP, retry: RETRY, back: SAVED_BACK } },
    {
        page: 'review',
        path: 'later',
        freeSlot: false,
        job: true,
        exits: { stop: STOP, retry: RETRY, back: SAVED_BACK },
    },
    {
        page: 'blocked',
        path: 'later',
        freeSlot: true,
        job: true,
        exits: { stop: STOP, retry: RETRY, back: SAVED_BACK },
    },
    { page: 'failed', path: 'both', freeSlot: true, job: true, final: true, exits: { stop: STOP, back: SAVED_BACK } },
    {
        page: 'failed',
        path: 'later',
        freeSlot: true,
        job: false,
        final: true,
        exits: { stop: 'none>recipe', back: SAVED_BACK },
    },
    { page: 'budget', path: 'later', freeSlot: true, job: true, exits: { stop: STOP, back: SAVED_BACK } },
    { page: 'privateOnly', path: 'later', freeSlot: true, job: true, exits: { done: STOP, back: SAVED_BACK } },
    {
        page: 'publicExists',
        path: 'later',
        freeSlot: false,
        job: false,
        exits: { done: 'none>recipe', back: SAVED_BACK },
    },
    { page: 'noChoice', path: 'later', freeSlot: true, job: false, exits: { back: SAVED_BACK } },
    { page: 'unreadLines', path: 'later', freeSlot: true, job: false, exits: { back: SAVED_BACK } },
    { page: 'unknown', path: 'both', freeSlot: true, job: true, exits: { back: SAVED_BACK } },
    { page: 'idle', path: 'later', freeSlot: true, job: false, exits: {} },
];
