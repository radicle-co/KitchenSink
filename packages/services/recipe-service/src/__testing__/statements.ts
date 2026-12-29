import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';

import type { RecordedCall } from './makeFakeDrizzle.js';

const dialect = new PgDialect();

/** The statements given to `method` (`execute` unless said), as text and parameters, in order. */
export function statements(
    control: { readonly calls: readonly RecordedCall[] },
    method = 'execute',
): { text: string; params: unknown[] }[] {
    return control.calls
        .filter((call) => call.method === method)
        .map((call) => {
            const { sql, params } = dialect.sqlToQuery(call.args[0] as SQL);

            return { text: sql, params };
        });
}
