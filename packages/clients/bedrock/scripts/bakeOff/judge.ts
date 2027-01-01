/**
 * One kept answer held against its source: the product's engine, then the limits. Writing asks it whether to try
 * again; counting asks it what the model did.
 *
 * @pattern Pipeline
 */
import { digitTimesOf } from '@kitchensink/recipe-core/step-writing/digit-times';
import type { FactKind } from '@kitchensink/recipe-core/step-writing/fact-check';
import { buildFactsSheet, type FactsSheet } from '@kitchensink/recipe-core/step-writing/facts-sheet';
import { parseOutputLanguage, type OutputLanguage } from '@kitchensink/recipe-core/step-writing/output-language';
import { rewriteSteps, type RewriteOutcome } from '@kitchensink/recipe-core/step-writing/rewrite-steps';
import { parseStepAnswer } from '@kitchensink/recipe-core/step-writing/step-answer';
import {
    buildStepPrompt,
    isStepPromptTooLargeError,
    type StepPrompt,
} from '@kitchensink/recipe-core/step-writing/step-prompt';
import { sentenceDetector } from '@kitchensink/recipe-core/step-writing/sentence-detector';
import { hasStepText } from '@kitchensink/recipe-core/step-text';
import type { KeyedHasher } from '@kitchensink/wording-fingerprint/word-shingles';

import type { Attempt } from './answerStore.js';
import { isOver, lengthRatiosOf, nearnessOf, type LengthRatios, type Limits, type Nearness } from './limits.js';

/** A recipe as it is sent and checked. */
export interface PreparedRecipe {
    readonly language: OutputLanguage;
    readonly sourceSteps: readonly string[];
    readonly sheet: FactsSheet;
    readonly prompt: StepPrompt;
}

/**
 * @returns The recipe ready to send, or why it cannot be: its language, or a size over the prompt's limit. Nothing
 *     is paid for either. Pure.
 */
export function prepareRecipe(
    recipe: { readonly language: string; readonly steps: readonly string[] },
    ingredientNames: readonly string[],
):
    | { readonly kind: 'ready'; readonly recipe: PreparedRecipe }
    | { readonly kind: 'unusable'; readonly why: 'language' | 'tooLarge' } {
    const language = parseOutputLanguage(recipe.language);

    // The engine throws for a language the detector does not list, which here would be after the answers were paid.
    if (language === undefined || !sentenceDetector.languages.has(language)) {
        return { kind: 'unusable', why: 'language' };
    }

    const sourceSteps = recipe.steps.filter(hasStepText);
    const sheet = buildFactsSheet({ language, ingredientNames, steps: sourceSteps }, digitTimesOf);

    try {
        const prompt = buildStepPrompt(sheet, sourceSteps);

        return { kind: 'ready', recipe: { language, sourceSteps, sheet, prompt } };
    } catch (error) {
        if (isStepPromptTooLargeError(error)) {
            return { kind: 'unusable', why: 'tooLarge' };
        }

        throw error;
    }
}

/** `unmeasured`: a text too short for a measure that a limit needs. It is never shown. */
type Verdict = 'shown' | 'unreadable' | 'facts' | 'stepCount' | 'wording' | 'unmeasured' | 'length';

/** What came of one answer. The steps are recipe text: they are never printed. */
export interface Judged extends Nearness, LengthRatios {
    readonly verdict: Verdict;
    /** Empty when the answer could not be read. */
    readonly steps: readonly string[];
    readonly missing: readonly FactKind[];
    readonly added: readonly FactKind[];
}

const within = (ratio: number | undefined, limit: { least: number; most: number }): boolean =>
    ratio !== undefined && ratio >= limit.least && ratio <= limit.most;

/** Why the limits refuse a readable text with its facts kept, or `undefined`. Pure. */
function refusedBy(
    near: Nearness,
    ratios: LengthRatios,
    limits: Limits,
): 'wording' | 'unmeasured' | 'length' | undefined {
    if (isOver(near, limits)) {
        return 'wording';
    }

    const lengths = [
        { ratio: ratios.sentences, limit: limits.sentences },
        { ratio: ratios.characters, limit: limits.characters },
    ].filter((entry) => entry.limit !== undefined);

    if (near.whole === undefined || lengths.some(({ ratio }) => ratio === undefined)) {
        return 'unmeasured';
    }

    return lengths.every(({ ratio, limit }) => limit === undefined || within(ratio, limit)) ? undefined : 'length';
}

function verdictOf(outcome: RewriteOutcome, limited: ReturnType<typeof refusedBy>): Verdict {
    if (outcome.kind === 'unreadable') {
        return 'unreadable';
    }

    if (outcome.kind === 'ok') {
        return 'shown';
    }

    return outcome.refusal.category === 'wording' ? (limited ?? 'wording') : outcome.refusal.category;
}

/** @returns The verdict and the measures of one kept answer. Pure when `hasher` is. */
export async function judgeAnswer(
    recipe: PreparedRecipe,
    answer: Attempt['answer'],
    limits: Limits,
    hasher: KeyedHasher,
): Promise<Judged> {
    const { sheet, sourceSteps, language } = recipe;
    const raw = answer.kind === 'text' ? answer.text : '';
    const parsed = parseStepAnswer(raw, sourceSteps.length);
    const steps = parsed.ok ? parsed.steps.map((step) => step.text) : [];
    const nearness = nearnessOf(steps, sourceSteps, limits.size, hasher);
    const ratios = lengthRatiosOf(steps, sourceSteps, language);
    const limited = refusedBy(nearness, ratios, limits);
    const outcome = await rewriteSteps({
        sheet,
        sourceSteps,
        readTimes: digitTimesOf,
        writer: () => Promise.resolve(raw),
        wording: () => (limited === undefined ? 'passes' : 'tooSimilar'),
        detector: sentenceDetector,
    });
    const facts = outcome.kind === 'checkRefused' && outcome.refusal.category === 'facts' ? outcome.refusal : undefined;

    return {
        ...nearness,
        ...ratios,
        verdict: verdictOf(outcome, limited),
        steps,
        missing: facts?.missing ?? [],
        added: facts?.added ?? [],
    };
}
