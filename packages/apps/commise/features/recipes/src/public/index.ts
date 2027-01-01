/**
 * @module @commise/features-recipes/public — the address of a public recipe.
 *
 * A package-export entry (the one kind of barrel this repo keeps). It stays light: the web's middleware imports it.
 */
export {
    buildPublicRecipePath,
    parsePublicRecipePath,
    PUBLIC_RECIPE_SEGMENT,
    PUBLIC_WEB_ORIGIN,
    RECIPE_ID_PATTERN,
} from '../publicRecipePath.js';
export type { PublicRecipeAddress } from '../publicRecipePath.js';
