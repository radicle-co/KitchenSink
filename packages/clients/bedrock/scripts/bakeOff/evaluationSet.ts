/**
 * The private evaluation set, its cut and its ingredient names, read with strict schemas. A held recipe is not in
 * what this returns, so no script behind it can send, pack, show or list one.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { z } from 'zod';

import { sha256Hex } from './digest.js';
import { readJsonFile, readJsonLines } from './privateFolder.js';
import { BakeOffRefusal } from './refusal.js';

export const GROUPS = ['choosing', 'judging', 'planting', 'reserve'] as const;

export const NAMES_FILE = 'names.jsonl';

/** A part of the cut, or the invented recipes, which run beside the choosing part and are counted apart. */
export type SetPart = (typeof GROUPS)[number] | 'written';

/** Every part a run can name; the held recipes are no part. */
export const SET_PARTS: readonly SetPart[] = [...GROUPS, 'written'];

const writtenSchema = z.strictObject({
    id: z.string().min(1),
    sourceKind: z.string(),
    language: z.string(),
    title: z.string(),
    ingredients: z.array(z.string()),
    /** A written recipe may have no step: it never reaches the writer. */
    steps: z.array(z.string().min(1)),
    tags: z.array(z.string()),
    block: z.string(),
    source: z.string(),
    sourceTitle: z.string(),
    servings: z.string().optional(),
    times: z.string().optional(),
});
const recipeSchema = writtenSchema.extend({ steps: z.array(z.string().min(1)).min(1) });

type SetRecipe = z.infer<typeof writtenSchema>;

const ids = z.array(z.string());
export const groupsSchema = z.strictObject({ choosing: ids, judging: ids, planting: ids, reserve: ids, held: ids });
const cutSchema = groupsSchema.extend({ setDigest: z.string() });

const namesSchema = z.strictObject({
    id: z.string(),
    lines: z.array(
        z
            .strictObject({
                line: z.string(),
                /** `null` only for a line that has no name, which the mark then says. */
                name: z.string().min(1).nullable(),
                hasNone: z.literal(true).optional(),
                repaired: z.literal(true).optional(),
            })
            .refine(({ name, hasNone }) => (name === null) === (hasNone === true)),
    ),
});

type NamesEntry = z.infer<typeof namesSchema>;

/** The set as a run sees it. */
export interface EvaluationSet {
    readonly parts: ReadonlyMap<SetPart, readonly SetRecipe[]>;
    readonly heldIds: ReadonlySet<string>;
    readonly digests: { readonly set: string; readonly written: string; readonly cut: string };
}

function digestOf(folder: string, file: string): string {
    return sha256Hex(readFileSync(join(folder, file)));
}

/** Every line of a file of the set, or a refusal that names the first bad one by its number. */
export function everyLine<Schema extends z.ZodType>(
    folder: string,
    file: string,
    schema: Schema,
): readonly z.output<Schema>[] {
    const { rows, unread } = readJsonLines(join(folder, file), schema);
    const bad = unread.at(0);

    if (bad !== undefined) {
        throw new BakeOffRefusal(`${file} line ${String(bad)} does not read`);
    }

    return rows;
}

function requireOnce(all: readonly string[], where: string): void {
    const twice = all.find((id, index) => all.indexOf(id) !== index);

    if (twice !== undefined) {
        throw new BakeOffRefusal(`${where}: ${twice} stands twice`);
    }
}

function readCut(folder: string): z.infer<typeof cutSchema> {
    const cut = readJsonFile(join(folder, 'cut.json'), cutSchema);

    if (cut === undefined) {
        throw new BakeOffRefusal('cut.json does not read');
    }

    return cut;
}

