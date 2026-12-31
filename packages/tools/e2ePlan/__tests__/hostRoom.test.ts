import { describe, expect, it } from 'vitest';

import { RoomInputError, bookRoom, hasRoom, isRoomInputError, type RoomProbe, roomOf } from '../src/hostRoom.js';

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

            return next;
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

    it('waits for a probe that answers later, as a probe of another machine does', async () => {
        const result = await bookRoom({
            need,
            read: () => Promise.resolve({ freeCpus: 8, freeBytes: 64 * 1024 ** 3 }),
            sleep: () => Promise.resolve(),
            maxWaitSeconds: 60,
            pollSeconds: 30,
        });

        expect(result).toEqual({ kind: 'room', waitedSeconds: 0 });
    });

    it('treats a probe that rejects later as unreadable, with the reason', async () => {
        const result = await bookRoom({
            need,
            read: () => Promise.reject(new Error('ssh timed out')),
            sleep: () => Promise.resolve(),
            maxWaitSeconds: 60,
            pollSeconds: 30,
        });

        expect(result).toEqual({ kind: 'unreadable', waitedSeconds: 0, reason: 'ssh timed out' });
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

describe('bookRoom refuses inputs that would wait forever', () => {
    const base = { need, read: () => ({ freeCpus: 0, freeBytes: 0 }), sleep: () => Promise.resolve() };

    it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY])('rejects a poll of %s seconds', async (pollSeconds) => {
        const refused = bookRoom({ ...base, pollSeconds, maxWaitSeconds: 10 });

        await expect(refused).rejects.toSatisfy(isRoomInputError);
        await expect(refused).rejects.toBeInstanceOf(RoomInputError);
    });

    it.each([-1, Number.NaN, Number.POSITIVE_INFINITY])(
        'rejects a longest wait of %s seconds',
        async (maxWaitSeconds) => {
            await expect(bookRoom({ ...base, pollSeconds: 1, maxWaitSeconds })).rejects.toBeInstanceOf(RoomInputError);
        },
    );

    it('takes a longest wait of zero: one look, then no room', async () => {
        await expect(bookRoom({ ...base, pollSeconds: 1, maxWaitSeconds: 0 })).resolves.toEqual({
            kind: 'noRoom',
            waitedSeconds: 0,
        });
    });

    it.each([
        ['NaN CPUs', { freeCpus: Number.NaN, freeBytes: 100 * GIB }],
        ['infinite CPUs', { freeCpus: Number.POSITIVE_INFINITY, freeBytes: 100 * GIB }],
        ['infinite bytes', { freeCpus: 8, freeBytes: Number.POSITIVE_INFINITY }],
        ['negative bytes', { freeCpus: 8, freeBytes: -1 }],
    ])('reports a probe of %s as unreadable at once, with no wait', async (_name, probe) => {
        const slept: number[] = [];
        const answer = await bookRoom({
            ...base,
            read: () => probe,
            sleep: (seconds) => {
                slept.push(seconds);

                return Promise.resolve();
            },
            pollSeconds: 5,
            maxWaitSeconds: 600,
        });

        expect(answer.kind).toBe('unreadable');
        expect(slept).toEqual([]);
    });
});

describe('roomOf: one rule for this machine and another', () => {
    it.each([
        [
            { cpus: 14, load1: 2.5, freeBytes: 7 },
            { freeCpus: 11.5, freeBytes: 7 },
        ],
        [
            { cpus: 4, load1: 4, freeBytes: 0 },
            { freeCpus: 0, freeBytes: 0 },
        ],
        // mutant: a load above the core count left as a negative number of free cores
        [
            { cpus: 4, load1: 9, freeBytes: 7 },
            { freeCpus: 0, freeBytes: 7 },
        ],
    ])('%o leaves %o', (machine, room) => {
        expect(roomOf(machine)).toEqual(room);
    });
});
