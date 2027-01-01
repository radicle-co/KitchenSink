/**
 * How a worker reports a refused S3 call: S3's own text can name the object, and a failed record is logged whole.
 */

import { refusedCallFacts } from '@kitchensink/observability-scrubbers';

/**
 * Await an S3 call, and turn a refusal into an error that holds none of S3's text and no `cause`. The new error keeps
 * the S3 code as its `name`, so a caller can still tell one refusal from another.
 *
 * @param call - The pending S3 call.
 * @param failure - Builds the error from the code and the HTTP status; its text must name no object.
 * @returns What the call answered.
 * @sideEffect Awaits an S3 request.
 */
export const withoutS3Text = <T>(
    call: Promise<T>,
    failure: (code: string, status: number | undefined) => Error,
): Promise<T> =>
    call.catch((error: unknown) => {
        const { code, status } = refusedCallFacts(error);

        throw Object.assign(failure(code, status), { name: code });
    });
