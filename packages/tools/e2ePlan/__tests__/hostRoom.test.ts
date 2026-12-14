import { describe, expect, it } from 'vitest';

import { bookRoom, hasRoom, type RoomProbe } from '../src/hostRoom.js';

const GIB = 1024 ** 3;
const need = { cpus: 2, memBytes: 3 * GIB };

describe('hasRoom', () => {
    it('is true when both the cpus and the memory fit', () => {
        expect(hasRoom(need, { freeCpus: 2, freeBytes: 3 * GIB })).toBe(true);
    });

    it('is false when the cpus fall short, even with plenty of memory', () => {
        expect(hasRoom(need, { freeCpus: 1.9, freeBytes: 100 * GIB })).toBe(false);
    });

    it('is false when the memory falls short, even with plenty of cpus', () => {
        expect(hasRoom(need, { freeCpus: 20, freeBytes: 3 * GIB - 1 })).toBe(false);
    });
});

/** A probe that answers the given readings in order, then the last one for ever. */
const probeOf = (readings: readonly (RoomProbe | Error)[]): { read: () => RoomProbe; calls: () => number } => {
    let index = 0;

    return {
        calls: () => index,
        read: () => {
            const next = readings[Math.min(index, readings.length - 1)];
            index += 1;

            if (next instanceof Error) {
                throw next;
            }

            return next as RoomProbe;
        },
    };
};

const room: RoomProbe = { freeCpus: 8, freeBytes: 8 * GIB };
const busy: RoomProbe = { freeCpus: 0, freeBytes: 8 * GIB };

describe('bookRoom', () => {
    it('returns at once with zero wait when there is room', async () => {
        const probe = probeOf([room]);
        const sleeps: number[] = [];
        const result = await bookRoom({
            need,
            read: probe.read,
            sleep: (s) => {
                sleeps.push(s);

                return Promise.resolve();
            },
            maxWaitSeconds: 600,
            pollSeconds: 30,
        });
        expect(result).toEqual({ kind: 'room', waitedSeconds: 0 });
        expect(sleeps).toEqual([]);
    });

    it('waits one poll at a time and reports the seconds it waited', async () => {
        const probe = probeOf([busy, busy, room]);
        const sleeps: number[] = [];
        const result = await bookRoom({
            need,
            read: probe.read,
            sleep: (s) => {
                sleeps.push(s);

                return Promise.resolve();
            },
            maxWaitSeconds: 600,
            pollSeconds: 30,
        });
        expect(result).toEqual({ kind: 'room', waitedSeconds: 60 });
        expect(sleeps).toEqual([30, 30]);
    });

    it('gives up at the longest wait and says it waited that long, never claiming room', async () => {
        const probe = probeOf([busy]);
        const result = await bookRoom({
            need,
            read: probe.read,
            sleep: () => Promise.resolve(),
            maxWaitSeconds: 90,
            pollSeconds: 30,
        });
        expect(result).toEqual({ kind: 'noRoom', waitedSeconds: 90 });
    });

    it('does not sleep past the longest wait when the poll does not divide it', async () => {
        const probe = probeOf([busy]);
        const sleeps: number[] = [];
        const result = await bookRoom({
            need,
            read: probe.read,
            sleep: (s) => {
                sleeps.push(s);

                return Promise.resolve();
            },
            maxWaitSeconds: 70,
            pollSeconds: 30,
        });
        expect(result).toEqual({ kind: 'noRoom', waitedSeconds: 70 });
        expect(sleeps).toEqual([30, 30, 10]);
    });

    it('treats an unreadable machine as no room, with the reason, not as room', async () => {
        const probe = probeOf([new Error('memory_pressure failed')]);
        const result = await bookRoom({
            need,
            read: probe.read,
            sleep: () => Promise.resolve(),
            maxWaitSeconds: 60,
            pollSeconds: 30,
        });
        expect(result).toEqual({ kind: 'unreadable', waitedSeconds: 0, reason: 'memory_pressure failed' });
    });
});
