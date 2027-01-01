/**
 * THE PURE READERS BOTH SWEEP-COVERAGE GUARDS SHARE — the migration fold, the owner-column vocabulary, and the
 * AST reader over a sweep's SQL.
 *
 * ⚠️ EXTRACTED from `erasureSweepCoverage.test.ts` on 2026-09-13, not authored here, when ADR-0040 gave the recipe
 * database a SECOND sweep to gate (`purgeTestPrincipalRows`, gated by `testResetSweepCoverage.test.ts`). Every
 * subtlety these functions record — comment stripping before reading DDL, the whole clause list of a multi-clause
 * `ALTER`, a fold that subtracts a COLUMN rather than a table, mutating forms only — was paid for in a defect, and a
 * copy for the second guard would be a copy of every one of them, free to drift. The reasoning for each is kept
 * beside the code, and `erasureSweepCoverage.test.ts`'s module docstring still carries the history of why the fold
 * is shaped the way it is.
 *
 * ⛔ ONLY THE READERS LIVE HERE. The maps and pinned counts each guard enforces (`EXEMPT_FROM_SWEEP`,
 * `RETAINED_BY_RULING`, `EXEMPT_FROM_TEST_RESET`, the exact table counts) are DECISIONS about one sweep and stay in
 * that sweep's own test file: an erasure exemption and a test-purge exemption answer different questions, and a
 * shared map would let one silently excuse the other.
 *
 * DESIGN PATTERN: Specification module — pure verdicts over a `SourceFile`, driven at deliberately-violating fakes by
 * `erasureSweepCoverage.test.ts` as well as at the working tree. `readSource` and `migrationsOf` are the only impure
 * members, and they only READ.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import ts from 'typescript';

import { parse, presentFiles, repoRoot, visit, type SourceFile } from './serviceSources.js';
import { withoutSqlComments } from './sourceComments.js';

/**
 * The column names that make a row attributable to a person in this repository.
 *
 * There is no `users` table (D2), so every one of these holds an app-user ULID directly. A new spelling is
 * the one thing this gate cannot discover, which is why the set is small, closed, and stated here rather
 * than inferred from a shape.
 */
export const OWNER_COLUMNS = [
    'owner_id',
    'author_id',
    'user_id',
    'created_by',
    // The FOOD database's one spelling (plan U17): `fetch_requesters.requester_id` — an app-user ULID
    // since migration 0002 renamed it from the Clerk `sub`. Harmless to the recipe database (no recipe
    // table uses the spelling), and ONE vocabulary beats a per-database one: a spelling is a decision,
    // not a schema fact, and two lists would drift the day a table moves between services.
    'requester_id',
    // `food_lookups.food_owner_id` — the captured privacy fact for a private authored food (added to
    // `ingredients` by 0040; moved with the re-grain in 0051). An app-user ULID like every other member;
    // the private-food binding step of each recipe sweep reaches it.
    'food_owner_id',
    // `recipe_statement_attestations.account_id` (0088): the cook who made a statement, kept after the recipe is gone
    // (0090). An app-user ULID until erasure swaps it for a token, so a reset must reach it like any other owner column.
    'account_id',
    // The staff or cook who acted on an append-only record (0092, 0100, 0122), swapped for a token like `account_id`.
    'actor_account_id',
] as const;

/**
 * The clause text of every `ALTER TABLE <table>` statement in one source, up to its `;`.
 *
 * ⛔ THIS EXISTS BECAUSE `ALTER TABLE` TAKES A COMMA-SEPARATED CLAUSE LIST, and this repository already
 * writes one — `0016_collection_source_provenance.sql` adds three columns under a single
 * `ALTER TABLE collections`. Every parser here used to anchor its clause pattern directly to
 * `ALTER TABLE <t>`, which sees the FIRST clause and no other. MEASURED while fixing this: a probe adding
 * `user_id` in clause position 2 to an unswept table left the whole gate GREEN — a user-bearing table
 * invisible to the check that exists to find exactly that.
 *
 * ⚠️ Splitting on `;` is sound HERE and would not be in general: comments are stripped before this runs,
 * and no migration in this tree puts a semicolon inside a string literal or a dollar-quoted body within an
 * `ALTER TABLE`. If one ever does, this is the line that needs a real tokenizer.
 *
 * @param sql - Comment-stripped migration text.
 * @param table - The table whose statements are wanted, or `undefined` for every table.
 * @returns One entry per matching statement: the table it alters, and its clause text. Pure.
 */
