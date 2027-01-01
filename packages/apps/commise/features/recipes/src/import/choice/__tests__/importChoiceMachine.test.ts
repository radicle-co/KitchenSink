/**
 * Which page stands there, written from FR-044a and section 6 of `docs/design/publicVersion/spec.md`, and what each of
 * the cook's events keeps. Every expected page is a literal.
 */
import { describe, expect, it } from 'vitest';

import type { PublicVersionOffer } from '@kitchensink/schema-recipe';

import {
    JOB_ID,
    makeItemFacts,
    makeItemRead,
    makeJob,
    makeLocal,
    makeRead,
    makeUnread,
    makeRecipeFacts,
    OFFERS,
    RECIPE_ID,
} from '../__fixtures__/choiceFacts.js';
import {
    importChoiceReducer,
    INITIAL_IMPORT_CHOICE,
    noticeFor,
    screenOf,
    withoutLostStart,
} from '../importChoiceMachine.js';
import type { ImportChoiceEvent, Notice } from '../importChoiceMachine.js';

const kind = (screen: ReturnType<typeof screenOf>) => screen.kind;

describe('screenOf — an item with no job', () => {
    it.each([
        ['choice', OFFERS.choice, 'choice'],
        ['privateOnly', OFFERS.privateOnly, 'oneWay'],
        ['publicExists', OFFERS.publicExists, 'oneWay'],
        ['publicOnly', OFFERS.publicOnly, 'oneWay'],
        ['deadEnd', OFFERS.deadEnd, 'deadEnd'],
        ['none this app knows', undefined, 'noChoice'],
    ])('offer %s shows %s', (_name, offer, page) => {
        expect(kind(screenOf(makeItemFacts(makeItemRead({ offer })), makeLocal()))).toBe(page);
    });

    it.each([
        ['a file item', 'bulk' as const],
        ['an item with no channel', undefined],
    ])('%s has no pages, whatever it offers', (_name, channel) => {
        const item = makeItemRead({ channel, offer: OFFERS.deadEnd, expectedTotal: 200 });

        expect(kind(screenOf(makeItemFacts(item), makeLocal()))).toBe('noChoice');
    });

    it('opens the recipe of a saved item, and is gone when she deleted that recipe', () => {
        const saved = makeItemRead({ stage: 'saved', recipeId: RECIPE_ID, jobState: 'ready' });

        expect(screenOf(makeItemFacts(saved), makeLocal())).toEqual({ kind: 'saved', recipeId: RECIPE_ID });
        expect(kind(screenOf(makeItemFacts(makeItemRead({ stage: 'saved' })), makeLocal()))).toBe('gone');
    });
});

const JOB_PAGES = [
    ['pending', undefined, 'writing'],
    ['writing', undefined, 'writing'],
    ['ready', undefined, 'review'],
    ['checkRefused', 'tooSimilar', 'blocked'],
    ['checkRefused', 'factMissing', 'failed'],
    ['checkRefused', 'factAdded', 'failed'],
    ['checkRefused', 'unreadable', 'failed'],
    ['checkRefused', undefined, 'failed'],
    ['failed', undefined, 'failed'],
    ['budgetSpent', undefined, 'budget'],
    ['published', undefined, 'done'],
    ['unrecognised', undefined, 'unknown'],
] as const;

