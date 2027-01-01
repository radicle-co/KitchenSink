import { describe, expect, it } from 'vitest';

import { BEDROCK_MODEL_REGISTRY } from '@kitchensink/recipe-core/spend/spend-arithmetic';

import { isRefusedModelId } from '../../../src/modelProvider.js';
import { CANDIDATES } from '../candidates.js';
import { CALL_SETTINGS, settingsDigest } from '../callSettings.js';

describe('CANDIDATES', () => {
    it('are four models, none of them Anthropic', () => {
        expect(CANDIDATES).toHaveLength(4);
        expect(CANDIDATES.filter((candidate) => isRefusedModelId(candidate.invocationId))).toEqual([]);
    });

    it('calls the two registered models under the address production may call', () => {
        const ids = CANDIDATES.map((candidate) => candidate.invocationId);

        expect(ids).toContain(BEDROCK_MODEL_REGISTRY['amazon.nova-2-lite-v1:0'].invocation.invocationId);
        expect(ids).toContain('amazon.nova-pro-v1:0');
    });

    it('charges the input price for both cache fields where no cache price is listed', () => {
        const mistral = CANDIDATES.find((candidate) => candidate.invocationId.includes('mistral-large'));

        expect(mistral?.rate).toMatchObject({
            inputMicrosPerMillionTokens: 500_000,
            cacheReadMicrosPerMillionTokens: 500_000,
            cacheWriteMicrosPerMillionTokens: 500_000,
        });
    });

    it('holds no Llama model', () => {
        expect(CANDIDATES.filter((candidate) => candidate.invocationId.includes('llama'))).toEqual([]);
    });

    it.each([
        { field: 'temperature', change: { temperature: 0.4 } },
        { field: 'maxOutputTokens', change: { maxOutputTokens: 1 } },
        { field: 'serviceTier', change: { serviceTier: 'flex' as const } },
    ])('gives settings with another $field another digest', ({ change }) => {
        expect(settingsDigest({ ...CALL_SETTINGS, ...change })).not.toBe(settingsDigest(CALL_SETTINGS));
    });

    it('gives settings with another deadline another digest', () => {
        const other = Object.assign({ ...CALL_SETTINGS }, { requestTimeoutMs: 1 });

        expect(settingsDigest(other)).not.toBe(settingsDigest(CALL_SETTINGS));
    });

    it('gives settings without the service tier another digest', () => {
        const { serviceTier, ...without } = CALL_SETTINGS;

        expect(serviceTier).toBe('default');
        expect(settingsDigest(without)).not.toBe(settingsDigest(CALL_SETTINGS));
    });
});
