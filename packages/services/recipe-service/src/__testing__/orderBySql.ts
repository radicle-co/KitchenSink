import { is, SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';

import type { RecordedCall } from './makeFakeDrizzle.js';

const dialect = new PgDialect();

/**
 * The Postgres text of each term of the first `orderBy(...)` recorded by the fake client. Throws when no call sorted or a
 * term is not an SQL fragment, so a missing order fails here instead of passing as an empty list.
 */
export function orderBySql(calls: readonly RecordedCall[]): string[] {
    const order = calls.find((call) => call.method === 'orderBy');

    if (order === undefined) {
        throw new Error('no orderBy call was recorded');
    }

    return order.args.map((term) => {
        if (!is(term, SQL)) {
            throw new Error('an ORDER BY term is not SQL');
        }

        return dialect.sqlToQuery(term).sql;
    });
}