describe('screenOf — a job', () => {
    it.each(JOB_PAGES)('%s (%s) shows %s on an item and on a recipe', (state, refusal, page) => {
        const job = makeRead(makeJob(state, 1, refusal));

        expect(kind(screenOf(makeItemFacts(makeItemRead({ jobState: state }), { job }), makeLocal()))).toBe(page);
        expect(kind(screenOf(makeRecipeFacts(JOB_ID, { job }), makeLocal()))).toBe(page);
    });

    it.each([
        [0, false],
        [2, false],
        [3, true],
    ])('after %i attempts a failed page is final: %s', (attempts, final) => {
        const job = makeRead(makeJob('failed', attempts));

        expect(screenOf(makeRecipeFacts(JOB_ID, { job }), makeLocal())).toMatchObject({ kind: 'failed', final });
    });

    it.each([
        ['choice', OFFERS.choice, 'choice'],
        ['deadEnd', OFFERS.deadEnd, 'deadEnd'],
    ])('a cancelled job on an item falls to the offer %s', (_name, offer, page) => {
        const item = makeItemRead({ jobState: 'cancelled', offer });

        expect(kind(screenOf(makeItemFacts(item, { job: makeRead(makeJob('cancelled')) }), makeLocal()))).toBe(page);
    });

    it('never shows the choice while an item is read again after its job was cancelled', () => {
        const facts = makeItemFacts(makeItemRead({ jobState: 'ready' }), { job: makeRead(makeJob('cancelled')) });
        const reading = { ...facts, item: { ...facts.item, fetching: true } };

        expect(kind(screenOf(reading, makeLocal()))).toBe('loading');
    });

    it.each([
        ['cancelled', makeRead(makeJob('cancelled'))],
        ['none', makeUnread()],
    ])('a recipe with a %s job has nothing to show', (name, job) => {
        const jobId = name === 'none' ? undefined : JOB_ID;

        expect(kind(screenOf(makeRecipeFacts(jobId, { job }), makeLocal()))).toBe('idle');
    });

    it.each([
        ['ready', 'choice'],
        ['checkRefused', 'choice'],
        ['failed', 'choice'],
        ['budgetSpent', 'choice'],
        ['writing', 'writing'],
        ['published', 'done'],
    ] as const)('after Back, a %s job shows %s, whether or not this visit started it', (state, page) => {
        const facts = makeItemFacts(makeItemRead({ jobState: state }), { job: makeRead(makeJob(state)) });
        const started = { jobId: JOB_ID, path: 'public' } as const;

        expect(kind(screenOf(facts, makeLocal({ atChoice: { jobId: JOB_ID, attempts: 1 } })))).toBe(page);
        expect(kind(screenOf(facts, makeLocal({ atChoice: { jobId: JOB_ID, attempts: 1 }, started })))).toBe(page);
    });
});

describe('screenOf — this visit’s job', () => {
    const started = { jobId: JOB_ID, path: 'both' } as const;
    const savedItem = makeItemRead({ stage: 'saved', recipeId: RECIPE_ID });

    it('goes before a saved item while it is not cancelled', () => {
        const facts = makeItemFacts(savedItem, { job: makeRead(makeJob('writing')) });

        expect(kind(screenOf(facts, makeLocal({ started })))).toBe('writing');
    });

    it('yields to the saved item once cancelled, so keeping never ends on the choice', () => {
        const facts = makeItemFacts(savedItem, { job: makeRead(makeJob('cancelled')) });

        expect(screenOf(facts, makeLocal({ started }))).toEqual({ kind: 'saved', recipeId: RECIPE_ID });
    });

    it.each([
        ['public', RECIPE_ID],
        ['both', null],
    ] as const)('shows done after a lost publish on %s with the recipe %s', (path, recipeId) => {
        const facts = makeItemFacts(savedItem, { job: makeRead(makeJob('published')) });

        expect(screenOf(facts, makeLocal({ started: { ...started, path } }))).toEqual({
            kind: 'done',
            recipeId,
            replayed: false,
        });
    });
});

describe('screenOf — reads that have no answer', () => {
    it.each([
        ['on its way', {}, 'loading'],
        ['failed', { failed: true }, 'notLoaded'],
        ['not found', { gone: true }, 'gone'],
    ])('the item read that is %s shows %s', (_name, extra, page) => {
        expect(kind(screenOf(makeItemFacts(undefined, { item: makeUnread(extra) }), makeLocal()))).toBe(page);
    });

    it.each([
        ['on its way', {}, 'loading'],
        ['failed', { failed: true }, 'notLoaded'],
        ['not found', { gone: true }, 'saved'],
    ])('the job read that is %s shows %s', (_name, extra, page) => {
        expect(kind(screenOf(makeRecipeFacts(JOB_ID, { job: makeUnread(extra) }), makeLocal()))).toBe(page);
    });

    const deleted = makeRead(makeJob('writing'), { gone: true });

    it('opens her recipe when the job is no longer found, though an answer was held', () => {
        const saved = { kind: 'saved', recipeId: RECIPE_ID };
        const item = makeItemRead({ stage: 'saved', recipeId: RECIPE_ID, jobState: 'writing' });

        expect(screenOf(makeRecipeFacts(JOB_ID, { job: deleted }), makeLocal())).toEqual(saved);
        expect(screenOf(makeItemFacts(item, { job: deleted }), makeLocal())).toEqual(saved);
    });

    it('is gone when the job is no longer found and there is no recipe', () => {
        const item = makeItemRead({ jobState: 'writing' });

        expect(kind(screenOf(makeItemFacts(item, { job: deleted }), makeLocal()))).toBe('gone');
    });

    it('keeps the page when a later read fails', () => {
        const job = makeRead(makeJob('writing'), { failed: true });

        expect(kind(screenOf(makeRecipeFacts(JOB_ID, { job }), makeLocal()))).toBe('writing');
    });
});

