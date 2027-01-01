/** Whether the engine passes each planted answer: one it refuses would never reach the reader. Prints ids only. */
import { askedRecipes, loadKeptSet, readLimits } from './asked.js';
import { recipeOf, type EvaluationSet, type SetPart } from './evaluationSet.js';
import { judgeAnswer } from './judge.js';
import { INTERIM_LIMITS, runHasher } from './limits.js';
import { assertPrivateFolder } from './privateFolder.js';
import { readPlants } from './readingFiles.js';
import { BakeOffRefusal } from './refusal.js';

const partOf = (set: EvaluationSet, id: string): SetPart => {
    const found = [...set.parts].find(([, recipes]) => recipes.some((recipe) => recipe.id === id));

    if (found === undefined) {
        throw new BakeOffRefusal(`${id} is not in the set`);
    }

    return found[0];
};

/**
 * @throws {BakeOffRefusal} When a file does not read or a plant's recipe is held.
 * @sideEffect Reads the folder.
 */
export async function checkPlants(given: string, reading: string, print: (line: string) => void): Promise<void> {
    const folder = assertPrivateFolder(given);
    const { set } = loadKeptSet(folder);
    const limits = readLimits(folder) ?? INTERIM_LIMITS;
    const hasher = runHasher();

    for (const plant of readPlants(folder, reading)) {
        recipeOf(set, plant.recipeId);

        const { recipes } = askedRecipes(folder, set, partOf(set, plant.recipeId), [plant.recipeId]);
        const recipe = recipes.at(0)?.recipe;

        if (recipe === undefined) {
            throw new BakeOffRefusal(`${plant.recipeId} cannot be sent`);
        }

        // Each planted step stands for every source step: only the engine's checks are asked here.
        const covers = recipe.sourceSteps.map((_, index) => index);
        const answer = JSON.stringify({ steps: plant.steps.map((text) => ({ text, covers })) });
        const { verdict } = await judgeAnswer(recipe, { kind: 'text', text: answer }, limits, hasher);

        const told = verdict === 'shown' ? 'passes' : 'refused, ' + verdict;

        print(`${plant.recipeId} ${plant.model}: ${told}`);
    }
}
