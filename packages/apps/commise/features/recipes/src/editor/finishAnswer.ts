/**
 * @module @commise/features-recipes — what the answer to a Publish or Save changes left for the cook to see, which is
 * when an open Preview must close (build spec §7.8). Pure.
 *
 * @pattern Policy — the facts an answer can raise, compared between two renders
 */
import type { UseRecipeEditorResult } from '../hooks/useRecipeEditor.js';

/** What the editor shows after an answer. A fact that is not standing is `undefined`. */
export interface FinishAnswer {
    /** The editor handed off, or a conflict is open. */
    readonly status: 'done' | 'conflict' | undefined;
    readonly publishBlocked: UseRecipeEditorResult['publishBlocked'];
    readonly statementAsk: true | undefined;
    /** Counted, so the same food refused twice is two answers. */
    readonly privateFoodRefusals: number | undefined;
    /** The fields the last gate refused. Each refusal is a new set, so the same field refused twice is two answers. */
    readonly refusedFields: UseRecipeEditorResult['refusedFields'] | undefined;
    /** Whether a write waits for the cook's Try again. A background draft save that parks counts too: its alert is new. */
    readonly parked: true | undefined;
}

/**
 * The answer standing in the editor now. Pure.
 *
 * @param editor - The editor's result.
 * @returns The facts, each `undefined` while it does not stand.
 */
export function finishAnswerOf(
    editor: Pick<
        UseRecipeEditorResult,
        'state' | 'publishBlocked' | 'statementAsk' | 'privateFoodRefusal' | 'refusedFields' | 'parked'
    >,
): FinishAnswer {
    const { status } = editor.state;

    return {
        status: status === 'done' || status === 'conflict' ? status : undefined,
        publishBlocked: editor.publishBlocked,
        statementAsk: editor.statementAsk ? true : undefined,
        privateFoodRefusals: editor.privateFoodRefusal?.count,
        refusedFields: editor.refusedFields.size === 0 ? undefined : editor.refusedFields,
        parked: editor.parked === undefined ? undefined : true,
    };
}

const FACTS = [
    'status',
    'publishBlocked',
    'statementAsk',
    'privateFoodRefusals',
    'refusedFields',
    'parked',
] as const satisfies readonly (keyof FinishAnswer)[];

/** Whether two answers are the same, fact by fact. Pure. */
export function sameFinishAnswer(a: FinishAnswer, b: FinishAnswer): boolean {
    return FACTS.every((fact) => a[fact] === b[fact]);
}

/**
 * Whether `now` shows the cook something `before` did not. A fact that only went away raises nothing. Pure.
 *
 * @param now - The answer standing now.
 * @param before - The answer that stood at the last render.
 * @returns `true` when a fact was raised.
 */
export function raisesSomething(now: FinishAnswer, before: FinishAnswer): boolean {
    return FACTS.some((fact) => now[fact] !== undefined && now[fact] !== before[fact]);
}