describe('screenOf — after "Share a public version"', () => {
    const local = makeLocal({ shared: true });

    it.each([
        ['published', makeJob('published')],
        ['failed', makeJob('failed')],
        ['final', makeJob('failed', 3)],
    ])('an old %s job does not go before the offer', (_name, job) => {
        const facts = makeRecipeFacts(JOB_ID, {
            job: makeRead(job),
            shareOffer: makeRead({ offer: OFFERS.privateOnly }),
        });

        expect(screenOf(facts, local)).toMatchObject({ kind: 'oneWay', offer: OFFERS.privateOnly });
    });

    it('a live job goes before the offer', () => {
        const facts = makeRecipeFacts(JOB_ID, {
            job: makeRead(makeJob('ready')),
            shareOffer: makeRead({ offer: OFFERS.publicExists }),
        });

        expect(kind(screenOf(facts, local))).toBe('review');
    });

    it.each([
        ['not yet read', makeUnread(), 'loading'],
        ['failed', makeUnread({ failed: true }), 'idle'],
        ['a choice', makeRead({ offer: OFFERS.choice }), 'loading'],
        ['a word this app does not know', makeRead({}), 'noChoice'],
    ])('an offer that is %s shows %s', (_name, shareOffer, page) => {
        expect(kind(screenOf(makeRecipeFacts(undefined, { shareOffer }), local))).toBe(page);
    });
});

describe('screenOf — refusals that are pages', () => {
    const version = { jobId: JOB_ID, attempts: 1 };
    const ready = makeItemFacts(makeItemRead({ jobState: 'ready' }), { job: makeRead(makeJob('ready')) });

    it('shows too close as the blocked page, for that version only', () => {
        const notice = { kind: 'tooSimilar', of: version } as const;

        const local = makeLocal({ standing: notice });

        expect(kind(screenOf(ready, local))).toBe('blocked');
        expect(kind(screenOf({ ...ready, job: makeRead(makeJob('ready', 2)) }, local))).toBe('review');
    });

    it('shows the public version that exists, and the unread lines', () => {
        const exists = { kind: 'publicExists', recipeId: null } as const;
        const unread = { kind: 'unreadLines' as const, lines: [{ place: 1, text: 'a pinch' }] };

        expect(screenOf(ready, makeLocal({ standing: exists }))).toMatchObject({
            kind: 'oneWay',
            offer: { kind: 'publicExists', recipeId: null },
        });
        expect(screenOf(ready, makeLocal({ standing: unread }))).toEqual({ kind: 'unreadLines', lines: unread.lines });
    });

    it('shows failed for good when a start finds no attempts left and no finished version', () => {
        const local = makeLocal({ standing: { kind: 'attemptsUsed' } });

        expect(screenOf(makeItemFacts(), local)).toEqual({ kind: 'failed', version: null, final: true });
        expect(kind(screenOf(ready, local))).toBe('review');
    });
});

describe('importChoiceReducer — her edits', () => {
    const of = { jobId: JOB_ID, attempts: 1 };
    const edited = importChoiceReducer(INITIAL_IMPORT_CHOICE, { type: 'edited', of, title: 'Mine' });

    it('keeps title and steps of one version together', () => {
        const both = importChoiceReducer(edited, { type: 'edited', of, steps: [{ text: 'Stir.' }] });

        expect(both.edits).toEqual({ of, title: 'Mine', steps: [{ text: 'Stir.' }] });
    });

    it('starts over for another version', () => {
        const next = { jobId: JOB_ID, attempts: 2 };

        expect(importChoiceReducer(edited, { type: 'edited', of: next, steps: [] }).edits).toEqual({
            of: next,
            steps: [],
        });
    });

    it.each<ImportChoiceEvent>([
        { type: 'noticed', notice: { kind: 'linesChanged' } },
        { type: 'noticed', notice: { kind: 'offline' } },
        { type: 'noticed', notice: { kind: 'checkUnavailable' } },
        { type: 'ageNeeded', request: { title: 'T', steps: [], shownOffer: OFFERS.choice, shownVersion: 'v1' } },
        { type: 'ageAnswered' },
        { type: 'wentToChoice', from: null },
        { type: 'slotsFull', at: 1 },
        { type: 'asked', button: 'back' },
    ])('keeps them through $type', (event) => {
        expect(importChoiceReducer(edited, event).edits).toEqual(edited.edits);
    });

    it.each<ImportChoiceEvent>([
        { type: 'editsDropped' },
        { type: 'published', recipeId: RECIPE_ID, replayed: false },
        { type: 'leftFor', recipeId: RECIPE_ID },
        { type: 'discarded' },
    ])('drops them at $type', (event) => {
        expect(importChoiceReducer(edited, event).edits).toBeNull();
    });

    it('asks the age once for each version she starts', () => {
        const request = { title: 'T', steps: [], shownOffer: OFFERS.choice, shownVersion: 'v1' };
        const asked = importChoiceReducer(INITIAL_IMPORT_CHOICE, { type: 'ageNeeded', request });

        expect(importChoiceReducer(asked, { type: 'ageAnswered' }).age).toEqual({ kind: 'asked' });
        expect(importChoiceReducer(asked, { type: 'started', jobId: JOB_ID, path: 'public' }).age).toEqual({
            kind: 'notAsked',
        });
    });

    it('toggles a line left out', () => {
        const once = importChoiceReducer(INITIAL_IMPORT_CHOICE, { type: 'leaveOutToggled', place: 2 });

        expect(once.leaveOut).toEqual([2]);
        expect(importChoiceReducer(once, { type: 'leaveOutToggled', place: 2 }).leaveOut).toEqual([]);
    });
});

