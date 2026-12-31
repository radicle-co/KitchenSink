/**
 * HOW THE PUBLIC-VERSION QUEUE DELIVERS ONE JOB, in seconds: one home for the worker, its stack and the claim. No number
 * here is measured yet.
 *
 * @pattern Shared Kernel
 */

/** The queue's delivery timing. */
export interface PublicVersionDelivery {
    /** The handler's own timeout. */
    readonly handlerSeconds: number;
    /** When SQS offers an unfinished message again. */
    readonly visibilityTimeoutSeconds: number;
    /** The deadline of one writer call. */
    readonly writingSeconds: number;
    /**
     * How long one claim holds a job: one writing, its check and its result write. A further attempt starts in the same
     * invocation only while this much of the handler's time is left.
     */
    readonly leaseSeconds: number;
}

/** The queue's delivery timing. */
export const PUBLIC_VERSION_DELIVERY: PublicVersionDelivery = Object.freeze({
    handlerSeconds: 180,
    visibilityTimeoutSeconds: 200,
    writingSeconds: 60,
    leaseSeconds: 90,
});
