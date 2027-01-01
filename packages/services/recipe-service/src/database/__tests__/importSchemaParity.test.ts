/**
 * Every closed vocabulary the bulk-import tables enforce in SQL is the SAME set the code names (ADR-0072 §5).
 *
 * A `CHECK (col IN (...))` is a second statement of a vocabulary the code already owns as a const, and nothing in
 * TypeScript relates the two: add a value to the const and the column still refuses it at the INSERT (a 500), or add it
 * to the CHECK and the code never produces it. So each pair is compared as SETS, read from the migration's own text.
 *
 * `bound_by` is the one the ADR names (one-way door for stored rows); the rest are the same defect waiting. The gate
 * fires at deliberate violations too (the second `describe`): a locator that quietly stopped matching would turn every
 * assertion here into one over an empty list.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { MATCH_MODES, ITEM_REVIEWS } from '../../import/domain/importBindingPolicy.js';
import { boundBySchema } from '@kitchensink/recipe-core';

import { BOUND_BY_VALUES } from '../../recipes/domain/bindingOriginCarryForward.js';
import { IMPORT_ALLOWANCE_CHANNELS } from '../schema/importAllowanceEvents.js';
import {
    importItemChannelSchema,
    importMatchModeSchema,
    importReviewMarkSchema,
    importStageSchema,
} from '../../recipes/import.schema.js';
import {
    IMPORT_ITEM_CHANNELS,
    IMPORT_ITEM_REVIEWS,
    IMPORT_LINE_REVIEWS,
    IMPORT_MATCH_MODES,
    IMPORT_MATCHED_BY,
    IMPORT_SOURCE_KINDS,
    IMPORT_STAGES,
    IMPORT_STATEMENT_KINDS,
    IMPORT_VISIBILITIES,
} from '../schema/recipeImports.js';

const migrationsDir = join(dirname(fileURLToPath(import.meta.url)), '../migrations');
const read = (file: string): string => readFileSync(join(migrationsDir, file), 'utf8');

/**
 * The values of the `CHECK (<column> IN (...))` written on `<column>`'s own definition, as a sorted list.
 *
 * @param sql - The migration text.
 * @param table - The `CREATE TABLE` (or `ALTER TABLE`) block the column is in, so a same-named column elsewhere cannot answer.
 * @param column - The column name.
 * @returns The values, sorted; `undefined` when the column has no such CHECK in that block. Pure.
 */
function inListOf(sql: string, table: string, column: string): string[] | undefined {
    const start = sql.indexOf(table);

    if (start === -1) {
        return undefined;
    }

    const rest = sql.slice(start);
    const next = rest.slice(1).search(/\n(CREATE TABLE|CREATE INDEX|CREATE UNIQUE INDEX|ALTER TABLE|COMMENT ON)/u);
    const block = next === -1 ? rest : rest.slice(0, next + 1);
    const match = new RegExp(`\\b${column}\\b[^,;()]*?CHECK \\(\\s*${column} IN \\(([^)]*)\\)\\)`, 'u').exec(block);

    if (match?.[1] === undefined) {
        return undefined;
    }

    return [...match[1].matchAll(/'([^']*)'/gu)].map((value) => value[1] ?? '').sort();
}

const sorted = (values: readonly string[]): string[] => [...values].sort();

/**
 * One entry per migration that states or drops `recipe_import_items_<column>_check`, in order.
 *
 * @param column - The column the CHECK is on.
 * @returns Its sorted values, or `'dropped'` for a drop with no re-add.
 * @sideEffect Reads the migrations.
 */
function checkStatements(column: string): (string[] | 'dropped')[] {
    const name = `recipe_import_items_${column}_check`;
    const named = new RegExp(`ADD CONSTRAINT ${name}\\s+CHECK \\(${column} IN \\(([^)]*)\\)\\)`, 'u');
    const dropped = new RegExp(`DROP CONSTRAINT (?:IF EXISTS )?${name}`, 'u');

    return readdirSync(migrationsDir)
        .filter((file) => file.endsWith('.sql'))
        .sort((a, b) => a.localeCompare(b))
        .flatMap((file): (string[] | 'dropped')[] => {
            const text = read(file);
            const values =
                named.exec(text)?.[1]?.matchAll(/'([^']*)'/gu) ??
                inListOf(text, 'CREATE TABLE recipe_import_items', column)?.map((v) => [v, v]);

            if (values !== undefined) {
                return [[...values].map((value) => value[1] ?? '').sort((a, b) => a.localeCompare(b))];
            }

            return dropped.test(text) ? ['dropped'] : [];
        });
}

const MIGRATION_0059 = read('0059_recipe_imports.sql');
const MIGRATION_0058 = read('0058_import_allowance_events.sql');
const MIGRATION_0060 = read('0060_ingredient_binding_origin.sql');