export function alterClausesIn(sql: string, table?: string): readonly { table: string; clauses: string }[] {
    const name = table === undefined ? '([a-z_][a-z0-9_]*)' : `(${table})`;
    const found: { table: string; clauses: string }[] = [];

    for (const match of sql.matchAll(new RegExp(`ALTER\\s+TABLE\\s+(?:ONLY\\s+)?"?${name}"?\\s`, 'gi'))) {
        const start = (match.index ?? 0) + match[0].length;
        const end = sql.indexOf(';', start);

        if (match[1] !== undefined) {
            found.push({ table: match[1], clauses: sql.slice(start, end === -1 ? sql.length : end) });
        }
    }

    return found;
}

/**
 * The parenthesised body that opens at `start`, respecting nesting.
 *
 * @param text - The text to scan.
 * @param start - Index of the opening parenthesis.
 * @returns The body between the matching parentheses, or `''` when unbalanced. Pure.
 */
export function balancedBody(text: string, start: number): string {
    let depth = 0;

    for (let i = start; i < text.length; i += 1) {
        if (text[i] === '(') {
            depth += 1;
        } else if (text[i] === ')') {
            depth -= 1;

            if (depth === 0) {
                return text.slice(start + 1, i);
            }
        }
    }

    return '';
}

/** Leading words of a `CREATE TABLE` clause that introduces a constraint rather than a column. */
const NOT_A_COLUMN: ReadonlySet<string> = new Set([
    'constraint',
    'check',
    'primary',
    'unique',
    'foreign',
    'exclude',
    'like',
]);

/**
 * The columns DECLARED by a `CREATE TABLE` body — its clauses that define a column rather than a constraint.
 *
 * ⚠️ Splits on TOP-LEVEL commas, not on newlines, and that is load-bearing in both directions. Real
 * migrations in this tree write one column per line; the deliberately-violating fakes below write a whole
 * table on one line. A newline split reads the fakes as a single `id` column, which would silently disarm
 * every case that drives this parser at a violation. Depth tracking is what makes the comma split safe over
 * `varchar(255)` and `numeric(10, 2)`.
 *
 * @param body - The parenthesised body of a `CREATE TABLE`, comments already stripped.
 * @returns The declared column names, in declaration order. Pure.
 */
export function declaredColumnsIn(body: string): readonly string[] {
    return topLevelClausesIn(body).flatMap((clause) => {
        const definition = /^\s*"?([a-z_][a-z0-9_]*)"?\s+[a-z]/i.exec(clause);

        return definition?.[1] !== undefined && !NOT_A_COLUMN.has(definition[1].toLowerCase()) ? [definition[1]] : [];
    });
}

/**
 * Split a clause list on its TOP-LEVEL commas — a `CREATE TABLE` body or an `ALTER TABLE` clause list.
 *
 * Depth tracking is what makes the comma split safe over `varchar(255)`, `numeric(10, 2)` and a `CHECK (a, b)`.
 *
 * @param text - Comment-stripped clause text.
 * @returns The clauses, in order. Pure.
 */
function topLevelClausesIn(text: string): readonly string[] {
    const clauses: string[] = [];
    let depth = 0;
    let start = 0;

    for (let i = 0; i < text.length; i += 1) {
        if (text[i] === '(') {
            depth += 1;
        } else if (text[i] === ')') {
            depth -= 1;
        } else if (text[i] === ',' && depth === 0) {
            clauses.push(text.slice(start, i));
            start = i + 1;
        }
    }

    clauses.push(text.slice(start));

    return clauses;
}

/**
 * A column clause with every parenthesised sub-expression blanked, so `CHECK (x IS NOT NULL)` and `varchar(255)`
 * contribute nothing to a question about the clause's own constraints. Pure.
 */
