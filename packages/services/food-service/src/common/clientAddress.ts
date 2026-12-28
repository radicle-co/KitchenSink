/**
 * Which address a request came from, behind the proxies in front of this service. Every per-address bound reads it
 * here.
 *
 * ⛔ Every proxy APPENDS the address it saw to `X-Forwarded-For`, so only the rightmost entries, one per trusted proxy,
 * are ours; everything to their left is what the client sent. Express's `trust proxy` would compute the same
 * address and is forbidden (`serviceSecurityInvariants` G1), because it would also move `req.ip` under every other
 * reader.
 *
 * @module
 */
import { isDeployedStage, settingFromEnv } from '../config/env.schema.js';

/** The request fields a source key is derived from. */
export interface SourceKeyInput {
    /** The `X-Forwarded-For` header value (comma-separated hops), when present. */
    readonly xForwardedFor: string | undefined;
    /** The connection's remote address (`req.ip` / socket), when known. */
    readonly ip: string | undefined;
}

/**
 * The address the outermost trusted proxy saw: the `X-Forwarded-For` entry `trustedProxyHops` from the right, else the
 * socket address, else `'unknown'`. Pure.
 *
 * With no trusted proxy the header is entirely client-written and is not read. With a chain shorter than the hop count,
 * every entry present was appended by a trusted proxy, so the leftmost one is the furthest address the chain saw
 * (Express's rule for a hop count).
 *
 * @param input - The forwarded-for header + socket address.
 * @param trustedProxyHops - How many proxies of ours append to the header.
 * @returns The source key.
 */
export function clientAddressKey(input: SourceKeyInput, trustedProxyHops: number): string {
    const socket = input.ip !== undefined && input.ip.length > 0 ? input.ip : 'unknown';

    if (trustedProxyHops === 0) {
        return socket;
    }

    const entries = (input.xForwardedFor ?? '')
        .split(',')
        .map((entry) => entry.trim())
        .filter((entry) => entry.length > 0);

    // `noUncheckedIndexedAccess` is off, so an empty list reads as `string` here. The `??` is the real guard.
    return entries[Math.max(0, entries.length - trustedProxyHops)] ?? socket;
}

/**
 * The deployment's trusted hop count (`FOOD_TRUSTED_PROXY_HOPS`). A deployed task may not leave it unset: without it
 * every caller keys on the address of the proxy in front of it, so one caller's requests count against all.
 *
 * @returns The count, or `undefined` on a developer machine that sets none.
 * @throws {Error} naming the variable when it is unset on a deployed stage, or set to a value the schema rejects.
 * @sideEffect Reads `process.env`.
 */
export function trustedProxyHopsFromEnv(): number | undefined {
    const trustedProxyHops = settingFromEnv('FOOD_TRUSTED_PROXY_HOPS');

    if (trustedProxyHops === undefined && isDeployedStage(settingFromEnv('STAGE'))) {
        throw new Error(
            'FOOD_TRUSTED_PROXY_HOPS is unset on a deployed stage. FoodServiceStack sets it from the proxy chain; ' +
                'without it every per-address bound would key every caller on the proxy address.',
        );
    }

    return trustedProxyHops;
}

/** A header as Express gives it (string | string[] | undefined) as one string. Pure. */
export function headerValue(value: string | string[] | undefined): string | undefined {
    return Array.isArray(value) ? value[0] : value;
}