describe('the bulk-import CHECK vocabularies are the code vocabularies', () => {
    it.each([
        ['recipe_imports.match_mode', 'CREATE TABLE recipe_imports', 'match_mode', MATCH_MODES],
        ['recipe_imports.visibility', 'CREATE TABLE recipe_imports', 'visibility', IMPORT_VISIBILITIES],
        ['recipe_import_items.stage', 'CREATE TABLE recipe_import_items', 'stage', IMPORT_STAGES],
        ['recipe_import_items.review', 'CREATE TABLE recipe_import_items', 'review', ITEM_REVIEWS],
        ['recipe_import_items.source_kind', 'CREATE TABLE recipe_import_items', 'source_kind', IMPORT_SOURCE_KINDS],
        ['recipe_import_items.visibility', 'CREATE TABLE recipe_import_items', 'visibility', IMPORT_VISIBILITIES],
        ['recipe_import_lines.matched_by', 'CREATE TABLE recipe_import_lines', 'matched_by', IMPORT_MATCHED_BY],
        ['recipe_import_lines.review', 'CREATE TABLE recipe_import_lines', 'review', IMPORT_LINE_REVIEWS],
    ] as const)('%s', (_name, table, column, vocabulary) => {
        expect(inListOf(MIGRATION_0059, table, column)).toStrictEqual(sorted(vocabulary));
    });

    /**
     * TEST-CHANGE (decisions/fromPersonImport-qse.md record 1): the statement vocabulary moved from two kinds to three, so the
     * 0059-only row is replaced by this one. A CHECK is restated by every migration that widens it and the LATEST statement
     * wins, found by scanning the migrations (never a hard-coded number), so a later narrowing is caught too.
     */
    it.each([
        ['statement_kind', 'IMPORT_STATEMENT_KINDS', IMPORT_STATEMENT_KINDS],
        ['channel', 'IMPORT_ITEM_CHANNELS', IMPORT_ITEM_CHANNELS],
    ] as const)(
        'recipe_import_items.%s: the latest migration that states the CHECK equals %s',
        (column, _name, list) => {
            const statements = checkStatements(column);

            expect(statements.length).toBeGreaterThan(0);
            expect(statements.at(-1)).toStrictEqual(sorted(list));
        },
    );

    it('recipe_import_items_statement_from_person: fromPerson carries no citation and no source kind', () => {
        const text = readdirSync(migrationsDir)
            .filter((file) => file.endsWith('.sql'))
            .map(read)
            .join('\n');
        const check =
            /ADD CONSTRAINT recipe_import_items_statement_from_person\s+CHECK \(([^;]*?)\)(?: NOT VALID)?;/u.exec(
                text,
            )?.[1];

        expect(check).toContain(`'fromPerson'`);
        expect(check).toContain('citation IS NULL');
        expect(check).toContain('source_kind IS NULL');
    });

    it('⛔ ingredients.bound_by is exactly BOUND_BY_VALUES (ADR-0072 §5: a one-way door for stored rows)', () => {
        const check = /CONSTRAINT ingredients_bound_by_check\s+CHECK \(bound_by IN \(([^)]*)\)\)/u.exec(MIGRATION_0060);
        const values = [...(check?.[1] ?? '').matchAll(/'([^']*)'/gu)].map((value) => value[1] ?? '').sort();

        expect(values.length).toBeGreaterThan(0);
        expect(values).toStrictEqual(sorted(BOUND_BY_VALUES));
    });
});

describe("the allowance ledger's channel CHECK is the channel vocabulary (0058)", () => {
    it('import_allowance_events.channel', () => {
        expect(inListOf(MIGRATION_0058, 'CREATE TABLE import_allowance_events', 'channel')).toStrictEqual(
            sorted(IMPORT_ALLOWANCE_CHANNELS),
        );
    });
});

describe('the drizzle mirror names the same vocabularies as the domain', () => {
    it('match modes and item reviews', () => {
        expect(sorted(IMPORT_MATCH_MODES)).toStrictEqual(sorted(MATCH_MODES));
        expect(sorted(IMPORT_ITEM_REVIEWS)).toStrictEqual(sorted(ITEM_REVIEWS));
    });
});

describe('the wire contract names the same vocabularies as the tables', () => {
    it('stages, review marks and match modes', () => {
        expect(sorted(importStageSchema.options)).toStrictEqual(sorted(IMPORT_STAGES));
        expect(sorted(importReviewMarkSchema.options)).toStrictEqual(sorted(IMPORT_ITEM_REVIEWS));
        expect(sorted(importMatchModeSchema.options)).toStrictEqual(sorted(IMPORT_MATCH_MODES));
    });

    it('the channels a create may say', () => {
        expect(sorted(importItemChannelSchema.options)).toStrictEqual(sorted(IMPORT_ITEM_CHANNELS));
    });

    it("⛔ the recipe line's boundBy (recipe-core), BOUND_BY_VALUES (the domain) and the CHECK are ONE set", () => {
        expect(sorted(boundBySchema.options)).toStrictEqual(sorted(BOUND_BY_VALUES));
    });
});

describe('the locator fires at deliberate violations', () => {
    const sql = `CREATE TABLE t (
    mode text NOT NULL CHECK (mode IN ('a', 'b')),
    other text CHECK (other IN ('x'))
);
CREATE TABLE u (
    mode text CHECK (mode IN ('z'))
);`;

    it('reads the named column of the named table, and no other', () => {
        expect(inListOf(sql, 'CREATE TABLE t', 'mode')).toStrictEqual(['a', 'b']);
        expect(inListOf(sql, 'CREATE TABLE u', 'mode')).toStrictEqual(['z']);
    });

    it('answers undefined for a column with no IN-list CHECK, so an assertion cannot pass over nothing', () => {
        expect(inListOf(sql, 'CREATE TABLE t', 'missing')).toBeUndefined();
        expect(inListOf(sql, 'CREATE TABLE nowhere', 'mode')).toBeUndefined();
    });

    it('detects a vocabulary that gained or lost a value on one side', () => {
        expect(inListOf(sql, 'CREATE TABLE t', 'mode')).not.toStrictEqual(sorted(['a']));
        expect(inListOf(sql, 'CREATE TABLE t', 'mode')).not.toStrictEqual(sorted(['a', 'b', 'c']));
    });
});
