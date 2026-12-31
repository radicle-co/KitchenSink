/** The settings of every call. The product takes the same ones, or the test measured another writer. */
import type { ConverseRequest } from '../../src/BedrockConverseClient.js';
import { sha256Hex } from './digest.js';

/** What a call is sent with, beside the model and the prompt. */
export interface CallSettings {
    /** Above 0 on purpose: at 0 a second attempt would mostly repeat the first. */
    readonly temperature: number;
    readonly maxOutputTokens: number;
    readonly requestTimeoutMs: number;
    /** Named outright, so that an account setting cannot change the price. Left out for a model that refuses it. */
    readonly serviceTier?: ConverseRequest['serviceTier'];
}

export const CALL_SETTINGS = {
    temperature: 0.3,
    maxOutputTokens: 4096,
    requestTimeoutMs: 60_000,
    serviceTier: 'default',
} as const satisfies CallSettings;

/** @returns The digest that stands in the key of a stored answer. Pure. */
export function settingsDigest(settings: CallSettings): string {
    const { temperature, maxOutputTokens, requestTimeoutMs, serviceTier } = settings;

    return sha256Hex(JSON.stringify([temperature, maxOutputTokens, requestTimeoutMs, serviceTier ?? null]));
}
