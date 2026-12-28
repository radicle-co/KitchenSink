/**
 * The key one caller of a public read counts against: the address our own outermost proxy saw, with an IPv6 network
 * counted as one. That the cap is enforced over HTTP is `tests/publicReadRateLimit.integration.test.ts`.
 *
 * @module
 */
import { describe, expect, it } from 'vitest';

import { addressTrackerFor } from '../addressThrottler.guard.js';

/** A request as the throttler passes it: the proxy's socket address and the forwarded chain. */
function request(forwardedFor: string | undefined): Record<string, unknown> {
    return { ip: '203.0.113.9', headers: forwardedFor === undefined ? {} : { 'x-forwarded-for': forwardedFor } };
}

describe('addressTrackerFor', () => {
    it('takes the entry our outermost proxy wrote, never one the caller wrote left of it', () => {
        const honest = addressTrackerFor(request('198.51.100.7, 203.0.113.2'), 2, 64);

        expect(honest).toBe('address:198.51.100.7');
        expect(addressTrackerFor(request('192.0.2.1, 198.51.100.7, 203.0.113.2'), 2, 64)).toBe(honest);
    });

    it('takes the last entry behind one proxy', () => {
        expect(addressTrackerFor(request('192.0.2.1, 198.51.100.7'), 1, 64)).toBe('address:198.51.100.7');
    });

    it('takes the socket address on a machine with no proxy, whatever the header says', () => {
        expect(addressTrackerFor(request('198.51.100.7'), 0, 64)).toBe('address:203.0.113.9');
    });

    it('counts one IPv6 network as one address, and another network apart', () => {
        const first = addressTrackerFor(request('2001:db8:1:2::1'), 1, 64);

        expect(addressTrackerFor(request('2001:db8:1:2:ffff::9'), 1, 64)).toBe(first);
        expect(addressTrackerFor(request('2001:db8:1:3::1'), 1, 64)).not.toBe(first);
    });

    it('counts a request with no address at all in one bucket', () => {
        expect(addressTrackerFor({}, 0, 64)).toBe('address:unknown');
    });
});