function withoutParenthesised(clause: string): string {
    let depth = 0;
    let out = '';

    for (const char of clause) {
        if (char === '(') {
            depth += 1;
        } else if (char === ')') {
            depth -= 1;
        } else if (depth === 0) {
            out += char;
        }
    }

    return out;
}

/** Whether a column clause makes its column NOT NULL (`NOT NULL`, or `PRIMARY KEY`, which implies it). Pure. */
function declaresNotNull(clause: string): boolean {
    return /\bNOT\s+NULL\b|\bPRIMARY\s+KEY\b/i.test(withoutParenthesised(clause));
}

/** The column list of a table-level `PRIMARY KEY (a, b)` clause, or none. Pure. */
function tablePrimaryKeyColumnsIn(clause: string): readonly string[] {
    const key = /^\s*(?:CONSTRAINT\s+"?[a-z_][a-z0-9_]*"?\s+)?PRIMARY\s+KEY\s*\(([^)]*)\)/i.exec(clause);

    return (key?.[1] ?? '')
        .split(',')
        .map((column) => column.trim().replace(/^"|"$/g, ''))
        .filter((column) => column !== '');
}

/** One `ALTER TABLE` clause applied to a table's NOT NULL set. Mutates `columns`; returns a rename target, if any. */
function applyNotNullClause(clause: string, columns: Set<string>): string | undefined {
    const add = /^\s*ADD\s+COLUMN\s+(?:IF\s+NOT\s+EXISTS\s+)?"?([a-z_][a-z0-9_]*)"?/i.exec(clause);
    const setOrDrop = /^\s*ALTER\s+COLUMN\s+"?([a-z_][a-z0-9_]*)"?\s+(SET|DROP)\s+NOT\s+NULL\b/i.exec(clause);
    const dropColumn = /^\s*DROP\s+COLUMN\s+(?:IF\s+EXISTS\s+)?"?([a-z_][a-z0-9_]*)"?/i.exec(clause);
    const renameColumn = /^\s*RENAME\s+COLUMN\s+"?([a-z_][a-z0-9_]*)"?\s+TO\s+"?([a-z_][a-z0-9_]*)"?/i.exec(clause);
    const renameTable = /^\s*RENAME\s+TO\s+"?([a-z_][a-z0-9_]*)"?/i.exec(clause);

    if (add?.[1] !== undefined) {
        if (declaresNotNull(clause.slice(add[0].length))) {
            columns.add(add[1]);
        }
    } else if (setOrDrop?.[1] !== undefined) {
        if (setOrDrop[2]?.toUpperCase() === 'SET') {
            columns.add(setOrDrop[1]);
        } else {
            columns.delete(setOrDrop[1]);
        }
    } else if (dropColumn?.[1] !== undefined) {
        columns.delete(dropColumn[1]);
    } else if (renameColumn?.[1] !== undefined && renameColumn[2] !== undefined) {
        if (columns.delete(renameColumn[1])) {
            columns.add(renameColumn[2]);
        }
    } else if (renameTable?.[1] !== undefined) {
        return renameTable[1];
    }

    return undefined;
}

/**
 * The columns of `table` that can NEVER be NULL after the whole ordered migration set has been applied.
 *
 * ⛔ WHY IT EXISTS. `erasureSweepCoverage`'s pairing rule reports a column a sweep clears under `WHERE <owner> = $1`
 * when a row with NO owner could still carry it, because such a row is invisible to that predicate forever. A NOT
 * NULL owner already makes that row unrepresentable, so demanding a CHECK tying the two would be a tautology (plan
 * 2026-10-15-010 D10a, for `recipes.author_username` under `owner_id`).
 *
 * A FOLD, statement by statement in apply order, for the reason the module docstring gives about discovery: a later
 * `DROP NOT NULL` must re-open the hole an earlier `NOT NULL` closed, or the pairing rule passes on DDL that no
 * longer runs. Reads `NOT NULL` / `PRIMARY KEY` in a `CREATE TABLE` (column or table-level key), `ADD COLUMN … NOT
 * NULL`, `ALTER COLUMN … SET|DROP NOT NULL`, `DROP COLUMN`, `RENAME COLUMN`, `RENAME TO` and `DROP TABLE`. Comments
 * are stripped first, and a `CHECK (… IS NOT NULL …)` does not count: a CHECK is not a NOT NULL constraint.
 *
 * ⚠️ Splits statements on `;`, sound here for the reason {@link alterClausesIn} records.
 *
 * @param migrations - The migration files, in apply order.
 * @param table - The table asked about.
 * @returns Its NOT NULL columns. Pure.
 */
