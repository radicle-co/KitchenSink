/**
 * What a read does with a stored recipe whose origin this release does not know: it leaves that one row out, so that one
 * unreadable recipe never empties a whole list. The caller logs each row it left out.
 */
import { isUnmappedOriginError } from '@kitchensink/recipe-core/recipe-state';

/**
 * Split rows into the ones that decode and the ones that do not.
 *
 * @param rows - The rows read from the database.
 * @param decode - The whole mapping of one row. Any error but an unknown origin goes on.
 * @returns The decoded values in the rows' order, and the rows left out. Pure when `decode` is.
 */
export function decodableRows<Row, Decoded>(
    rows: readonly Row[],
    decode: (row: Row) => Decoded,
): { readonly read: Decoded[]; readonly skipped: Row[] } {
    const read: Decoded[] = [];
    const skipped: Row[] = [];

    for (const row of rows) {
        try {
            read.push(decode(row));
        } catch (error) {
            if (!isUnmappedOriginError(error)) {
                throw error;
            }

            skipped.push(row);
        }
    }

    return { read, skipped };
}

/** The log line for a recipe that cannot be read: its id and its stored origin, nothing else. Pure. */
export function unreadableOriginLine(recipe: { readonly id: string; readonly origin: string }): string {
    return `Recipe ${recipe.id} has an origin this release cannot read: ${recipe.origin}`;
}
