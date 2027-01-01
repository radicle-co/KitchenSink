/** A stored state that this release does not know. */
export class UnknownJobStateError extends Error {
    public constructor(public readonly jobId: string) {
        super(`Public version job ${jobId} has a state that is not known.`);
        this.name = 'UnknownJobStateError';
        Object.setPrototypeOf(this, UnknownJobStateError.prototype);
    }
}

/** Type guard for {@link UnknownJobStateError}. */
export function isUnknownJobStateError(error: unknown): error is UnknownJobStateError {
    return error instanceof UnknownJobStateError;
}
