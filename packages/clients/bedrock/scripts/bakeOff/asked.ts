/**
 * What is asked of a model for one recipe, the same for writing and for counting: the settings the test call found,
 * the prompt, and so the key under which an answer is stored.
 */
import { join } from 'node:path';

import { z } from 'zod';

import { storedAttempt, type PaidRequest } from './paidCall.js';
import type { AnswerStore, Attempt } from './answerStore.js';
import { CALL_SETTINGS, type CallSettings } from './callSettings.js';
import { CANDIDATES, type Candidate } from './candidates.js';
import { sha256Hex } from './digest.js';
import { readNames, recipesFor, type EvaluationSet, type SetPart } from './evaluationSet.js';
import { prepareRecipe, type PreparedRecipe } from './judge.js';
import { ATTEMPTS } from './count.js';
import { limitsSchema, type Limits } from './limits.js';
import { optionalJson, readJsonLines } from './privateFolder.js';
import { BakeOffRefusal } from './refusal.js';

export const PROBES_FILE = 'probes.jsonl';
export const OPENINGS_FILE = 'openings.jsonl';
export const LIMITS_FILE = 'limits.json';

export const probeSchema = z.strictObject({
    model: z.string(),
    /** Whether the model answered in a form that reads. */
    usable: z.boolean(),
    /** False for a model that refused the service tier and is called without it. */
    serviceTier: z.boolean(),
});

type Probe = z.infer<typeof probeSchema>;

/** @returns The settings a probed model is called with. Pure. */
export function settingsFor({ serviceTier }: Pick<Probe, 'serviceTier'>): CallSettings {
    if (serviceTier) {
        return CALL_SETTINGS;
    }

    const { serviceTier: _left, ...rest } = CALL_SETTINGS;

    return rest;
}

export function candidateOf(model: string): Candidate {
    const candidate = CANDIDATES.find((entry) => entry.invocationId === model);

    if (candidate === undefined) {
        throw new BakeOffRefusal(`${model} is not a model of the test`);
    }

    return candidate;
}

/** @returns The last line of each model. @sideEffect Reads the folder. */
export function readProbes(folder: string): ReadonlyMap<string, Probe> {
    const { rows } = readJsonLines(join(folder, PROBES_FILE), probeSchema);

    return new Map(rows.map((row) => [row.model, row]));
}

/** @returns The limits file, or `undefined` when there is none yet. @sideEffect Reads the folder. */
export const readLimits = (folder: string): Limits | undefined =>
    optionalJson(join(folder, LIMITS_FILE), limitsSchema, LIMITS_FILE);

/** @returns The digest of the limits, the run size among them. Pure. */
export const limitsDigest = (limits: Limits): string => sha256Hex(JSON.stringify(limits));

/** @returns What each model with a usable test call is asked with. @sideEffect Reads the folder. */
export const askingsOf = (folder: string, digests: Attempt['digests']): Asking[] =>
    [...readProbes(folder).values()]
        .filter((probe) => probe.usable)
        .map((probe) => ({ model: probe.model, settings: settingsFor(probe), digests }));

/** One recipe of a part: prepared, or why it cannot be sent. */
export interface AskedRecipe {
    readonly id: string;
    readonly groups: readonly string[];
    readonly recipe?: PreparedRecipe;
    readonly unusable?: string;
}

/**
 * @param asked - Only these ids, or the whole part.
 * @returns The recipes of one part with their ingredient names.
 * @throws {BakeOffRefusal} When a recipe has no names entry, or its lines are no longer the set's.
 * @sideEffect Reads the folder.
 */
export function askedRecipes(
    folder: string,
    set: EvaluationSet,
    part: SetPart,
    asked?: readonly string[],
): { readonly recipes: readonly AskedRecipe[]; readonly namesDigest: string; readonly repaired: number } {
    const { byId, digest } = readNames(folder, set);
    let repaired = 0;
    const recipes = recipesFor(set, part, asked).map((entry): AskedRecipe => {
        const names = byId.get(entry.id);
        const same = JSON.stringify(names?.lines.map(({ line }) => line)) === JSON.stringify(entry.ingredients);

        if (names === undefined || !same) {
            throw new BakeOffRefusal(`${entry.id} has no ingredient names for its lines`);
        }

        repaired += names.lines.filter((line) => line.repaired === true).length;

        const prepared = prepareRecipe(
            entry,
            names.lines.flatMap(({ name }) => (name === null ? [] : [name])),
        );
        const groups = [`language ${entry.language}`, ...entry.tags.map((tag) => `tag ${tag}`)];

        return prepared.kind === 'ready'
            ? { id: entry.id, groups, recipe: prepared.recipe }
            : { id: entry.id, groups, unusable: prepared.why };
    });

    return { recipes, namesDigest: digest, repaired };
}

/** What every request of one run shares beside the recipe. */
export interface Asking {
    readonly model: string;
    readonly settings: CallSettings;
    readonly digests: Attempt['digests'];
}

export const templateDigestOf = (recipe: PreparedRecipe): string => sha256Hex(recipe.prompt.systemPrompt);

/** @returns The request of one attempt. Pure. */
export function requestOf(
    { model, settings, digests }: Asking,
    id: string,
    recipe: PreparedRecipe,
    attempt: number,
): PaidRequest {
    return {
        candidate: candidateOf(model),
        systemPrompt: recipe.prompt.systemPrompt,
        userMessage: recipe.prompt.userMessage,
        templateDigest: templateDigestOf(recipe),
        recipeId: id,
        attempt,
        settings,
        digests,
    };
}

/** @returns The stored attempts of one recipe, in order, up to the first that is missing. Pure. */
export function storedAttempts(store: AnswerStore, asking: Asking, id: string, recipe: PreparedRecipe): Attempt[] {
    const attempts: Attempt[] = [];

    for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
        const stored = storedAttempt(store, requestOf(asking, id, recipe, attempt));

        if (stored === undefined) {
            break;
        }

        attempts.push(stored);
    }

    return attempts;
}
