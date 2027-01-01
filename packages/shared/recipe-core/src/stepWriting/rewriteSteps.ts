/**
 * The one call that turns a recipe's steps into written steps: build the prompt, ask the writer once, read its answer,
 * check its language, hold its facts against the source, then compare the wording. Nothing is repaired or asked again:
 * a retry is the caller's.
 *
 * The writer is paid before the wording check runs, so a caller whose wording check needs a key reads the fingerprint
 * key and compares its version before it calls. Else each retry of a broken key buys one more answer.
 *
 * No consumer of this function reaches a user before T075 (the wording check with its thresholds, and the limits on
 * sentences and length).
 *
 * @pattern Pipeline
 */
import { hasStepText } from '../stepText.js';
import { factCheck, type FactKind } from './factCheck.js';
import type { FactsSheet, TimeReader } from './factsSheet.js';
import { checkAnswerLanguage, type LanguageDetector } from './languageVote.js';
import { parseStepAnswer, type AnswerRefusal, type WrittenStep } from './stepAnswer.js';
import { buildStepPrompt, type StepPrompt } from './stepPrompt.js';

/** Why a readable answer was refused. */
type CheckRefusal =
    | { readonly category: 'facts'; readonly missing: readonly FactKind[]; readonly added: readonly FactKind[] }
    | { readonly category: 'stepCount' }
    | { readonly category: 'wording' };

/** What one call gave. Only `ok` holds steps. */
export type RewriteOutcome =
    | { readonly kind: 'ok'; readonly steps: readonly WrittenStep[] }
    | { readonly kind: 'checkRefused'; readonly refusal: CheckRefusal }
    | { readonly kind: 'unreadable'; readonly refused: AnswerRefusal | 'wrongLanguage' };

/** What one call needs. */
interface RewriteInput {
    /** The sheet of `sourceSteps`. */
    readonly sheet: FactsSheet;
    /** The source's steps with text, as `hasStepText` has them. */
    readonly sourceSteps: readonly string[];
    /** The time reader that built `sheet`. */
    readonly readTimes: TimeReader;
    /** One call of the model. An answer cut off by its limit is read as `unreadable`. */
    readonly writer: (prompt: StepPrompt) => Promise<string>;
    /** Whether the written texts stand far enough from the source. It throws when it cannot measure. */
    readonly wording: (resultSteps: readonly string[]) => 'passes' | 'tooSimilar';
    /** Reads the language of the written sentences. It must list the sheet's language. */
    readonly detector: LanguageDetector;
}

/** The order in which a refusal names the kinds. */
const KIND_ORDER: Readonly<Record<FactKind, number>> = { amount: 0, temperature: 1, time: 2, ingredient: 3 };

/** Each kind of `facts` once, in {@link KIND_ORDER}. Pure. */
function kindsOf(facts: readonly { readonly kind: FactKind }[]): FactKind[] {
    return [...new Set(facts.map(({ kind }) => kind))].sort((a, b) => KIND_ORDER[a] - KIND_ORDER[b]);
}

const refused = (refusal: CheckRefusal): RewriteOutcome => ({ kind: 'checkRefused', refusal });

/**
 * Write the steps of one recipe.
 *
 * @returns `ok` with the writer's steps exactly as it wrote them, or why its answer was refused.
 * @throws {RangeError} When there is no source step, one has no text, the detector does not list the sheet's language,
 *     or the sheet is not the sheet of the steps as `readTimes` reads them.
 * @throws {StepPromptTooLargeError} When the recipe is over the prompt's limit.
 * @throws What `writer`, `readTimes`, `wording` or `detector` throws, unchanged.
 * @sideEffect Calls `writer` once, which calls a model.
 */
export async function rewriteSteps({
    sheet,
    sourceSteps,
    readTimes,
    writer,
    wording,
    detector,
}: RewriteInput): Promise<RewriteOutcome> {
    if (sourceSteps.length === 0 || !sourceSteps.every(hasStepText)) {
        throw new RangeError('rewriteSteps takes at least one source step, and each must have text');
    }

    // Before the writer is paid: the check would refuse each honest answer.
    if (!detector.languages.has(sheet.language)) {
        throw new RangeError('the detector does not know the language of the sheet');
    }

    const prompt = buildStepPrompt(sheet, sourceSteps);

    // Before the writer is paid: against another sheet, each honest answer is refused, or a wrong one passes.
    if (factCheck(sheet, sourceSteps, readTimes).kind === 'differs') {
        throw new RangeError('the sheet is not the sheet of the source steps');
    }

    const answer = parseStepAnswer(await writer(prompt), sourceSteps.length);

    if (!answer.ok) {
        return { kind: 'unreadable', refused: answer.refused };
    }

    const texts = answer.steps.map(({ text }) => text);
    const { ingredientNames, language } = sheet;

    // Before the facts: an answer in another language can lose names too, and the category would say `facts`.
    if (checkAnswerLanguage({ steps: texts, ingredientNames, language }, detector) === 'wrongLanguage') {
        return { kind: 'unreadable', refused: 'wrongLanguage' };
    }

    const facts = factCheck(sheet, texts, readTimes);

    if (facts.kind === 'differs') {
        return refused({ category: 'facts', missing: kindsOf(facts.missing), added: kindsOf(facts.added) });
    }

    if (!facts.stepCountInRange) {
        return refused({ category: 'stepCount' });
    }

    // Only `passes` passes.
    return wording(texts) === 'passes' ? { kind: 'ok', steps: answer.steps } : refused({ category: 'wording' });
}