export function notNullColumnsOf(migrations: readonly SourceFile[], table: string): ReadonlySet<string> {
    const byTable = new Map<string, Set<string>>();

    for (const source of migrations) {
        for (const statement of withoutSqlComments(source.contents).split(';')) {
            const create = /^\s*CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?"?([a-z_][a-z0-9_]*)"?\s*\(/i.exec(statement);
            const drop = /^\s*DROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?(.+)$/is.exec(statement);

            if (create?.[1] !== undefined) {
                const columns = new Set<string>();

                for (const clause of topLevelClausesIn(balancedBody(statement, create[0].length - 1))) {
                    const [column] = declaredColumnsIn(clause);

                    if (column !== undefined && declaresNotNull(clause)) {
                        columns.add(column);
                    }

                    for (const keyed of tablePrimaryKeyColumnsIn(clause)) {
                        columns.add(keyed);
                    }
                }

                byTable.set(create[1], columns);
                continue;
            }

            if (drop?.[1] !== undefined) {
                for (const name of drop[1].replace(/\b(?:CASCADE|RESTRICT)\b/gi, '').split(',')) {
                    byTable.delete(name.trim().replace(/^"|"$/g, ''));
                }

                continue;
            }

            for (const { table: altered, clauses } of alterClausesIn(statement)) {
                const columns = byTable.get(altered) ?? new Set<string>();

                byTable.set(altered, columns);

                for (const clause of topLevelClausesIn(clauses)) {
                    const renamedTo = applyNotNullClause(clause, columns);

                    if (renamedTo !== undefined) {
                        byTable.delete(altered);
                        byTable.set(renamedTo, columns);
                    }
                }
            }
        }
    }

    return byTable.get(table) ?? new Set<string>();
}

/**
 * What one migration file does to the columns a predicate TRACKS: which tables it gives one, and which it
 * takes one away from.
 *
 * ⚠️ Parameterized by the predicate rather than hardcoding {@link OWNER_COLUMNS}, because two different
 * vocabularies are folded over the same DDL — owner columns (a sweep's predicate) and handle columns (a
 * sweep's payload). One tested fold, two subjects; a copy for the second would be a copy of every subtlety
 * the comments below record.
 *
 * Reads the four COLUMN spellings that occur in this repository — a `CREATE TABLE` whose body declares the
 * column, an `ALTER TABLE … ADD COLUMN` that adds one later (0026's shape), an `ALTER TABLE … DROP COLUMN`
 * that removes one (0033's), and an `ALTER TABLE … RENAME COLUMN` that changes which spelling a table
 * carries (0033's again) — plus the two TABLE-level effects, `DROP TABLE` and `ALTER TABLE … RENAME TO`.
 * Quoting is optional on all of them, because every style is present in the tree.
 *
 * ## ⛔ WHY THE TABLE-LEVEL ARM EXISTS — the same defect the column arm closed, one level up
 *
 * The fold honoured `DROP COLUMN` and not `DROP TABLE`, so a dropped table kept every tracked column it had
 * ever gained. That is the module docstring's own complaint about the pre-fold union — *"demanding a sweep
 * for something that does not exist, escapable only by hand-writing an exemption asserting a fact the schema
 * already states"* — restated at the table grain, where the escape hatch is exactly as wrong.
 *
 * ⚠️ Recipe's `0051_ingredient_grain.sql` is the FIRST REAL `DROP TABLE` in a folded migration directory,
 * the precise mirror of "0033 is the first drop" that the column arm records. Every earlier occurrence in a
 * folded directory (recipe's 0021, 0022 and 0029) is inside a COMMENT, blanked by {@link withoutSqlComments}
 * before this runs — which is why nothing needed this arm until now, and why it is not speculative.
 *
 * ⛔ TWO SHAPES IT MUST PARSE OR IT REINTRODUCES THE CLASS IT CLOSES: `IF EXISTS`, and the MULTI-NAME form
 * (`DROP TABLE a, b;`), where a single-name pattern silently leaves `b` as a ghost.
 *
 * ⚠️ STATED LIMIT: it cannot model a `CASCADE`'s effect on DEPENDENT tables, so a `DROP TABLE … CASCADE`
 * that takes another table's column with it is a ghost this arm does not catch. 0051 uses no `CASCADE`
 * anywhere, deliberately, which is what keeps this a bounded limit rather than a hole.
 *
 * ⚠️ Comments are stripped FIRST, and that is load-bearing for the two new forms in a way it was not for the
 * two old ones: this repository's migration headers quote their own `ALTER` statements in prose — 0031's
 * prints its backfills, 0033's prints what it drops — so an unstripped read would let a DESCRIPTION of a drop
 * remove a real column from the derived schema. Asserted directly by a fake below.
 *
 * @param source - One migration file.
 * @param tracked - Whether a column name is one this fold follows.
 * @returns The `[table, column]` pairs it introduces and retires. PAIRS, not tables — see
 *   `userBearingTablesAfter` for why a table leaves the set only when its last one goes. Pure.
 */
export function columnEffectsIn(
    source: SourceFile,
    tracked: (column: string) => boolean,
): {
    readonly gained: readonly (readonly [string, string])[];
    readonly lost: readonly (readonly [string, string])[];
    readonly dropped: readonly string[];
    readonly renamed: readonly (readonly [string, string])[];
} {
    const sql = withoutSqlComments(source.contents);
    const gained: [string, string][] = [];
    const lost: [string, string][] = [];
    const dropped: string[] = [];
    const renamed: [string, string][] = [];
    const isUserColumn = tracked;

    // ⛔ TABLE-LEVEL, so it is NOT filtered by `tracked`: this arm reports the table, and the FOLD is what
    // knows which columns that table carries. A `DROP TABLE` cannot be expressed as a list of lost columns
    // here, because a single file has no memory of what earlier migrations added.
    for (const drop of sql.matchAll(/\bDROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?([^;]+)/gi)) {
        const names = drop[1];

        if (names === undefined) {
            continue;
        }

        // The multi-name form: `DROP TABLE a, b CASCADE;`. Trailing `CASCADE`/`RESTRICT` belongs to the
        // statement, not to the last name, so it is stripped before the names are split out.
        for (const name of names.replace(/\b(?:CASCADE|RESTRICT)\b/gi, '').split(',')) {
            const table = /^\s*"?([a-z_][a-z0-9_]*)"?\s*$/i.exec(name);

            if (table?.[1] !== undefined) {
                dropped.push(table[1]);
            }
        }
    }

    for (const match of sql.matchAll(/CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?"?([a-z_][a-z0-9_]*)"?\s*\(/gi)) {
        const body = balancedBody(sql, sql.indexOf('(', (match.index ?? 0) + match[0].length - 1));

        for (const column of declaredColumnsIn(body)) {
            if (match[1] !== undefined && isUserColumn(column)) {
                gained.push([match[1], column]);
            }
        }
    }

    // ⛔ Every `ALTER` form below reads the statement's WHOLE clause list — see `alterClausesIn`. A pattern
    // anchored to `ALTER TABLE <t> ADD COLUMN <user>` sees only the first clause, which is how a user column
    // in position 2+ became invisible to this gate.
    for (const { table, clauses } of alterClausesIn(sql)) {
        for (const add of clauses.matchAll(/\bADD\s+COLUMN\s+(?:IF\s+NOT\s+EXISTS\s+)?"?([a-z_][a-z0-9_]*)"?/gi)) {
            if (add[1] !== undefined && isUserColumn(add[1])) {
                gained.push([table, add[1]]);
            }
        }

        for (const drop of clauses.matchAll(/\bDROP\s+COLUMN\s+(?:IF\s+EXISTS\s+)?"?([a-z_][a-z0-9_]*)"?/gi)) {
            if (drop[1] !== undefined && isUserColumn(drop[1])) {
                lost.push([table, drop[1]]);
            }
        }

        // ⛔ `RENAME TO` is the TABLE-level rename, and it is added in the same change as the `DROP TABLE`
        // arm for the reason 0033 taught `DROP COLUMN` and `RENAME COLUMN` together: it is the natural
        // alternative spelling of the very migration that forced the drop arm, so shipping one without the
        // other leaves the identical ghost under a different keyword. Matched BEFORE `RENAME COLUMN` below
        // cannot happen by accident — the two patterns are disjoint on the word after `RENAME`.
        for (const rename of clauses.matchAll(/\bRENAME\s+TO\s+"?([a-z_][a-z0-9_]*)"?/gi)) {
            if (rename[1] !== undefined) {
                renamed.push([table, rename[1]]);
            }
        }

        // A RENAME is BOTH — it retires one spelling and may introduce another. Tracked per COLUMN rather
        // than per table, so a table carrying two user columns that loses one stays user-bearing.
        for (const rename of clauses.matchAll(
            /\bRENAME\s+COLUMN\s+"?([a-z_][a-z0-9_]*)"?\s+TO\s+"?([a-z_][a-z0-9_]*)"?/gi,
        )) {
            const [, from, to] = rename;

            if (from === undefined || to === undefined) {
                continue;
            }

            if (isUserColumn(from)) {
                lost.push([table, from]);
            }

            if (isUserColumn(to)) {
                gained.push([table, to]);
            }
        }
    }

    return { gained, lost, dropped, renamed };
}

/**
 * The tables that carry a user column AFTER the whole ordered migration set has been applied.
 *
 * ⛔ A FOLD, not a union, and the order therefore matters — see the module docstring for why it changed. The
 * caller is responsible for supplying the sources in APPLY order; {@link migrationsOf} sorts them.
 *
 * @param migrations - The migration files, in apply order.
 * @returns The user-bearing table names, sorted. Pure.
 */
export function userBearingTablesAfter(migrations: readonly SourceFile[]): readonly string[] {
    return [...trackedColumnsAfter(migrations, isOwnerColumn).keys()].sort();
}

/** Whether a column name is one a sweep can KEY ON — an identifier for a person. Pure. */
export function isOwnerColumn(column: string): boolean {
    return (OWNER_COLUMNS as readonly string[]).includes(column);
}

/**
 * The tracked columns each table carries AFTER the whole ordered migration set has been applied.
 *
 * ⛔ A FOLD, not a union, and the order therefore matters — see the module docstring for why it changed. The
 * caller is responsible for supplying the sources in APPLY order; {@link migrationsOf} sorts them.
 *
 * ⛔ Keyed by table to a SET OF COLUMNS, never to a bare table flag. A table leaves the derived set only when
 * its LAST tracked column goes — subtracting the table on any drop would take a two-tracked-column table out
 * on losing one of them, which is the fold's one genuinely dangerous direction.
 *
 * @param migrations - The migration files, in apply order.
 * @param tracked - Whether a column name is one this fold follows.
 * @returns Table name → the tracked columns it still carries. Pure.
 */
export function trackedColumnsAfter(
    migrations: readonly SourceFile[],
    tracked: (column: string) => boolean,
): ReadonlyMap<string, ReadonlySet<string>> {
    const carried = new Map<string, Set<string>>();

    for (const source of migrations) {
        const { gained, lost, dropped, renamed } = columnEffectsIn(source, tracked);

        // ⛔ EVERY RETIRING EFFECT RUNS BEFORE EVERY GAINING ONE, WITHIN A FILE, so a file that drops a
        // table and recreates one under the same name resolves to the columns the NEW table declares.
        //
        // ⚠️ `0051_ingredient_grain.sql` does exactly that, and is NOT evidence for this ordering: its
        // recreated `ingredients` carries no tracked column, so both orders agree on it. MEASURED — with
        // the loops swapped, every assertion in `erasureSweepCoverage.test.ts` still passes. The fixture
        // that discriminates is one whose recreated table carries a DIFFERENT tracked column, and it lives
        // in that file precisely because the tree has never held that shape.
        //
        // ⚠️ The reverse authoring order (create, then drop, in one file) resolves to "still present", which
        // is a false DEMAND for a sweep and therefore RED. That is the safe direction: the module docstring
        // names spuriously DROPPING a table as the fold's one genuinely dangerous failure, because it takes
        // a personal table out of the gated set while the gate stays green. This ordering cannot produce it.
        for (const [from, to] of renamed) {
            const columns = carried.get(from);

            if (columns !== undefined) {
                carried.delete(from);
                carried.set(to, columns);
            }
        }

        // A dropped table takes ALL of its tracked columns with it — the whole entry goes, unlike a column
        // drop, which leaves the table behind while it still carries another.
        for (const table of dropped) {
            carried.delete(table);
        }

        for (const [table, column] of lost) {
            const columns = carried.get(table);

            if (columns !== undefined) {
                columns.delete(column);

                if (columns.size === 0) {
                    carried.delete(table);
                }
            }
        }

        for (const [table, column] of gained) {
            const columns = carried.get(table) ?? new Set<string>();

            columns.add(column);
            carried.set(table, columns);
        }
    }

    return carried;
}

/**
 * The tables any migration EVER gave a user column — the pre-fold union.
 *
 * Kept only so the fold can be checked against it: a fold may remove and must never add, and comparing the
 * two is what catches a parser bug in the add direction without anyone enumerating a table.
 *
 * ⛔ `gained` ONLY — rename targets are deliberately NOT folded in here, and that is the difference
 * between a bound and a tautology. `ALTER TABLE a RENAME TO b` carries `a`'s tracked columns onto `b`, so
 * the fold legitimately reports a name this union never saw; the caller must therefore widen its subset
 * check by {@link renameTargetsIn}. Computing that widening on BOTH sides from the same `renamed` effect
 * would make the rename dimension self-certifying — a parser bug that invented a table name would appear
 * in the fold and in the union and the bound could not see it. Keeping this function to "was GIVEN a user
 * column" leaves the `gained` dimension genuinely cross-checked and puts the one uncross-checked dimension
 * at the assertion, where a reader is already asking what the bound proves.
 *
 * @param migrations - The migration files.
 * @returns The union's table names, sorted. Pure.
 */
export function userBearingTablesEver(migrations: readonly SourceFile[]): readonly string[] {
    return [
        ...new Set(
            migrations.flatMap((source) => columnEffectsIn(source, isOwnerColumn).gained.map(([table]) => table)),
        ),
    ].sort();
}

/**
 * Every table name an `ALTER TABLE … RENAME TO` introduces across the set.
 *
 * ⛔ The `fold ⊆ union` bound's one legitimate escape, and it is separate from {@link userBearingTablesEver}
 * ON PURPOSE — see that function for why folding it in there would make the rename dimension check itself.
 * A caller asserts `fold ⊆ union ∪ renameTargets`; nothing else may use this to excuse a table.
 *
 * @param migrations - The migration files.
 * @returns The rename targets, sorted. Pure.
 */
export function renameTargetsIn(migrations: readonly SourceFile[]): readonly string[] {
    return [
        ...new Set(migrations.flatMap((source) => columnEffectsIn(source, isOwnerColumn).renamed.map(([, to]) => to))),
    ].sort();
}

/**
 * The tables the named function's SQL actually MUTATES.
 *
 * Reads the TEMPLATE LITERALS inside the function's declaration, so the docstring above it — which names
 * every table it touches and several it deliberately leaves alone — contributes nothing. Only `UPDATE`,
 * `DELETE FROM` and `INSERT INTO` count: a table the sweep merely reads is not a table the sweep erases.
 *
 * @param source - The source declaring the sweep.
 * @param functionName - The declaration whose statements are read.
 * @returns The table names its statements mutate. Pure.
 */
export function sweptTablesIn(source: SourceFile, functionName: string): readonly string[] {
    const swept = new Set<string>();

    for (const text of statementTextsIn(source, functionName)) {
        // ⛔ MUTATING forms only. A bare `FROM` would count a table the sweep merely READS — the removed-
        // set `SELECT … FROM recipes` is one — as covered, which is a false NEGATIVE in the one direction
        // that matters: a table this sweep looks at but never erases would be reported as reached.
        // ⚠️ `(?<!\bDO\s+)` — the `UPDATE` of an upsert's `ON CONFLICT … DO UPDATE SET` names no table, and without
        // the lookbehind the word after it (`SET`) was read as one. The upsert's own table is the `INSERT INTO`'s.
        for (const match of text.matchAll(
            /(?:(?<!\bDO\s+)\bUPDATE|\bDELETE\s+FROM|\bINSERT\s+INTO)\s+"?([a-z_][a-z0-9_]*)"?/gi,
        )) {
            if (match[1] !== undefined) {
                swept.add(match[1]);
            }
        }
    }

    return [...swept];
}

/**
 * The SQL text of every template literal inside the named function's declaration.
 *
 * Interpolations become ` ? `, so a bound parameter can never be mistaken for a literal and a fragment
 * spliced in from ANOTHER template literal (the sweep's shared `ownerOnly` predicate is one) contributes to
 * its own text rather than to this statement's. Read from the AST for the reason the header gives: the
 * docstring above the function names every table it touches and several it deliberately does not.
 *
 * @param source - The source declaring the sweep.
 * @param functionName - The declaration whose statements are read.
 * @returns One string per template literal. Pure.
 */
export function statementTextsIn(source: SourceFile, functionName: string): readonly string[] {
    const texts: string[] = [];

    visit(parse(source), (node) => {
        if (!ts.isVariableDeclaration(node) || !ts.isIdentifier(node.name) || node.name.text !== functionName) {
            return;
        }

        visit(node, (inner) => {
            if (!ts.isTemplateLiteral(inner)) {
                return;
            }

            texts.push(
                ts.isNoSubstitutionTemplateLiteral(inner)
                    ? inner.text
                    : [inner.head.text, ...inner.templateSpans.map((span) => span.literal.text)].join(' ? '),
            );
        });
    });

    return texts;
}

/**
 * Read one repo-relative file.
 *
 * @param file - Repo-relative path.
 * @returns The source, read. Impure.
 * @sideEffect Reads the working tree.
 */
export function readSource(file: string): SourceFile {
    return { file, contents: readFileSync(path.join(repoRoot, file), 'utf8') };
}

/**
 * Every migration file under one migrations directory, read, in APPLY order.
 *
 * The FILES are discovered from git, so a migration that lands tomorrow is covered the day it does and cannot opt
 * out by not being listed.
 *
 * ⛔ {@link presentFiles}, NOT `trackedFiles` — and this is not a style preference. `trackedFiles` reports the INDEX,
 * so a migration that exists on disk but has not been committed is INVISIBLE to it, which is exactly the window in
 * which someone is still writing the sweep that should reach it. Measured while building the erasure gate: with
 * `trackedFiles`, deleting the parse-correction sweep left the gate GREEN.
 *
 * @param migrationsDir - Repo-relative migrations directory.
 * @returns Its migrations, sorted by filename. Impure.
 * @throws {Error} When the directory yields no `.sql` file — a gate over a derived set must go RED when discovery
 *   stops finding anything, never pass by finding nothing.
 * @sideEffect Shells out to git and reads the working tree.
 */
export function migrationsOf(migrationsDir: string): readonly SourceFile[] {
    const files = presentFiles([migrationsDir]).filter((file) => file.endsWith('.sql'));

    if (files.length === 0) {
        throw new Error(`no migrations found under ${migrationsDir} — the gate has stopped discovering`);
    }

    // ⛔ SORTED HERE, explicitly. `presentFiles` de-duplicates through a `Set`, and a set union is
    // order-independent — a FOLD is not. The numeric filename prefix IS the apply order, exactly as
    // `recipe-service/src/lambdas/migrate/handler.ts`'s `discoverMigrations` derives it ("sorted by filename
    // so the numeric prefix drives a deterministic order"). Relying on git's listing order instead would make
    // this gate's correctness depend on an undocumented implementation detail of `git ls-files`.
    return [...files].sort().map((file) => readSource(file));
}
