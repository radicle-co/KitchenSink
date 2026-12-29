/** The writer's answer, read as data. */

/** Why an answer was refused. */
export type StepAnswerRefusal = 'unreadable' | 'outsideList' | 'overCap' | 'badCovers' | 'unsafeText';

/** A readable answer, or the reason it was refused. */
export type StepAnswer =
    | { readonly ok: true; readonly steps: readonly { readonly text: string; readonly covers: readonly number[] }[] }
    | { readonly ok: false; readonly refused: StepAnswerRefusal };

/** Read the writer's answer. Pure. */
export function parseStepAnswer(raw: string, sourceStepCount: number): StepAnswer {
    return { ok: false, refused: raw.length === sourceStepCount ? 'overCap' : 'unreadable' };
}
