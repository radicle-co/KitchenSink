/**
 * The device session's end, for both apps (ADR-0057, ADR-0054, owner D7/D18): what the device kept for one cook — their
 * editor drafts, their outbox journal, each with its quarantine, and the tab's cook marks — removed through each store's
 * ONE writer, and removed whenever the signed-in cook changes, not only on our own sign-out path.
 *
 * Written from three review findings (code-reviewer High 2 and Medium 6, staff-code-quality major): the clear ran only on
 * our sign-out command, so a sign-out in another tab, a Clerk expiry or revocation, or the UserButton left everything in
 * this tab; it called `removeItem` beside the outbox's write queue, so a queued change wrote the journal back; and each
 * app carried its own copy of it, which had drifted.
 */
import {
    appendIntent,
    createMemoryOutboxStore,
    createWebStorageStore,
    loadOutbox,
    outboxMutatorFor,
    quarantineKeyFor,
    storeKeyFor,
    type OutboxStore,
} from '@kitchensink/sync';
import { render } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, describe, expect, it } from 'vitest';

import { makeRecipeFormValues } from '../../__fixtures__/index.js';
import { recentSearchesKeyFor, type RecentSearchStore } from '../../discovery/recentSearches.js';
import { cookMarksKey } from '../../detail/cookMarks.js';
import { draftQuarantineKeyFor, draftStoreFor, draftStoreKeyFor, toDraftValues } from '../../editor/draftStore.js';
import { endDeviceSession, useDeviceSessionScope } from '../deviceSession.js';
import { makeKeptStub } from '../kept/__fixtures__/keptStoreStub.js';

/** The recent-search store the apps bind beside the device store (localStorage on web, AsyncStorage on mobile). */
function makeRecentStore(): RecentSearchStore & { readonly data: Map<string, string> } {
    const data = new Map<string, string>();

    return {
        data,
        getItem: async (key) => data.get(key) ?? null,
        setItem: async (key, value) => {
            data.set(key, value);
        },
        removeItem: async (key) => {
            data.delete(key);
        },
    };
}

/** Seed everything the device keeps for a cook: a draft, a queued write, both quarantines, and a cook mark. */
async function seedCook(store: OutboxStore, subject: string, recents?: RecentSearchStore): Promise<void> {
    await recents?.setItem(recentSearchesKeyFor(subject), JSON.stringify(['soup']));
    await draftStoreFor(store, subject).save({
        recipeRef: 'local:recipe:a',
        baseVersion: null,
        values: toDraftValues(makeRecipeFormValues()),
        pendingRebinds: [],
        savedAt: '2026-10-09T12:00:00.000Z',
    });
    await outboxMutatorFor(store, subject).mutate((log) =>
        appendIntent(log, {
            entity: 'recipe',
            intentKind: 'create',
            localId: 'local:recipe:a',
            dependsOn: [],
            payload: {},
        }),
    );
    await store.setItem(draftQuarantineKeyFor(subject), JSON.stringify(['bad draft']));
    await store.setItem(quarantineKeyFor(subject), JSON.stringify(['bad outbox']));
    window.sessionStorage.setItem(cookMarksKey(subject, 'rec_1'), '{}');
}

/** Whether anything the device kept for `subject` is still there. */
async function keptFor(store: OutboxStore, subject: string): Promise<readonly string[]> {
    const keys = [
        draftStoreKeyFor(subject),
        draftQuarantineKeyFor(subject),
        storeKeyFor(subject),
        quarantineKeyFor(subject),
    ];
    const present = await Promise.all(keys.map(async (key) => ((await store.getItem(key)) === null ? [] : [key])));

    return present.flat();
}

/** Let the stores' serial queues run. */
async function flush(): Promise<void> {
    for (let turn = 0; turn < 5; turn += 1) {
        await new Promise((resolve) => setTimeout(resolve, 0));
    }
}

afterEach(() => {
    window.sessionStorage.clear();
});

