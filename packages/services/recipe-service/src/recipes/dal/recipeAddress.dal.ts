/**
 * Turns the id in a signed-in recipe address into the recipe's row id: a current public id, or the row id itself. A
 * recipe whose cook erased their account is reached by its public id only.
 *
 * It decides no right; the read rule still runs on the row it names.
 *
 * @pattern Data Access Object
 * @sideEffect Reads Postgres.
 */
import { sql } from 'drizzle-orm';

import type { RecipeDrizzle } from '../../database/client.js';

export class RecipeAddressDal {
    public constructor(private readonly db: RecipeDrizzle) {}

    /**
     * The row id an address names.
     *
     * @param address - A UUID from a recipe address.
     * @returns The recipe's row id, or `undefined` when the address names none.
     * @sideEffect Reads `recipe_public_ids` and `recipes`.
     */
    public async findRowId(address: string): Promise<string | undefined> {
        const { rows } = await this.db.execute<{ row_id: string | null }>(sql`
            SELECT COALESCE(
                (SELECT recipe_id FROM recipe_public_ids WHERE public_id = ${address}),
                (SELECT id FROM recipes WHERE id = ${address} AND NOT author_erased)
            ) AS row_id
        `);

        return rows.at(0)?.row_id ?? undefined;
    }
}
