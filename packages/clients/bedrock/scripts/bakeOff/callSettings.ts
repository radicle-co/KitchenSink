/** The settings of every call. The product takes the same ones, or the test measured another writer. */
import type { ConverseRequest } from '../../src/BedrockConverseClient.js';
import { sha256Hex } from './digest.js';

/** Fixed, because the transport of a run is built with it: a request cannot ask for another one. */
const REQUEST_TIMEOUT_MS = 60_000;

/** What a call is sent with, beside the model and the prompt. */
export interface CallSettings {
    /** Above 0 on purpose: at 0 a second attempt would mostly repeat the first. */
    readonly temperature: number;
    readonly maxOutputTokens: number;
    readonly requestTimeoutMs: typeof REQUEST_TIMEOUT_MS;
    /** Named outright, so that an account setting cannot change the price. Left out for a model that refuses it. */
    readonly serviceTier?: NonNullable<ConverseRequest['serviceTier']>;
}

export const CALL_SETTINGS = {
    temperature: 0.3,
    maxOutputTokens: 4096,
    requestTimeoutMs: REQUEST_TIMEOUT_MS,
    serviceTier: 'default',
} as const satisfies CallSettings;

/** @returns The digest that stands in the key of a stored answer. Pure. */
export function settingsDigest(settings: CallSettings): string {
    const { temperature, maxOutputTokens, requestTimeoutMs, serviceTier } = settings;

    return sha256Hex(JSON.stringify([temperature, maxOutputTokens, requestTimeoutMs, serviceTier ?? null]));
}
