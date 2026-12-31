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
        const s3ErrorName = fault instanceof Error ? fault.name : 'unknown error';
        const status = statusOf(fault);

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

/** The HTTP status an AWS SDK error carries, when it carries one. Pure. */
function statusOf(fault: unknown): number | undefined {
    const metadata: unknown =
        typeof fault === 'object' && fault !== null && '$metadata' in fault ? fault.$metadata : undefined;

    return typeof metadata === 'object' &&
        metadata !== null &&
        'httpStatusCode' in metadata &&
        typeof metadata.httpStatusCode === 'number'
        ? metadata.httpStatusCode
        : undefined;
}
