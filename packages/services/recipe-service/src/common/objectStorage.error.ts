import { refusedCallFacts } from '@kitchensink/observability-scrubbers';

/**
 * The failure the object-store adapters report for a refusal they do not read as an answer.
 *
 * The store's own text can name the object, and a failure is logged and reported whole, so this error holds the
 * operation, the store's error name and the HTTP status: no text of the store, no address and no `cause`.
 *
 * DESIGN PATTERN: the repo's custom-error convention.
 */
export class ObjectStorageError extends Error {
    public readonly operation: string;
    public readonly s3ErrorName: string;
    public readonly status: number | undefined;

    /**
     * @param operation - The S3 operation that was refused.
     * @param fault - What the client threw.
     */
    public constructor(operation: string, fault: unknown) {
        const { code: s3ErrorName, status } = refusedCallFacts(fault);

        super(`S3 ${operation} failed: ${s3ErrorName} (${String(status ?? 'no status')})`);
        this.name = 'ObjectStorageError';
        this.operation = operation;
        this.s3ErrorName = s3ErrorName;
        this.status = status;
        Object.setPrototypeOf(this, ObjectStorageError.prototype);
    }
}

/** Type guard for {@link ObjectStorageError} instances. */
export function isObjectStorageError(value: unknown): value is ObjectStorageError {
    return value instanceof ObjectStorageError;
}
