/** The wait in line for the lock was ended by the caller's abort signal; the run never started. */
export class LockWaitAbortedError extends Error {
    constructor(file: string) {
        super(`waiting for ${file} was aborted`);
        this.name = 'LockWaitAbortedError';
        Object.setPrototypeOf(this, LockWaitAbortedError.prototype);
    }
}

export const isLockWaitAbortedError = (value: unknown): value is LockWaitAbortedError =>
    value instanceof LockWaitAbortedError;
