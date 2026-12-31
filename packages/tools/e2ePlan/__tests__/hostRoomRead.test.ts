/** `readRoom`: the machine now is the cores the load leaves free and the memory `hostMemory` counts. */
import { describe, expect, it, vi } from 'vitest';

vi.mock('node:os', () => ({ cpus: () => new Array<unknown>(8), loadavg: () => [2.5, 9, 9] }));
vi.mock('../src/hostMemory.js', () => ({ availableMemoryBytes: () => 12345 }));

const { readRoom } = await import('../src/hostRoom.js');

describe('readRoom', () => {
    it('subtracts the one-minute load from the core count and takes memory from hostMemory', () => {
        expect(readRoom()).toEqual({ freeCpus: 5.5, freeBytes: 12345 });
    });
});
