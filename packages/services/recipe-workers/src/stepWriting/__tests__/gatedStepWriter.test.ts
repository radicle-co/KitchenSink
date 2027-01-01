/**
 * The writer's adapter: which model ids it takes, what reaches the request and the reservation, and what it says back.
 */
import { describe, expect, it, vi } from 'vitest';

import type { BedrockConverseClient, ConverseOutcome } from '@kitchensink/bedrock-client';
import {
    BEDROCK_MODEL_REGISTRY,
    NOVA_LITE_MODEL_ID,
    NOVA_MICRO_MODEL_ID,
    PASTE_MATCH_REVIEW_CALL_SITE,
    inputTokenBound,
    worstCaseMicros,
} from '@kitchensink/recipe-core/spend/spend-arithmetic';

import { isResidencyRefusedError } from '../../common/residencyRefused.js';
import { SPEND_METRIC_NAME } from '../../common/spendMetrics.js';
import type { SpendLedger } from '../../common/verificationSpend.js';
import { UNWARRANTED_MODEL_ID, UNWARRANTED_REGISTRY } from '../../parsing/__tests__/unwarrantedModel.js';
import type { GatedLlmDeps } from '../../parsing/gatedLlm.js';
import { createGatedStepWriter, isStepWriterModelError } from '../gatedStepWriter.js';

const PROMPT = { systemPrompt: 'write the steps', userMessage: '<recipe>{}</recipe>' };
const SETTINGS = { temperature: 0.7, maxOutputTokens: 1234 };
const CALL_SITE = 'import-public-rewrite';
const USAGE = { inputTokens: 10, outputTokens: 5, totalTokens: 15 };

function makeWorld(
    outcome: ConverseOutcome = { kind: 'answered', text: 'steps', stopReason: 'end_turn', usage: USAGE },
) {
    const reserve = vi.fn<SpendLedger['reserve']>().mockResolvedValue({ kind: 'reserved', reservedMicros: 100 });
    const converse = vi.fn<BedrockConverseClient['converse']>().mockResolvedValue(outcome);
    const emit = vi.fn<GatedLlmDeps['emit']>();
    const deps: GatedLlmDeps = {
        stage: 'prod',
        deployRegion: 'us-east-1',
        // Another model than the one the writer is made for: the writer's own must win.
        settings: {
            resolve: () => Promise.resolve({ ceilingMicros: 100_000_000, modelId: NOVA_MICRO_MODEL_ID }),
        },
        ledger: { reserve, settle: () => Promise.resolve() },
        bedrock: { converse },
        emit,
        now: () => new Date('2027-01-01T12:00:00.000Z'),
    };

    return { deps, reserve, converse, emit };
}

describe('createGatedStepWriter: which models', () => {
    it.each([
        'anthropic.claude-sonnet-4-5-20250929-v1:0',
        'us.anthropic.claude-sonnet-4-5-20250929-v1:0',
        'eu.anthropic.claude-sonnet-4-5-20250929-v1:0',
        'apac.anthropic.claude-sonnet-4-5-20250929-v1:0',
        'global.anthropic.claude-sonnet-4-5-20250929-v1:0',
        'arn:aws:bedrock:us-east-1::foundation-model/anthropic.claude-sonnet-4-5-20250929-v1:0',
        'arn:aws:bedrock:us-east-1:123456789012:inference-profile/us.anthropic.claude-sonnet-4-5-20250929-v1:0',
        'arn:aws:bedrock:us-east-1:123456789012:application-inference-profile/abc123def456',
    ])('refuses %s before any call', (modelId) => {
        let thrown: unknown;

        try {
            createGatedStepWriter(makeWorld().deps, modelId, CALL_SITE, SETTINGS);
        } catch (error) {
            thrown = error;
        }

        expect(isStepWriterModelError(thrown)).toBe(true);
    });

    it('takes a model of another provider', () => {
        expect(() => createGatedStepWriter(makeWorld().deps, NOVA_LITE_MODEL_ID, CALL_SITE, SETTINGS)).not.toThrow();
    });
});