describe('endDeviceSession', () => {
    it('⛔ removes one cook`s drafts, outbox and both quarantines, and leaves another cook`s', async () => {
        const store = createMemoryOutboxStore();
        const recents = makeRecentStore();
        await seedCook(store, 'user_a', recents);
        await seedCook(store, 'user_b', recents);

        await endDeviceSession(store, 'user_a', recents, makeKeptStub());

        expect(await keptFor(store, 'user_a')).toEqual([]);
        expect(await keptFor(store, 'user_b')).toHaveLength(4);
    });

    /** Owner ruling 2026-10-17 (`ownerDecisions.md`): recent searches end with the cook's session, and only theirs. */
    it('⛔ removes the cook`s recent searches and leaves another cook`s', async () => {
        const store = createMemoryOutboxStore();
        const recents = makeRecentStore();
        await seedCook(store, 'user_a', recents);
        await seedCook(store, 'user_b', recents);

        await endDeviceSession(store, 'user_a', recents, makeKeptStub());

        expect([...recents.data.keys()]).toEqual([recentSearchesKeyFor('user_b')]);
    });

    it('a failing recent-search removal does not stop the drafts and outbox being removed', async () => {
        const store = createMemoryOutboxStore();
        const recents = makeRecentStore();
        await seedCook(store, 'user_a', recents);

        await endDeviceSession(
            store,
            'user_a',
            { ...recents, removeItem: () => Promise.reject(new Error('quota')) },
            makeKeptStub(),
        );

        expect(await keptFor(store, 'user_a')).toEqual([]);
    });

    it('removes every cook mark in the tab (D18: whoever made them)', async () => {
        const store = createMemoryOutboxStore();
        window.sessionStorage.setItem(cookMarksKey('user_b', 'rec_2'), '{}');

        await endDeviceSession(store, undefined, makeRecentStore(), makeKeptStub());

        expect(window.sessionStorage.length).toBe(0);
    });

    it('⛔ clears the kept record of the cook who ended (red first: the kept store is a required argument)', async () => {
        const kept = makeKeptStub();

        await endDeviceSession(createMemoryOutboxStore(), 'user_a', makeRecentStore(), kept);

        expect(kept.clear).toHaveBeenCalledWith('user_a');
    });

    it('⛔ clears the kept record even when nobody was signed in, before the early return (ADR-0094 section 4)', async () => {
        const kept = makeKeptStub();

        await endDeviceSession(createMemoryOutboxStore(), undefined, makeRecentStore(), kept);

        expect(kept.clear).toHaveBeenCalledWith(undefined);
    });

    it('a failing kept clear does not stop the drafts and outbox being removed', async () => {
        const store = createMemoryOutboxStore();
        const kept = makeKeptStub();
        kept.clear.mockRejectedValue(new Error('port down'));
        await seedCook(store, 'user_a');

        await endDeviceSession(store, 'user_a', makeRecentStore(), kept);

        expect(await keptFor(store, 'user_a')).toEqual([]);
    });

    /** ⛔ THE CLEAR GOES THROUGH THE OUTBOX'S ONE WRITER: a change queued before it cannot write the journal back. */
    it('⛔ runs after an outbox change queued before it', async () => {
        const store = createMemoryOutboxStore();
        const queued = outboxMutatorFor(store, 'user_a').mutate((log) =>
            appendIntent(log, { entity: 'recipe', intentKind: 'update', localId: 'rec_1', dependsOn: [], payload: {} }),
        );

        await Promise.all([queued, endDeviceSession(store, 'user_a', makeRecentStore(), makeKeptStub())]);

        expect((await loadOutbox(store, 'user_a')).records).toEqual([]);
        expect(await store.getItem(storeKeyFor('user_a'))).toBeNull();
    });
});

const scopeRecents = makeRecentStore();
const scopeKept = makeKeptStub();

function Scope({
    store,
    subject,
    recents = scopeRecents,
    kept = scopeKept,
}: {
    readonly store: OutboxStore;
    readonly subject: string | null | undefined;
    readonly recents?: RecentSearchStore;
    readonly kept?: ReturnType<typeof makeKeptStub>;
}) {
    useDeviceSessionScope(store, subject, recents, kept);

    return null;
}

