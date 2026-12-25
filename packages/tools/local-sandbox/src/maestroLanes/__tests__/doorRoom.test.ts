import { laneCosts } from '@kitchensink/e2e-plan/laneCosts';
import type { LedgerEvent } from '@kitchensink/e2e-plan/runLedger';
import { describe, expect, it } from 'vitest';

import { bookDoorRoom, laneNeed } from '../doorRoom.js';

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
        read: () => list[Math.min(i++, list.length - 1)] as { freeCpus: number; freeBytes: number },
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
