import { sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

/**
 * Inserts one private-food binding of `ownerId`, and returns its id.
 *
 * The ROOT arm, necessarily: a private authored food has a `food_id`, and `food_lookups_captured_facts_need_a_root` refuses
 * `food_owner_id` on any other arm.
 *
 * @param db - The connection to write on.
 * @param ownerId - The cook the food belongs to.
 * @param foodId - A food id that no other binding names.
 * @returns The binding's id.
 * @throws {Error} when the insert returns no row.
 * @sideEffect Writes one `food_lookups` row.
 */
export async function insertPrivateFoodBinding(db: NodePgDatabase, ownerId: string, foodId: string): Promise<string> {
    const { rows } = await db.execute<{ id: string }>(sql`
        INSERT INTO food_lookups (food_id, food_owner_id) VALUES (${foodId}, ${ownerId}) RETURNING id
    `);
    const id = rows.at(0)?.id;

    if (id === undefined) {
        throw new Error('test setup: the binding insert returned no id');
    }

    return id;
}