describe('a discard and the notices of a version', () => {
    it('announces it only once the import is gone', () => {
        const local = makeLocal({ discard: { kind: 'pending', announce: 'discardDone' } });
        const announced = { kind: 'gone', announce: 'discardDone' };

        expect(kind(screenOf(makeItemFacts(), local))).toBe('choice');
        expect(screenOf(makeItemFacts(undefined, { item: makeUnread({ gone: true }) }), local)).toEqual(announced);
        expect(screenOf(makeItemFacts(), importChoiceReducer(local, { type: 'discarded' }))).toEqual(announced);
    });

    it('drops a notice about another version', () => {
        const notice = { kind: 'linesChanged', of: { jobId: JOB_ID, attempts: 1 } } as const;
        const page = screenOf(makeRecipeFacts(JOB_ID, { job: makeRead(makeJob('ready')) }), makeLocal());
        const rewritten = screenOf(makeRecipeFacts(JOB_ID, { job: makeRead(makeJob('ready', 2)) }), makeLocal());

        expect(noticeFor(page, notice)).toBe(notice);
        expect(noticeFor(rewritten, notice)).toBeNull();
        expect(noticeFor(page, { kind: 'offline' })).toEqual({ kind: 'offline' });
    });
});

describe('a Start that finds the attempts used', () => {
    it('shows the ready version again, though she had gone back to the choice', () => {
        const local = importChoiceReducer(makeLocal({ atChoice: { jobId: JOB_ID, attempts: 1 } }), {
            type: 'noticed',
            notice: { kind: 'attemptsUsed' },
        });
        const facts = makeItemFacts(makeItemRead({ jobState: 'ready' }), { job: makeRead(makeJob('ready', 3)) });

        expect(kind(screenOf(facts, local))).toBe('review');
    });
});

const TOO_SIMILAR: Notice = { kind: 'tooSimilar', of: { jobId: JOB_ID, attempts: 1 } };
const COPY_CHANGED: Notice = { kind: 'copyChanged', of: { jobId: JOB_ID, attempts: 1 } };
const UNREAD: Notice = { kind: 'unreadLines', lines: [{ place: 2, text: 'a pinch' }] };
const EXISTS: Notice = { kind: 'publicExists', recipeId: null };
const standing: readonly Notice[] = [TOO_SIMILAR, COPY_CHANGED, UNREAD, EXISTS, { kind: 'attemptsUsed' }];

const apply = (events: readonly ImportChoiceEvent[], local = makeLocal()) => events.reduce(importChoiceReducer, local);

describe('a refusal that stands', () => {
    const job = (state: 'ready' | 'failed') => ({ job: makeRead(makeJob(state)) });

    it.each(standing)('$kind keeps its page through a passing message', (notice) => {
        const facts = makeItemFacts(makeItemRead({ jobState: 'ready' }), job('ready'));
        const local = apply([{ type: 'noticed', notice }]);
        const later = apply(
            [
                { type: 'noticed', notice: { kind: 'offline' } },
                { type: 'slotsFull', at: 1 },
            ],
            local,
        );

        expect(screenOf(facts, later)).toEqual(screenOf(facts, local));
    });

    it.each<ImportChoiceEvent>([
        { type: 'wentToChoice', from: null },
        { type: 'shared' },
        { type: 'started', jobId: 'next', path: 'public' },
    ])('is cleared by $type', (event) => {
        const local = apply([{ type: 'noticed', notice: TOO_SIMILAR }, event]);

        expect(local.standing).toBeNull();
    });

    it('shows the public version with the status the offer read again states', () => {
        const offer = { kind: 'publicExists', status: 'inReview', recipeId: RECIPE_ID } as const;
        const local = apply([{ type: 'noticed', notice: EXISTS }]);

        expect(screenOf(makeItemFacts(makeItemRead({ offer })), local)).toMatchObject({ offer });
    });

    it('keeps only the lines left out that are still unread', () => {
        const local = apply([{ type: 'noticed', notice: UNREAD }], makeLocal({ leaveOut: [0, 2] }));

        expect(local.leaveOut).toEqual([2]);
    });
});

