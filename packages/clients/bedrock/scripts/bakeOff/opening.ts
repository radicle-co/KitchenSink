/**
 * The judging part opens once. The first run keeps its cut, and each opening of the judging part or the reserve is
 * marked with the four values it was opened for.
 *
 * @pattern Specification
 */
import { z } from 'zod';

import { BakeOffRefusal } from './refusal.js';

const ids = z.array(z.string());
export const cutSchema = z.strictObject({ choosing: ids, judging: ids, planting: ids, reserve: ids, held: ids });
export type Cut = z.infer<typeof cutSchema>;

/** Parts that may take a new or released recipe: nothing is chosen on them. */
const GROWING = ['judging', 'planting', 'reserve', 'held'] as const;
const GROUPS = ['choosing', ...GROWING] as const;

const groupOf = (cut: Cut, id: string) => GROUPS.find((group) => cut[group].includes(id));

/**
 * @throws {BakeOffRefusal} When an id of the first cut moved or is gone, or the choosing part got one. A held id may
 *     be released, and a new one added, to any part but choosing. Pure.
 */
export function assertCutGrew(first: Cut, now: Cut): void {
    for (const group of GROUPS) {
        const moved = first[group].find((id) => {
            const to = groupOf(now, id);

            return group === 'held' ? to === undefined || to === 'choosing' : to !== group;
        });

        if (moved !== undefined) {
            throw new BakeOffRefusal(`the cut moved ${moved}: no id changes its part after the first run`);
        }
    }

    const added = now.choosing.find((id) => groupOf(first, id) !== 'choosing');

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

interface Asked {
    readonly part: Opening['part'];
    readonly values: z.infer<typeof valuesSchema>;
    readonly measured: boolean;
    readonly secondJudgement: boolean;
    readonly day: string;
}

const sameValues = (mark: Opening, values: Asked['values']): boolean =>
    valuesSchema.keyof().options.every((field) => mark[field] === values[field]);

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
    const spoiled = ofPart.some((mark) => !mark.independent);

    if (ofPart.some((mark) => sameValues(mark, values))) {
        return { independent: !spoiled };
    }

    if (ofPart.length > 0 && !secondJudgement) {
        throw new BakeOffRefusal(`the ${part} part was opened for other values; it needs --second-judgement`);
    }

    const independent = ofPart.length === 0;

    return { independent, mark: { ...values, part, day, independent } };
}
