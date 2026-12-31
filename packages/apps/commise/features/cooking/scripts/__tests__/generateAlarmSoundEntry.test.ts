/**
 * @vitest-environment node
 *
 * Importing the generator must never write a file. The byte check in `alarmSound.test.ts` compares the committed WAVs
 * with what the generator encodes, so a generator that rewrote them on import would make that check compare each file
 * with itself and always pass.
 */
import { describe, expect, it, vi } from 'vitest';

const writeFile = vi.hoisted(() => vi.fn());

vi.mock('node:fs/promises', () => ({ writeFile }));

describe('generateAlarmSound imported as a module', () => {
    it('writes nothing', async () => {
        await import('../generateAlarmSound');

        expect(writeFile).not.toHaveBeenCalled();
    });
});
