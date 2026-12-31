/**
 * The times of the public-version queue, and the relations they must keep.
 */
import { describe, expect, it } from 'vitest';

import { PUBLIC_VERSION_DELIVERY } from '../jobDelivery.js';

const { handlerSeconds, visibilityTimeoutSeconds, writingSeconds, leaseSeconds } = PUBLIC_VERSION_DELIVERY;

describe('PUBLIC_VERSION_DELIVERY', () => {
    it('is 180 s of handler, 200 s of visibility, 60 s of writing and a lease of 90 s', () => {
        expect(PUBLIC_VERSION_DELIVERY).toStrictEqual({
            handlerSeconds: 180,
            visibilityTimeoutSeconds: 200,
            writingSeconds: 60,
            leaseSeconds: 90,
        });
    });

    it('gives one writing less than the lease', () => {
        expect(writingSeconds).toBeLessThan(leaseSeconds);
    });

    it('lets the next delivery claim the latest second attempt: its lease is over by then', () => {
        // A second attempt starts only while a lease of the handler's time is left, so it is claimed at 90 s at the latest.
        const latestClaim = 90;

        expect(latestClaim + leaseSeconds + 20).toBeLessThanOrEqual(visibilityTimeoutSeconds);
    });

    it('keeps the message hidden while the handler may still run', () => {
        expect(handlerSeconds).toBeLessThanOrEqual(visibilityTimeoutSeconds);
    });

    it('cannot be changed at run time', () => {
        expect(Object.isFrozen(PUBLIC_VERSION_DELIVERY)).toBe(true);
    });
});
