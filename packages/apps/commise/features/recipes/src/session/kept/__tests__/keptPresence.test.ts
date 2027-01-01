/**
 * Which tab may say that a timer ended while away: only one that no other open tab of the cook is beside (KTD9, AE16).
 * Two stores over one port are two tabs of one browser.
 */
import { describe, expect, it, vi } from 'vitest';

import { makeFakeLocks, makeFakePort } from '../__fixtures__/fakeKeptPort.js';
import { HOUR, iso, makeDoc, makeEnded, makeTimer, T0, timerId } from '../__fixtures__/keptFixtures.js';
import { keptKeyFor, keptPresenceName, parseKeptDocument, serializeKeptDocument } from '../keptRecord.js';
import { createKeptSessionStore, type KeptSessionStore } from '../keptSessionStore.js';

const KEY = keptKeyFor('A');
const NOW = T0 + HOUR;
const TIMERS = [
    makeTimer({ id: timerId(1), endsAt: iso(NOW - 1000) }),
    makeEnded('ringing', { id: timerId(2), ordinal: 2, endedAt: iso(NOW - 5000) }),
];

function browser() {
    const fake = makeFakePort({ [KEY]: serializeKeptDocument(makeDoc({ rev: 1, timers: TIMERS })) });
    const locks = makeFakeLocks();
    const report = vi.fn();
    const tab = () =>
        createKeptSessionStore({
            port: fake.port,
            exclusiveOf: () => locks,
            now: () => iso(NOW),
            report,
            warn: vi.fn(),
        });

    const stored = () => {
        const parsed = parseKeptDocument(fake.data.get(KEY) ?? null);

        return parsed.kind === 'ok' ? parsed.doc.timers.map((timer) => timer.state) : [];
    };

    /** Puts the record back as a tab that is ringing would have left it. */
    const ring = () => fake.data.set(KEY, serializeKeptDocument(makeDoc({ rev: 9, timers: TIMERS })));

    return { ...fake, tab, stored, ring, report };
}

const shown = (store: KeptSessionStore) => {
    const snapshot = store.getSnapshot();

    return snapshot.status === 'ready' ? snapshot.doc.timers.map((timer) => timer.state) : [];
};

describe('hydrate beside another tab (KTD9)', () => {
    it('leaves a ringing timer ringing and a due one ringing (mutant: the restore never asks who is open)', async () => {
        const { tab, stored, ring } = browser();
        await tab().scope('A');
        ring();
        const second = tab();

        await second.scope('A');

        expect(stored()).toEqual(['ringing', 'ringing']);
        expect(shown(second)).toEqual(['ringing', 'ringing']);
    });

    it('settles them as ended-away once the other tab has closed (mutant: a presence that is never let go)', async () => {
        const { tab, stored, ring, presence } = browser();
        await tab().scope('A');
        ring();
        presence.leaves[0]?.();

        await tab().scope('A');

        expect(stored()).toEqual(['endedAway', 'endedAway']);
    });

    it('holds its presence under its own name after the restore (mutant: it counts itself)', async () => {
        const { tab, stored, presence } = browser();

        await tab().scope('A');

        expect(stored()).toEqual(['endedAway', 'endedAway']);
        expect(presence.count(keptPresenceName('A'))).toBe(1);
    });

    it('lets go on sign-out, so the same tab signing in again does not count itself', async () => {
        const { tab, stored, ring, presence } = browser();
        const store = tab();
        await store.scope('A');

        await store.scope(null);
        expect(presence.count(keptPresenceName('A'))).toBe(0);
        ring();
        await store.scope('A');

        expect(stored()).toEqual(['endedAway', 'endedAway']);
    });

    it('lets go on a change of cook, also one that arrives while the first hydrate runs', async () => {
        const { tab, presence } = browser();
        const store = tab();

        await Promise.all([store.scope('A'), store.scope('B')]);

        expect(presence.count(keptPresenceName('A'))).toBe(0);
        expect(presence.count(keptPresenceName('B'))).toBe(1);
    });

    it('lets go of the first cook when another is scoped after the load (mutant: a change of cook keeps it)', async () => {
        const { tab, presence } = browser();
        const store = tab();

        await store.scope('A');
        await store.scope('B');

        expect(presence.count(keptPresenceName('A'))).toBe(0);
        expect(presence.count(keptPresenceName('B'))).toBe(1);
    });

    it.each(['answers', 'fails'])(
        'keeps nothing of a join that %s after the cook changed (mutant: a late join is kept, or read as one)',
        async (how) => {
            const { tab, presence, port } = browser();
            const store = tab();
            const join = port.joinPresence.bind(port);
            let late = (): void => undefined;
            const asked = vi.spyOn(port, 'joinPresence').mockImplementationOnce(
                (name) =>
                    new Promise((resolve, reject) => {
                        late = () => {
                            if (how === 'fails') {
                                reject(new Error('SecurityError'));
                            } else {
                                void join(name).then(resolve);
                            }
                        };
                    }),
            );
            const first = store.scope('A');
            await vi.waitFor(() => {
                expect(asked).toHaveBeenCalled();
            });

            const second = store.scope('B');
            late();

            await expect(Promise.all([first, second])).resolves.toBeDefined();
            expect(presence.count(keptPresenceName('A'))).toBe(0);
            expect(presence.count(keptPresenceName('B'))).toBe(1);
        },
    );

    it('restores as alone, and reports, when the browser refuses to say who is open', async () => {
        const { tab, stored, port, report } = browser();
        const refusal = new Error('SecurityError');
        vi.spyOn(port, 'joinPresence').mockRejectedValue(refusal);

        await tab().scope('A');

        expect(stored()).toEqual(['endedAway', 'endedAway']);
        expect(report).toHaveBeenCalledWith(refusal);
    });

    it('does not ask who is open without Web Locks, and restores as today (mutant: every load reports an error)', async () => {
        const { port, stored, report, data } = browser();
        const join = vi.spyOn(port, 'joinPresence');
        const store = createKeptSessionStore({
            port,
            exclusiveOf: () => undefined,
            now: () => iso(NOW),
            report,
            warn: vi.fn(),
        });
        const before = data.get(KEY);

        await store.scope('A');

        expect(join).not.toHaveBeenCalled();
        expect(report).not.toHaveBeenCalled();
        expect(shown(store)).toEqual(['endedAway', 'endedAway']);
        // Nothing is written where no tab can hold the record still.
        expect(data.get(KEY)).toBe(before);
        expect(stored()).toEqual(['running', 'ringing']);
    });
});
