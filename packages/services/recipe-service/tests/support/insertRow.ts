import type pg from 'pg';

/**
 * Inserts one row that names only the given columns, and returns it as the database wrote it. The names come from a
 * test, never from input.
 *
 * @param pool - The pool, or the client of an open transaction, to write on.
 * @param table - The table.
 * @param columns - Column names with their values.
 * @returns The inserted row.
 * @throws {Error} when the insert returns no row.
 * @sideEffect Writes one row.
 */
export async function insertRow<Row extends pg.QueryResultRow>(
    pool: pg.Pool | pg.PoolClient,
    table: string,
    columns: Record<string, unknown>,
): Promise<Row> {
    const names = Object.keys(columns);
    const marks = names.map((_name, index) => `$${String(index + 1)}`);
    const { rows } = await pool.query<Row>(
        `INSERT INTO ${table} (${names.join(', ')}) VALUES (${marks.join(', ')}) RETURNING *`,
        Object.values(columns),
    );
    const row = rows.at(0);

    if (row === undefined) {
        throw new Error(`the insert into ${table} returned no row`);
    }

    return row;
}