describe('screenOf — whether she can publish', () => {
    const ready = (offer: PublicVersionOffer) =>
        makeItemFacts(makeItemRead({ jobState: 'ready', offer }), { job: makeRead(makeJob('ready')) });

    it.each([
        ['choice', OFFERS.choice, true],
        ['publicOnly', OFFERS.publicOnly, true],
        ['deadEnd', OFFERS.deadEnd, false],
        ['privateOnly', OFFERS.privateOnly, false],
    ])('a %s offer answers %s', (_name, offer, canPublish) => {
        expect(screenOf(ready(offer), makeLocal())).toMatchObject({ kind: 'review', canPublish });
    });

    it('says no once the private copy has changed', () => {
        const local = apply([{ type: 'noticed', notice: COPY_CHANGED }]);

        expect(screenOf(ready(OFFERS.choice), local)).toMatchObject({ canPublish: false });
    });
});

describe('screenOf — a job another device cancelled', () => {
    const item = makeItemRead({ jobState: 'writing' });
    const job = makeRead(makeJob('cancelled'));

    it.each([
        ['is read again', {}, 'loading'],
        ['failed to be read again', { lastFailed: true }, 'notLoaded'],
        ['failed and is being read again', { lastFailed: true, fetching: true }, 'loading'],
    ])('never offers the choice while an item that names it %s', (_name, extra, page) => {
        const facts = makeItemFacts(item, { job, item: makeRead(item, extra) });

        expect(kind(screenOf(facts, makeLocal()))).toBe(page);
    });
});

describe('a Start that got no answer', () => {
    it('lets go of the job it may have replaced', () => {
        const local = apply([{ type: 'startLost' }], makeLocal({ started: { jobId: JOB_ID, path: 'public' } }));

        expect(local.started).toBeNull();
    });
});

describe('share again', () => {
    it('forgets where the visit ended', () => {
        const local = apply([{ type: 'shared' }], makeLocal({ outcome: { kind: 'leftFor', recipeId: RECIPE_ID } }));

        expect(local).toEqual({ ...makeLocal(), shared: true });
    });
});

describe('how a visit ends', () => {
    const leftFor = { type: 'leftFor', recipeId: RECIPE_ID } as const;
    const published = { type: 'published', recipeId: RECIPE_ID, replayed: false } as const;

    it.each<[string, readonly ImportChoiceEvent[], string]>([
        ['published after leaving for her recipe', [leftFor, published], 'done'],
        ['left for her recipe after publishing', [published, leftFor], 'saved'],
        ['discarded after publishing', [published, { type: 'discarded' }], 'gone'],
    ])('is the later one: %s', (_name, events, page) => {
        expect(kind(screenOf(makeItemFacts(), apply(events)))).toBe(page);
    });
});

describe('withoutLostStart — a Start this visit follows that another job replaced', () => {
    const OLD = makeLocal({ started: { jobId: 'job-replaced', path: 'public' } });
    const named = makeItemRead({ jobState: 'writing' });

    it('drops the start when its job is cancelled and the item names another', () => {
        expect(withoutLostStart(OLD, named, 'cancelled')).toEqual({ ...OLD, started: null });
    });

    it.each([
        ['the item names the same job', makeLocal({ started: { jobId: JOB_ID, path: 'public' } }), named, 'cancelled'],
        ['the job is not cancelled', OLD, named, 'writing'],
        ['the job is not read yet', OLD, named, undefined],
        ['the item names no job', OLD, makeItemRead(), 'cancelled'],
        ['there is no item', OLD, undefined, 'cancelled'],
        ['nothing was started', makeLocal(), named, 'cancelled'],
    ] as const)('keeps the state when %s', (_name, local, item, state) => {
        expect(withoutLostStart(local, item, state)).toBe(local);
    });
});