/** Each id of the set stands in exactly one group, and no group holds another id. Pure. */
function requireWholeCut(cut: z.infer<typeof cutSchema>, setIds: ReadonlySet<string>): void {
    const grouped = [...GROUPS, 'held' as const].flatMap((group) => cut[group]);

    requireOnce(grouped, 'cut.json');

    const unknown = grouped.find((id) => !setIds.has(id));
    const left = [...setIds].find((id) => !grouped.includes(id));

    if (unknown !== undefined) {
        throw new BakeOffRefusal(`cut.json: ${unknown} is not in the set`);
    }

    if (left !== undefined) {
        throw new BakeOffRefusal(`cut.json: ${left} stands in no group`);
    }
}

/**
 * @param folder - The private folder.
 * @returns The set without its held recipes.
 * @throws {BakeOffRefusal} When a file does not read or the cut does not fit the set.
 * @sideEffect Reads the folder.
 */
export function loadSet(folder: string): EvaluationSet {
    const recipes = everyLine(folder, 'recipes.jsonl', recipeSchema);
    const written = everyLine(folder, 'written.jsonl', writtenSchema);
    const cut = readCut(folder);
    const digests = {
        set: digestOf(folder, 'recipes.jsonl'),
        written: digestOf(folder, 'written.jsonl'),
        cut: digestOf(folder, 'cut.json'),
    };

    if (cut.setDigest !== digests.set) {
        throw new BakeOffRefusal('cut.json was made for a set with another digest');
    }

    requireOnce(
        [...recipes, ...written].map((recipe) => recipe.id),
        'the set',
    );
    requireWholeCut(cut, new Set(recipes.map((recipe) => recipe.id)));

    const byId = new Map(recipes.map((recipe) => [recipe.id, recipe]));
    const parts = new Map<SetPart, readonly SetRecipe[]>(
        GROUPS.map((group) => [group, cut[group].flatMap((id) => byId.get(id) ?? [])]),
    );

    parts.set(
        'written',
        written.filter((recipe) => recipe.steps.length > 0),
    );

    return { parts, heldIds: new Set(cut.held), digests };
}

/** No mode and no flag opens the held group: only a new cut moves an id out of it. */
function requireNotHeld(set: EvaluationSet, asked: readonly string[]): void {
    const held = asked.find((id) => set.heldIds.has(id));

    if (held !== undefined) {
        throw new BakeOffRefusal(`${held} is held: nobody may read it yet`);
    }
}

/**
 * @param asked - Only these ids, or the whole part.
 * @returns The recipes of one part.
 * @throws {BakeOffRefusal} When an id is held or is not in the part. Pure.
 */
export function recipesFor(set: EvaluationSet, part: SetPart, asked?: readonly string[]): readonly SetRecipe[] {
    requireNotHeld(set, asked ?? []);

    const recipes = set.parts.get(part) ?? [];

    if (asked === undefined) {
        return recipes;
    }

    return asked.map((id) => {
        const recipe = recipes.find((candidate) => candidate.id === id);

        if (recipe === undefined) {
            throw new BakeOffRefusal(`${id} is not in the ${part} part`);
        }

        return recipe;
    });
}

/**
 * @returns The recipe, whichever part it is in.
 * @throws {BakeOffRefusal} When the id is held or is not in the set. Pure.
 */
export function recipeOf(set: EvaluationSet, id: string): SetRecipe {
    requireNotHeld(set, [id]);

    const recipe = [...set.parts.values()].flat().find((candidate) => candidate.id === id);

    if (recipe === undefined) {
        throw new BakeOffRefusal(`${id} is not in the set`);
    }

    return recipe;
}

/**
 * @returns The names by recipe id, and the digest of the file.
 * @throws {BakeOffRefusal} When a line does not read or names a held recipe.
 * @sideEffect Reads the folder.
 */
export function readNames(
    folder: string,
    set: EvaluationSet,
): { readonly byId: ReadonlyMap<string, NamesEntry>; readonly digest: string } {
    const entries = everyLine(folder, NAMES_FILE, namesSchema);
    const all = entries.map((entry) => entry.id);

    requireNotHeld(set, all);
    requireOnce(all, NAMES_FILE);

    return { byId: new Map(entries.map((entry) => [entry.id, entry])), digest: digestOf(folder, NAMES_FILE) };
}