describe('createGatedStepWriter: one call', () => {
    it('hands the prompt, its own model and the given settings to the request and the reservation unchanged', async () => {
        const { deps, reserve, converse, emit } = makeWorld();

        // A caller's wider object: its other fields are live request fields and must not reach the call.
        const settings = { ...SETTINGS, serviceTier: 'priority', cachePrompt: true };

        await expect(
            createGatedStepWriter(deps, NOVA_LITE_MODEL_ID, CALL_SITE, settings)(PROMPT),
        ).resolves.toStrictEqual({
            kind: 'written',
            text: 'steps',
        });

        const request = converse.mock.calls.at(0)?.[0];
        expect(request).toStrictEqual({ ...PROMPT, ...SETTINGS, invocationId: request?.invocationId });
        expect(request?.invocationId).toContain(NOVA_LITE_MODEL_ID);

        const { rate } = BEDROCK_MODEL_REGISTRY[NOVA_LITE_MODEL_ID];
        expect(reserve.mock.calls[0]?.[0].worstMicros).toBe(
            worstCaseMicros(rate, inputTokenBound([PROMPT.systemPrompt, PROMPT.userMessage]), SETTINGS.maxOutputTokens),
        );
        expect(emit).toHaveBeenCalledWith(
            expect.objectContaining({
                name: SPEND_METRIC_NAME,
                dimensions: { CallSite: CALL_SITE },
            }),
        );
    });

    it.each([CALL_SITE, PASTE_MATCH_REVIEW_CALL_SITE] as const)(
        'charges the spend to the call site it was given: %s',
        async (callSite) => {
            const { deps, emit } = makeWorld();

            await createGatedStepWriter(deps, NOVA_LITE_MODEL_ID, callSite, SETTINGS)(PROMPT);

            expect(emit).toHaveBeenCalledWith(
                expect.objectContaining({ name: SPEND_METRIC_NAME, dimensions: { CallSite: callSite } }),
            );
        },
    );

    it('answers budgetSpent without a call when the ceiling refuses the reservation', async () => {
        const { deps, reserve, converse } = makeWorld();
        reserve.mockResolvedValue({ kind: 'denied', period: '2027-01' });

        await expect(
            createGatedStepWriter(deps, NOVA_LITE_MODEL_ID, CALL_SITE, SETTINGS)(PROMPT),
        ).resolves.toStrictEqual({
            kind: 'budgetSpent',
        });
        expect(converse).not.toHaveBeenCalled();
    });

    it.each(['max_tokens', 'stop_sequence', 'content_filtered', 'guardrail_intervened'])(
        'never passes a text as written when the model stopped with %s',
        async (stopReason) => {
            const { deps } = makeWorld({ kind: 'answered', text: 'half a st', stopReason, usage: USAGE });

            await expect(
                createGatedStepWriter(deps, NOVA_LITE_MODEL_ID, CALL_SITE, SETTINGS)(PROMPT),
            ).resolves.toStrictEqual({
                kind: 'unusable',
                why: 'stopped-early',
            });
        },
    );

    it('answers unusable when the response holds no answer', async () => {
        const { deps } = makeWorld({ kind: 'unusable', reason: 'no text', stopReason: 'end_turn', usage: USAGE });

        await expect(
            createGatedStepWriter(deps, NOVA_LITE_MODEL_ID, CALL_SITE, SETTINGS)(PROMPT),
        ).resolves.toStrictEqual({
            kind: 'unusable',
            why: 'no-answer',
        });
    });

    it('lets a residency refusal through, without a call', async () => {
        const { deps, converse } = makeWorld();
        const writer = createGatedStepWriter(
            { ...deps, registry: UNWARRANTED_REGISTRY },
            UNWARRANTED_MODEL_ID,
            CALL_SITE,
            SETTINGS,
        );

        await expect(writer(PROMPT)).rejects.toSatisfy(isResidencyRefusedError);
        expect(converse).not.toHaveBeenCalled();
    });

    it('lets every other error through as it is', async () => {
        const { deps, converse } = makeWorld();
        const failure = new Error('the counter or the transport');
        converse.mockRejectedValue(failure);

        await expect(createGatedStepWriter(deps, NOVA_LITE_MODEL_ID, CALL_SITE, SETTINGS)(PROMPT)).rejects.toBe(
            failure,
        );
    });
});
