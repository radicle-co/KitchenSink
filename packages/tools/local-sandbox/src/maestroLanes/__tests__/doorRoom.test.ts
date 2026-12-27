import { laneCosts } from '@kitchensink/e2e-plan/laneCosts';
import type { LedgerEvent } from '@kitchensink/e2e-plan/runLedger';
import { describe, expect, it } from 'vitest';

import {
    bookDoorRoom,
    bookTurnRoom,
    laneNeed,
    MAC_ROOM_TIMEOUT_MS,
    ROOM_MAX_WAIT_SECONDS,
    platformsWithWork,
    ROOM_POLL_SECONDS,
    roomSleep,
    roomWaitSeconds,
} from '../doorRoom.js';
import { isRoomWaitAbortedError } from '../roomWaitAbortedError.js';

const GIB = 1024 ** 3;

describe('laneNeed', () => {
    it('is the dearest single lane of the platforms the run names', () => {
        expect(laneNeed(['ios'], 'wsl')).toEqual(laneCosts.iphone);
        expect(laneNeed(['android'], 'wsl')).toEqual(laneCosts.android);
        expect(laneNeed(['android'], 'mac')).toEqual(laneCosts.macAndroid);
        expect(laneNeed(['android', 'ios'], 'wsl')).toEqual({
            cpus: Math.max(laneCosts.android.cpus, laneCosts.iphone.cpus),
            memBytes: Math.max(laneCosts.android.memBytes, laneCosts.iphone.memBytes),
        });
    });
});

describe('platformsWithWork', () => {
    it('books room only for a platform with something to run', () => {
        const chosen = { android: [] as string[], ios: ['a'] };

        expect(platformsWithWork(['android', 'ios'], (platform) => chosen[platform])).toEqual(['ios']);
        expect(platformsWithWork(['android'], () => 'all')).toEqual(['android']);
    });
});

describe('roomWaitSeconds', () => {
    it('waits up to the limit, and not at all under --no-wait', () => {
        expect(roomWaitSeconds(true)).toBe(ROOM_MAX_WAIT_SECONDS);
        expect(roomWaitSeconds(false)).toBe(0);
    });
});

const input = (reads: ReturnType<typeof readsOf>, events: LedgerEvent[]) => ({
    platforms: ['ios'] as const,
    androidHost: 'wsl' as const,
    read: reads.read,
    sleep: () => Promise.resolve(),
    maxWaitSeconds: 60,
    pollSeconds: 30,
    runId: 'run1',
    host: 'h',
    now: () => '2026-12-14T10:00:00.000Z',
    append: (event: LedgerEvent) => {
        events.push(event);
    },
});

const readsOf = (list: { freeCpus: number; freeBytes: number }[]) => {
    let i = 0;

    return {
        read: () => list[Math.min(i++, list.length - 1)],
    };
};

const room = { freeCpus: 10, freeBytes: 10 * GIB };
const busy = { freeCpus: 0, freeBytes: 10 * GIB };

describe('bookDoorRoom', () => {
    it('writes no event and answers room when there is room at once', async () => {
        const events: LedgerEvent[] = [];
        const answer = await bookDoorRoom(input(readsOf([room]), events));
        expect(answer.kind).toBe('room');
        expect(events).toEqual([]);
    });

    it('logs its own wait as a loadWait event from the door', async () => {
        const events: LedgerEvent[] = [];
        const answer = await bookDoorRoom(input(readsOf([busy, room]), events));
        expect(answer).toEqual({ kind: 'room', waitedSeconds: 30 });
        expect(events).toEqual([
            {
                v: 1,
                ev: 'loadWait',
                runId: 'run1',
                at: '2026-12-14T10:00:00.000Z',
                from: 'door',
                seconds: 30,
                host: 'h',
            },
        ]);
    });

    it('logs the wait it gave up after, and does not answer room', async () => {
        const events: LedgerEvent[] = [];
        const answer = await bookDoorRoom(input(readsOf([busy]), events));
        expect(answer).toEqual({ kind: 'noRoom', waitedSeconds: 60 });
        expect(events).toHaveLength(1);
        expect(events[0]).toMatchObject({ ev: 'loadWait', seconds: 60 });
    });
});

