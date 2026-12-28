/**
 * A throttler request with its rate-limit headers off, for a route whose `200` is cached at the edge and served to
 * every caller (ADR-0020): one caller's counter would reach the rest. A refusal still carries `Retry-After`, which
 * `ApiExceptionFilter` derives from the refusing error.
 *
 * @module
 */
import type { ThrottlerRequest } from '@nestjs/throttler';

/** The same request, counted as before, that writes no `X-RateLimit-*` header. Pure. */
export function withoutRateLimitHeaders(requestProps: ThrottlerRequest): ThrottlerRequest {
    return { ...requestProps, throttler: { ...requestProps.throttler, setHeaders: false } };
}
