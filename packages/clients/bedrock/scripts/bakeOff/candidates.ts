/**
 * The models under test.
 *
 * They do NOT go into `BEDROCK_MODEL_REGISTRY`: membership there is the permission for production, and the
 * role's rights are made from it. The two that are registered already are read from it, id and price.
 */
import {
    BEDROCK_MODEL_REGISTRY,
    NOVA_2_LITE_MODEL_ID,
    NOVA_PRO_MODEL_ID,
    type ModelRate,
} from '@kitchensink/recipe-core/spend/spend-arithmetic';

/** One model of the test: the id Bedrock is called with, and its list price. */
export interface Candidate {
    readonly invocationId: string;
    readonly rate: ModelRate;
}

function registered(modelId: string): Candidate {
    const { invocation, rate } = BEDROCK_MODEL_REGISTRY[modelId];

    return { invocationId: invocation.invocationId, rate };
}

/**
 * A price from the public AWS price list for us-east-1, published 2026-12-29, standard tier, in micro-dollars for a
 * million tokens. The list has no cache price for these models, so both cache fields take the input price.
 */
function listed(invocationId: string, inputMicros: number, outputMicros: number): Candidate {
    return {
        invocationId,
        rate: {
            inputMicrosPerMillionTokens: inputMicros,
            outputMicrosPerMillionTokens: outputMicros,
            cacheReadMicrosPerMillionTokens: inputMicros,
            cacheWriteMicrosPerMillionTokens: inputMicros,
            effectiveDate: '2026-12-29',
            priceVerified: true,
        },
    };
}

export const CANDIDATES: readonly Candidate[] = [
    registered(NOVA_2_LITE_MODEL_ID),
    registered(NOVA_PRO_MODEL_ID),
    listed('us.meta.llama3-3-70b-instruct-v1:0', 720_000, 720_000),
    listed('us.meta.llama4-maverick-17b-instruct-v1:0', 240_000, 970_000),
    listed('mistral.mistral-large-3-675b-instruct', 500_000, 1_500_000),
    listed('openai.gpt-oss-120b-1:0', 150_000, 600_000),
];