describe('bookTurnRoom', () => {
    const turn = (
        platforms: readonly ('android' | 'ios')[],
        androidHost: 'wsl' | 'mac',
        readers: { local?: () => typeof room; mac?: () => typeof room },
        events: LedgerEvent[] = [],
    ) => {
        const asked: string[] = [];

        const reader = (name: string, read: (() => typeof room) | undefined) => () => {
            asked.push(name);

            return (read ?? (() => room))();
        };

        const answer = bookTurnRoom({
            ...input(readsOf([room]), events),
            platforms,
            androidHost,
            iosDevice: 'iphone',
            readers: { local: reader('local', readers.local), mac: reader('mac', readers.mac) },
        });

        return { asked, answer };
    };

    it.each([
        [['android'], 'wsl', ['local']],
        [['android'], 'mac', ['mac']],
        [['ios'], 'wsl', ['mac']],
        [['ios'], 'mac', ['mac']],
        // mutant: one machine read for a turn that spans two
        [['android', 'ios'], 'wsl', ['local', 'mac']],
    ] as const)('%j with Android on %s reads %j', async (platforms, androidHost, machines) => {
        const { asked, answer } = turn(platforms, androidHost, {});

        expect((await answer).kind).toBe('room');
        expect(asked).toEqual(machines);
    });

    it('refuses when the second machine of a turn cannot be read', async () => {
        const { answer } = turn(['android', 'ios'], 'wsl', {
            mac: () => {
                throw new Error('no answer');
            },
        });

        expect(await answer).toEqual({ kind: 'unreadable', waitedSeconds: 0, reason: 'no answer' });
    });

    it('reads no machine when no platform of the turn has anything to run', async () => {
        const { asked, answer } = turn([], 'mac', {});

        expect(await answer).toEqual({ kind: 'room', waitedSeconds: 0 });
        expect(asked).toEqual([]);
    });

    it('books an iPad lane at the iPad cost', () => {
        expect(laneNeed(['ios'], 'wsl', 'ipad')).toEqual(laneCosts.ipad);
    });
});

describe('the door room settings', () => {
    it('gives the Mac longer than ssh takes to give up on connecting, and less than one poll', () => {
        expect(MAC_ROOM_TIMEOUT_MS).toBeGreaterThan(20_000);
        expect(MAC_ROOM_TIMEOUT_MS).toBeLessThan(ROOM_POLL_SECONDS * 1000);
        expect(ROOM_MAX_WAIT_SECONDS).toBeGreaterThan(ROOM_POLL_SECONDS);
    });
});

describe('roomSleep', () => {
    it('sleeps the seconds asked', async () => {
        await expect(roomSleep(new AbortController().signal)(0)).resolves.toBeUndefined();
    });

    it('says a signal ended the wait for room', async () => {
        const stop = new AbortController();
        const sleeping = roomSleep(stop.signal)(60);

        stop.abort();

        await expect(sleeping).rejects.toSatisfy(isRoomWaitAbortedError);
    });
});

describe('door room: waits', () => {
    it('adds the waits of both machines', async () => {
        const events: LedgerEvent[] = [];
        const answer = await bookTurnRoom({
            ...input(readsOf([room]), events),
            platforms: ['android', 'ios'],
            iosDevice: 'iphone',
            readers: { local: readsOf([busy, room]).read, mac: readsOf([busy, room]).read },
        });

        expect(answer).toEqual({ kind: 'room', waitedSeconds: 60 });
    });

    it('sleeps in seconds', async () => {
        // `node:timers/promises` ignores vitest's fake timers, so this one waits for real.
        const from = performance.now();

        await roomSleep(new AbortController().signal)(0.2);

        expect(performance.now() - from).toBeGreaterThanOrEqual(150);
    });
});
