/**
 * The refusals `accountErasureWorker` raises, and their guards.
 *
 * ⚠️ EXTRACTED from the handler on 2026-09-04, not authored here. `MisroutedErasureMessageError` was added
 * when the misrouted-delivery thread was fixed, which made the handler export two classes and tripped
 * `oneFileOneThing` (`CODING_STANDARDS` §1). The handler is the one thing that file does; these are a
 * separate subject, so they moved rather than being exempted.
 *
 * Each follows the repository's custom-error convention: extend `Error`, set `name`, call
 * `Object.setPrototypeOf` (without it `instanceof` is false across a transpilation boundary, which is
 * exactly what the guards below rely on), and ship a matching `is*` predicate.
 */

/**
 * Raised when an SQS body is not a usable erasure instruction. Matching guard:
 * {@link isInvalidErasureMessageError}.
 */
export class InvalidErasureMessageError extends Error {
    constructor(reason: string) {
        super(`account-erasure-worker: invalid erasure message — ${reason}`);
        this.name = 'InvalidErasureMessageError';
        Object.setPrototypeOf(this, InvalidErasureMessageError.prototype);
    }
}

/** Type guard for {@link InvalidErasureMessageError}. */
export const isInvalidErasureMessageError = (error: unknown): error is InvalidErasureMessageError =>
    error instanceof InvalidErasureMessageError;

/**
 * Raised when THIS database holds no record authorizing the destructive work a message asks for — the interlock
 * refusing to act. Matching guard: {@link isMisroutedErasureMessageError}.
 *
 * `missingRecord` names what was absent, because the queue carries two kinds of work (ADR-0040) and a human reading
 * the DLQ must know which record to go and look for: no `account_erasure_jobs` row for an erasure, no
 * `test_reset_jobs` row for a reset, or no `test_principals` registry row for a reset whose job exists — the
 * worker's own re-check of the registry the purge requires (derived from the claim, so not an independent witness). It is REQUIRED rather than defaulted, so a new
 * call site has to say which authorization it found missing.
 *
 * ⛔ THROWN, NOT LOGGED-AND-ACKNOWLEDGED. The 2026-07-18 hardening plan said the message "still acks (it is
 * genuinely not this DB's job)", and that is exactly the false success the worker's docstring names as the
 * failure it is designed against: an acknowledged message is never redelivered, never reaches the DLQ, never
 * trips `AccountErasureDlqAlarm` — a LEGAL erasure request lost with no signal anywhere. Whether the cause is
 * a cross-stage misroute, a producer that enqueued before its row committed, or a row an operator deleted,
 * the right outcome is the same: the delivery fails, SQS retries (each retry is one read-only `SELECT`,
 * refused again), and the message drains to the DLQ where a human sees it. The interlock still refuses the
 * DELETE on every attempt; only the acknowledgement changed.
 */
export class MisroutedErasureMessageError extends Error {
    public readonly ownerId: string;

    constructor(ownerId: string, missingRecord: 'account_erasure_jobs' | 'test_reset_jobs' | 'test_principals') {
        super(
            `account-erasure-worker: no ${missingRecord} row for owner ${ownerId} in this database — refusing to ` +
                'act, and failing the delivery so the request is redelivered and surfaced rather than lost',
        );
        this.name = 'MisroutedErasureMessageError';
        this.ownerId = ownerId;
        Object.setPrototypeOf(this, MisroutedErasureMessageError.prototype);
    }
}

/** Type guard for {@link MisroutedErasureMessageError}. */
export const isMisroutedErasureMessageError = (error: unknown): error is MisroutedErasureMessageError =>
    error instanceof MisroutedErasureMessageError;

/** The step of a run that found its job unusable. */
type ErasureJobStage = 'claim' | 'rowStep' | 'completion';

/**
 * Raised when a run's job is not one it may act on: the job ended, or it holds a saved id this run did not sweep. The
 * delivery fails, so SQS redelivers it. Matching guard: {@link isErasureJobNotActiveError}.
 */
export class ErasureJobNotActiveError extends Error {
    public readonly ownerId: string;
    public readonly during: ErasureJobStage;

    constructor(ownerId: string, during: ErasureJobStage) {
        super(`account-erasure-worker: the erasure job of owner ${ownerId} cannot be acted on (${during})`);
        this.name = 'ErasureJobNotActiveError';
        this.ownerId = ownerId;
        this.during = during;
        Object.setPrototypeOf(this, ErasureJobNotActiveError.prototype);
    }
}

/** Type guard for {@link ErasureJobNotActiveError}. */
export const isErasureJobNotActiveError = (error: unknown): error is ErasureJobNotActiveError =>
    error instanceof ErasureJobNotActiveError;
