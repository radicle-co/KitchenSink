/**
 * Whether a recipe is open to a reader without an account.
 *
 * @pattern Specification — a pure AND over the signed-out read rule and every required reading
 */
import { isRecipeViewableBy } from '../../recipes/domain/recipeVisibility.js';
import type { OpenToWebInput, PublicForm } from './openToWebInputs.js';

/**
 * The public form of a recipe: `full` only when the row is not deleted, a signed-out viewer may read it, and every
 * reading is at its open value. Pure.
 *
 * @param input - The loaded recipe row and the readings.
 * @returns `full`, or `notAvailable`.
 */
export function openToWeb({ recipe, readings }: OpenToWebInput): PublicForm {
    const open =
        recipe.deletedAt === null &&
        isRecipeViewableBy(recipe, { kind: 'anonymous' }) &&
        readings.hold === 'open' &&
        readings.rightsLabel === 'open' &&
        readings.licence === 'open' &&
        readings.restriction === 'none';

    return open ? 'full' : 'notAvailable';
}
