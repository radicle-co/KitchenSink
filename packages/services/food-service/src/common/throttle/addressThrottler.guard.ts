/**
 * The throttler for a read that needs no sign-in, so a caller has no principal to count: it counts per address.
 *
 * The address is the one our own outermost proxy saw (`common/clientAddress.ts`), never `req.ip`, which behind the
 * load balancer is one node's address for everybody. An IPv6 network counts as one address, as in the stock guard.
 * It writes no rate-limit header, because the network keeps the answer and serves it to other callers.
 *
 * Bound to a route only through `PublicReadRateLimit()` in `throttle.decorators.ts`.
 *
 * @pattern Template Method — overrides the stock guard's `getTracker`, `handleRequest` and refusal steps
 * @module
 */
import { Injectable, type ExecutionContext } from '@nestjs/common';
import { ThrottlerGuard, normalizeIp, type ThrottlerLimitDetail, type ThrottlerRequest } from '@nestjs/throttler';

import { RequesterLimitReachedError } from '../../foods/foods.errors.js';
import { clientAddressKey, headerValue, trustedProxyHopsFromEnv } from '../clientAddress.js';
import { withoutRateLimitHeaders } from './rateLimitHeaders.js';

/**
 * The key a public read counts against. Pure.
 *
 * @param req - The request, as the throttler passes it.
 * @param trustedProxyHops - How many proxies of ours append to `X-Forwarded-For`.
 * @param ipv6SubnetPrefix - How many bits of an IPv6 address name one caller.
 * @returns `address:<address or network>`, or `address:unknown`.
 */
export function addressTrackerFor(
    req: Readonly<Record<string, unknown>>,
    trustedProxyHops: number,
    ipv6SubnetPrefix: number,
): string {
    const headers = req['headers'];
    const forwardedFor: unknown =
        typeof headers === 'object' && headers !== null ? Reflect.get(headers, 'x-forwarded-for') : undefined;
    const ip = req['ip'];
    const address = clientAddressKey(
        {
            xForwardedFor:
                typeof forwardedFor === 'string' || Array.isArray(forwardedFor) ? headerValue(forwardedFor) : undefined,
            ip: typeof ip === 'string' ? ip : undefined,
        },
        trustedProxyHops,
    );

    return `address:${normalizeIp(address, ipv6SubnetPrefix)}`;
}

/** The throttler guard keyed per address. */
@Injectable()
export class AddressThrottlerGuard extends ThrottlerGuard {
    /** Read when the guard is built, so a deployed task with no hop count fails at boot. */
    private readonly trustedProxyHops = trustedProxyHopsFromEnv() ?? 0;

    /**
     * @param req - The request, as the throttler passes it.
     * @returns The tracker from {@link addressTrackerFor}.
     */
    protected override getTracker(req: Record<string, unknown>): Promise<string> {
        return Promise.resolve(addressTrackerFor(req, this.trustedProxyHops, this.ipv6SubnetPrefix));
    }

    /**
     * Count the request exactly as the stock guard does, with its headers switched off.
     *
     * @param requestProps - The throttler's request, for one named throttler.
     * @returns Whether the request is admitted.
     */
    protected override async handleRequest(requestProps: ThrottlerRequest): Promise<boolean> {
        return super.handleRequest(withoutRateLimitHeaders(requestProps));
    }

    /**
     * Refuse an address over the limit.
     *
     * @param _context - The request's execution context.
     * @param detail - The throttler's record of the refusal; `timeToBlockExpire` is whole seconds, at least 1.
     * @throws {RequesterLimitReachedError} always, carrying the block's remaining seconds.
     */
    protected override throwThrottlingException(
        _context: ExecutionContext,
        detail: ThrottlerLimitDetail,
    ): Promise<void> {
        return Promise.reject(
            new RequesterLimitReachedError(
                detail.timeToBlockExpire,
                'This address reached its per-minute limit on this read',
            ),
        );
    }
}
