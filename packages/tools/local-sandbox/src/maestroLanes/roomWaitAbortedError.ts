/** The wait for machine room was ended by the caller's abort signal; no lane had started. */
export class RoomWaitAbortedError extends Error {
    constructor() {
        super('waiting for machine room was aborted');
        this.name = 'RoomWaitAbortedError';
        Object.setPrototypeOf(this, RoomWaitAbortedError.prototype);
    }
}

export const isRoomWaitAbortedError = (value: unknown): value is RoomWaitAbortedError =>
    value instanceof RoomWaitAbortedError;
