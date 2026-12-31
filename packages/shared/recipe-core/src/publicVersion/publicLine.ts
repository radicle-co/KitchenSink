/**
 * One public ingredient line, for what is stored and what is sent. A field that is not picked here is dropped on parse.
 *
 * @pattern Value Object
 */
import type { z } from 'zod';

import { recipeIngredientViewSchema } from '../recipe.types.js';

/**
 * `name` may be absent while the amount stays. The schema cannot tell a whole source line from a food's words: whoever
 * builds a line keeps it out of `name`, `displayText` and `note`.
 */
export const publicLineSchema = recipeIngredientViewSchema.pick({
    name: true,
    quantity: true,
    unit: true,
    displayText: true,
    note: true,
    preparation: true,
});

export type PublicLine = z.infer<typeof publicLineSchema>;