describe('useDeviceSessionScope', () => {
    it.each([
        ['signs out', null],
        ['is replaced by another cook', 'user_b'],
    ] as const)('⛔ ends the previous cook`s device session when the cook %s', async (_case, next) => {
        const store = createMemoryOutboxStore();
        await seedCook(store, 'user_a');
        const view = render(<Scope store={store} subject="user_a" />);

        view.rerender(<Scope store={store} subject={next} />);
        await flush();

        expect(await keptFor(store, 'user_a')).toEqual([]);
    });

    it('⛔ removes the previous cook`s recent searches when the cook changes, leaving the new cook`s', async () => {
        const store = createMemoryOutboxStore();
        const recents = makeRecentStore();
        await seedCook(store, 'user_a', recents);
        await recents.setItem(recentSearchesKeyFor('user_b'), JSON.stringify(['stew']));
        const view = render(<Scope store={store} subject="user_a" recents={recents} />);

        view.rerender(<Scope store={store} subject="user_b" recents={recents} />);
        await flush();

        expect([...recents.data.keys()]).toEqual([recentSearchesKeyFor('user_b')]);
    });

    /** Clerk reports `undefined` while it loads: that is not a sign-out, and the cook's unsent work must survive it. */
    it('⛔ keeps everything while the session is loading, and through a reload of the same cook', async () => {
        const store = createMemoryOutboxStore();
        await seedCook(store, 'user_a');
        const view = render(<Scope store={store} subject={undefined} />);

        view.rerender(<Scope store={store} subject="user_a" />);
        view.rerender(<Scope store={store} subject={undefined} />);
        view.rerender(<Scope store={store} subject="user_a" />);
        await flush();

        expect(await keptFor(store, 'user_a')).toHaveLength(4);
    });

    it('a cook signing in from signed out removes nothing', async () => {
        const store = createMemoryOutboxStore();
        await seedCook(store, 'user_a');
        const view = render(<Scope store={store} subject={null} />);

        view.rerender(<Scope store={store} subject="user_a" />);
        await flush();

        expect(await keptFor(store, 'user_a')).toHaveLength(4);
    });

    it('StrictMode`s replay at mount removes nothing', async () => {
        const store = createMemoryOutboxStore();
        await seedCook(store, 'user_a');

        render(
            <StrictMode>
                <Scope store={store} subject="user_a" />
            </StrictMode>,
        );
        await flush();

        expect(await keptFor(store, 'user_a')).toHaveLength(4);
    });
});

/**
 * A reload (finding 4 of the 2026-10-10 review). The data the scope guards lives in the tab's `sessionStorage`, so the cook
 * it guards for must too: a scope that remembered the cook only in memory saw nobody after a reload, and when Clerk's
 * first value was then `null` (an expiry while the tab was closed to the network) or another cook, it cleared nothing —
 * the first cook's drafts and journal survived, against D7, and were sent if they signed back in.
 *
 * ⛔ Each "document" gets a FRESH store object over the same `sessionStorage`, as a reload does: reusing one object would
 * let anything the scope keeps per object in memory pass for what it keeps in the tab.
 */
describe('useDeviceSessionScope across a reload', () => {
    function documentStore(): OutboxStore {
        return createWebStorageStore(() => window.sessionStorage);
    }

    async function signedInThenReloaded(): Promise<OutboxStore> {
        const before = documentStore();
        await seedCook(before, 'user_a');
        const first = render(<Scope store={before} subject="user_a" />);
        await flush();
        first.unmount();

        return documentStore();
    }

    it.each([
        ['nobody (the session expired)', null],
        ['another cook', 'user_b'],
    ] as const)(
        '⛔ ends the first cook`s device session when Clerk`s first value after it is %s',
        async (_case, next) => {
            const after = await signedInThenReloaded();
            const kept = makeKeptStub();
            const view = render(<Scope store={after} subject={undefined} kept={kept} />);

            view.rerender(<Scope store={after} subject={next} kept={kept} />);
            await flush();

            expect(await keptFor(after, 'user_a')).toEqual([]);
            expect(kept.clear).toHaveBeenCalledWith('user_a');
        },
    );

    it('keeps everything when the same cook comes back after the reload', async () => {
        const after = await signedInThenReloaded();
        const view = render(<Scope store={after} subject={undefined} />);

        view.rerender(<Scope store={after} subject="user_a" />);
        await flush();

        expect(await keptFor(after, 'user_a')).toHaveLength(4);
    });

    it('⛔ a fast cook, nobody, cook sequence still ends the first session (the decisions run in order)', async () => {
        const store = documentStore();
        await seedCook(store, 'user_a');
        const view = render(<Scope store={store} subject="user_a" />);

        view.rerender(<Scope store={store} subject={null} />);
        view.rerender(<Scope store={store} subject="user_b" />);
        await flush();

        expect(await keptFor(store, 'user_a')).toEqual([]);
    });
});
