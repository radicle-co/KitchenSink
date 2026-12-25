import { describe, expect, it } from 'vitest';

import { LockWaitAbortedError } from '../lockWaitAbortedError.js';
import { exitForRunError } from '../lockWaitExit.js';

describe('exitForRunError — what a run that threw exits with', () => {
    it('gives the signal code when the wait in line was aborted', () => {
        expect(exitForRunError(new LockWaitAbortedError('/state/maestroLanes.lock'), 130)).toBe(130);
        expect(exitForRunError(new LockWaitAbortedError('/state/maestroLanes.lock'), 143)).toBe(143);
    });

    it('rethrows a cleanup failure after a signal: the failure is the outcome, not the signal', () => {
        const cleanup = new Error('could not delete the run user');

        expect(() => exitForRunError(cleanup, 130)).toThrow(cleanup);
    });

    it('rethrows a value that is not an Error', () => {
        expect(() => exitForRunError('boom', 130)).toThrow('boom');
    });

    it('takes a room wait ended by a signal as the signal’s code, and no other abort', () => {
        const stopped = Object.assign(new Error('The operation was aborted'), { name: 'AbortError' });

        expect(exitForRunError(stopped, 130)).toBe(130);
        // mutant: an abort with no signal read as a clean exit
        expect(() => exitForRunError(stopped, 0)).toThrow(stopped);
    });
});
