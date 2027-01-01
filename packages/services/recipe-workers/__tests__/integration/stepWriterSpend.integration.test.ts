/**
 * The writer's adapter over the REAL gated leg and the REAL Bedrock client. Doubled: the SDK's `send` and the spend
 * counter. It proves what a unit double cannot: a refused reservation sends nothing, and the service's own stop
 * reason reaches the answer.
 */
import { describe, expect, it, vi } from 'vitest';

import { createBedrockConverseClient } from '@kitchensink/bedrock-client';
import { NOVA_LITE_MODEL_ID } from '@kitchensink/recipe-core/spend/spend-arithmetic';

import type { SpendLedger } from '../../src/common/verificationSpend.js';
import { createGatedStepWriter } from '../../src/stepWriting/gatedStepWriter.js';

const PROMPT = { systemPrompt: 'write the steps', userMessage: '<recipe>{}</recipe>' };
const SETTINGS = { temperature: 0.7, maxOutputTokens: 1234 };

function makeWriter(reservation: Awaited<ReturnType<SpendLedger['reserve']>>, stopReason: string) {
    const send = vi.fn().mockResolvedValue({
        output: { message: { role: 'assistant', content: [{ text: 'the written steps' }] } },
        stopReason,
        usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 },
    });
    const write = createGatedStepWriter(
        {
            stage: 'prod',
            deployRegion: 'us-east-1',
            settings: { resolve: () => Promise.resolve({ ceilingMicros: 100_000_000, modelId: NOVA_LITE_MODEL_ID }) },
            ledger: { reserve: () => Promise.resolve(reservation), settle: () => Promise.resolve() },
            bedrock: createBedrockConverseClient(send),
            emit: vi.fn(),
            now: () => new Date('2027-01-01T12:00:00.000Z'),
        },
        NOVA_LITE_MODEL_ID,
        'import-public-rewrite',
        SETTINGS,
    );

    return { write, send };
}

describe('the gated step writer over the real gated leg', () => {
    it('sends nothing once the money is gone', async () => {
        const { write, send } = makeWriter({ kind: 'denied', period: '2027-01' }, 'end_turn');

        await expect(write(PROMPT)).resolves.toStrictEqual({ kind: 'budgetSpent' });
        expect(send).not.toHaveBeenCalled();
    });

    it.each([
        ['end_turn', { kind: 'written', text: 'the written steps' }],
        ['max_tokens', { kind: 'unusable', why: 'stopped-early' }],
    ])('reads the stop reason %s from the service', async (stopReason, expected) => {
        const { write, send } = makeWriter({ kind: 'reserved', reservedMicros: 100 }, stopReason);

        await expect(write(PROMPT)).resolves.toStrictEqual(expected);
        expect(send).toHaveBeenCalledTimes(1);
        expect(send.mock.calls[0]?.[0]).toMatchObject({
            modelId: NOVA_LITE_MODEL_ID,
            inferenceConfig: { temperature: SETTINGS.temperature, maxTokens: SETTINGS.maxOutputTokens },
        });
    });
});
