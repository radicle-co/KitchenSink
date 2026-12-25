import { isLockWaitAbortedError } from './lockWaitAbortedError.js';

/**
 * The exit code of a run that threw. A wait, in line or for room, that a signal ended started nothing, so it exits with
 * the signal's code. Any other error stays the outcome: a cleanup failure after a signal may leave a Clerk user standing, and the
 * caller must see it. Pure.
 *
 * @param error - What `runLaneRun` threw.
 * @param signalCode - 130 for SIGINT, 143 for SIGTERM.
 * @returns The signal's code for an aborted wait.
 * @throws The error itself, when it is anything but an aborted wait.
 */
export function exitForRunError(error: unknown, signalCode: number): number {
    const roomWaitStopped = signalCode !== 0 && error instanceof Error && error.name === 'AbortError';

    if (isLockWaitAbortedError(error) || roomWaitStopped) {
        return signalCode;
    }

    throw error;
}
