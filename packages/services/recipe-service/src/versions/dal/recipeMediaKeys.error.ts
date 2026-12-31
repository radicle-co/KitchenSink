/** A recipe that has no readable pair of media keys. The database gives every recipe and owner one, so it is a fault. */
export class RecipeMediaKeysMissingError extends Error {
    constructor(readonly recipeId: string) {
        super(`no media keys for recipe ${recipeId}`);
        this.name = 'RecipeMediaKeysMissingError';
        Object.setPrototypeOf(this, RecipeMediaKeysMissingError.prototype);
    }
}

/**
 * Type guard for {@link RecipeMediaKeysMissingError}.
 *
 * @param error - The value to check.
 * @returns True for a {@link RecipeMediaKeysMissingError}.
 */
export const isRecipeMediaKeysMissingError = (error: unknown): error is RecipeMediaKeysMissingError =>
    error instanceof RecipeMediaKeysMissingError;
