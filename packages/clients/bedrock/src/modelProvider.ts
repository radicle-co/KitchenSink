/**
 * Which model ids must never be called: every Anthropic one, and every one that does not say who made it
 * (owner ruling 2026-11-17).
 *
 * The rule looks for the provider's part and not for a list of models or region prefixes, so a new region
 * prefix cannot let an Anthropic model through.
 *
 * @pattern Specification
 */

/** The two ARN forms whose last part is a model id. Every other ARN hides the provider. */
const MODEL_ARN = /^arn:[^:]+:bedrock:[^:]*:[^:]*:(?:foundation-model|inference-profile)\//;

/** `[region.]provider.model`, each part non-empty. */
const NAMES_A_PROVIDER = /^(?:[a-z-]+\.)?[a-z0-9-]+\.[a-z0-9]/;

/**
 * @param modelId - An invocation id, a model id, or an ARN.
 * @returns Whether the id is Anthropic's or names no provider. Pure.
 */
export function isRefusedModelId(modelId: string): boolean {
    const id = modelId.toLowerCase().replace(MODEL_ARN, '');

    return !NAMES_A_PROVIDER.test(id) || id.split('.').includes('anthropic');
}
