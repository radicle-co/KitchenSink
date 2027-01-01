/**
 * The one call that turns a recipe's steps into written steps.
 *
 * @pattern Pipeline
 */
import type { FactKind } from './factCheck.js';
import type { FactsSheet, TimeReader } from './factsSheet.js';
import type { AnswerRefusal, WrittenStep } from './stepAnswer.js';
import type { StepPrompt } from './stepPrompt.js';

/** Why a readable answer was refused. */
type CheckRefusal =
    | { readonly category: 'facts'; readonly missing: readonly FactKind[]; readonly added: readonly FactKind[] }
    | { readonly category: 'stepCount' }
    | { readonly category: 'wording' };

/** What one call gave. Only `ok` holds steps. */
export type RewriteOutcome =
    | { readonly kind: 'ok'; readonly steps: readonly WrittenStep[] }
    | { readonly kind: 'checkRefused'; readonly refusal: CheckRefusal }
    | { readonly kind: 'unreadable'; readonly refused: AnswerRefusal };

/** What one call needs. */
interface RewriteInput {
    readonly sheet: FactsSheet;
    readonly sourceSteps: readonly string[];
    readonly readTimes: TimeReader;
    readonly writer: (prompt: StepPrompt) => Promise<string>;
    readonly wording: (resultSteps: readonly string[]) => 'passes' | 'tooSimilar';
}

/** Not built yet. */
export function rewriteSteps(_input: RewriteInput): Promise<RewriteOutcome> {
    return Promise.reject(new Error('not built'));
}
