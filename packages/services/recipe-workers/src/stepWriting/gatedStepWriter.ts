/**
 * The step writer over the gated LLM leg: it takes the finished prompt and gives back the model's text. It builds no
 * prompt and checks no fact. The caller hands in the measured settings and the call site that pays.
 *
 * A text the model did not end by itself is never `written`. Every error but the ceiling's goes on as it is.
 *
 * @pattern Adapter
 */
import { isRefusedModelId, type ConverseRequest } from '@kitchensink/bedrock-client';
import type { SpendCallSite } from '@kitchensink/recipe-core/spend/spend-arithmetic';
import type { StepPrompt } from '@kitchensink/recipe-core/step-writing/step-prompt';

import { isSpendCeilingDeniedError } from '../common/spendCeilingDenied.js';
import { gatedConverse, type GatedLlmDeps } from '../parsing/gatedLlm.js';

/** What one writer call produced. */
type StepWriterAnswer =
    | { readonly kind: 'written'; readonly text: string }
    | { readonly kind: 'budgetSpent' }
    | { readonly kind: 'unusable'; readonly why: 'no-answer' | 'stopped-early' };

/** A writer model that must never be called (`isRefusedModelId`). */
export class StepWriterModelError extends Error {
    public constructor(modelId: string) {
        super(`the step writer refuses the model '${modelId}'`);
        this.name = 'StepWriterModelError';
        Object.setPrototypeOf(this, StepWriterModelError.prototype);
    }
}

/** Whether `error` is a {@link StepWriterModelError}. Pure. */
export function isStepWriterModelError(error: unknown): error is StepWriterModelError {
    return error instanceof StepWriterModelError;
}

/**
 * @param deps - The gated leg's collaborators.
 * @param modelId - The writer's model. It wins over the model the leg's settings name.
 * @param callSite - The claimant the spend is attributed to.
 * @param settings - The temperature and the answer's token limit of each call.
 * @returns The writer.
 * @throws {StepWriterModelError} When the model is refused, before any call.
 */
export function createGatedStepWriter(
    deps: GatedLlmDeps,
    modelId: string,
    callSite: SpendCallSite,
    settings: {
        readonly temperature: NonNullable<ConverseRequest['temperature']>;
        readonly maxOutputTokens: ConverseRequest['maxOutputTokens'];
    },
): (prompt: StepPrompt) => Promise<StepWriterAnswer> {
    if (isRefusedModelId(modelId)) {
        throw new StepWriterModelError(modelId);
    }

    /** @sideEffect Reserves, calls the model and settles. */
    return async (prompt) => {
        let outcome;

        try {
            outcome = await gatedConverse(deps, {
                callSite,
                modelId,
                // Field by field: whatever else a caller's object carries must not change the call.
                request: {
                    systemPrompt: prompt.systemPrompt,
                    userMessage: prompt.userMessage,
                    temperature: settings.temperature,
                    maxOutputTokens: settings.maxOutputTokens,
                },
            });
        } catch (error) {
            if (isSpendCeilingDeniedError(error)) {
                return { kind: 'budgetSpent' };
            }

            throw error;
        }

        if (outcome.kind !== 'answered') {
            return { kind: 'unusable', why: 'no-answer' };
        }

        return outcome.stopReason === 'end_turn'
            ? { kind: 'written', text: outcome.text }
            : { kind: 'unusable', why: 'stopped-early' };
    };
}
