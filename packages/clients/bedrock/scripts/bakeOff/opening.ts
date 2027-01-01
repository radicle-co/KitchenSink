/**
 * The judging part opens once. Each run keeps its cut, and each opening of the judging part or the reserve is
 * marked with the four values it was opened for.
 *
 * @pattern Specification
 */
import { z } from 'zod';

import { GROUPS, groupsSchema } from './evaluationSet.js';
import { BakeOffRefusal } from './refusal.js';

export type Cut = z.infer<typeof groupsSchema>;

/** Every group but the choosing part may take a new or released recipe: nothing is chosen on them. */
const CUT_GROUPS = [...GROUPS, 'held'] as const;

const groupOf = (cut: Cut, id: string) => CUT_GROUPS.find((group) => cut[group].includes(id));

/**
 * @throws {BakeOffRefusal} When an id of the last cut moved or is gone, or the choosing part got one. A held id may
 *     be released, and a new one added, to any part but choosing. Pure.
 */
export function assertCutGrew(last: Cut, now: Cut): void {
    for (const group of CUT_GROUPS) {
        const moved = last[group].find((id) => {
            const to = groupOf(now, id);

            return group === 'held' ? to === undefined || to === 'choosing' : to !== group;
        });

        if (moved !== undefined) {
            throw new BakeOffRefusal(`the cut moved ${moved}: no id changes its part after a run`);
        }
    }

    const added = now.choosing.find((id) => groupOf(last, id) !== 'choosing');

    if (added !== undefined) {
        throw new BakeOffRefusal(`the cut added ${added} to the choosing part`);
    }
}

const valuesSchema = z.strictObject({
    model: z.string(),
    templateDigest: z.string(),
    settingsDigest: z.string(),
    limitsDigest: z.string(),
});

export const openingSchema = valuesSchema.extend({
    part: z.enum(['judging', 'reserve']),
    day: z.string(),
    /** False once the part was opened again for other values. */
    independent: z.boolean(),
});

export type Opening = z.infer<typeof openingSchema>;

export type OpeningValues = z.infer<typeof valuesSchema>;

interface Asked {
    readonly part: Opening['part'];
    readonly values: z.infer<typeof valuesSchema>;
    readonly measured: boolean;
    readonly secondJudgement: boolean;
    readonly day: string;
}

const sameValues = (mark: Opening, values: Asked['values']): boolean =>
    valuesSchema.keyof().options.every((field) => mark[field] === values[field]);

/** @returns Whether the part was opened for these values and for no others since. Pure. */
export function isIndependent(marks: readonly Opening[], part: Opening['part'], values: OpeningValues): boolean {
    const ofPart = marks.filter((mark) => mark.part === part);

    return ofPart.some((mark) => sameValues(mark, values)) && ofPart.every((mark) => mark.independent);
}

/**
 * @param marks - Every opening so far.
 * @returns Whether the counts of this part are still independent, and the mark to write when this is a new opening.
 * @throws {BakeOffRefusal} When the limits are not measured, or other values ask without the second judgement. Pure.
 */
export function openingOf(
    marks: readonly Opening[],
    { part, values, measured, secondJudgement, day }: Asked,
): { readonly independent: boolean; readonly mark?: Opening } {
    if (!measured) {
        throw new BakeOffRefusal(`the ${part} part stays closed until the limits are measured`);
    }

    const ofPart = marks.filter((mark) => mark.part === part);

    if (ofPart.some((mark) => sameValues(mark, values))) {
        return { independent: isIndependent(marks, part, values) };
    }

    if (ofPart.length > 0 && !secondJudgement) {
        throw new BakeOffRefusal(`the ${part} part was opened for other values; it needs --second-judgement`);
    }

    const independent = ofPart.length === 0;

    return { independent, mark: { ...values, part, day, independent } };
}
