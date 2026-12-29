/**
 * Each closed list of the public-version tables is one set: the list the code names and the newest SQL that states it.
 * The expected side is read from the migrations, never from the Drizzle mirror.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
    PUBLIC_VERSION_JOB_PATHS,
    PUBLIC_VERSION_JOB_REFUSALS,
    PUBLIC_VERSION_JOB_STATES,
    PUBLIC_VERSION_LIVE_JOB_STATES,
} from '@kitchensink/recipe-core/public-version/job-expiry';

import { SOURCE_RECORD_CLASSES, SOURCE_RECORD_CLASSIFICATIONS } from '../schema/recipeSourceRecords.js';
import { RECIPE_PUBLIC_CREDITS } from '../schema/recipes.js';

const migrationsDir = join(dirname(fileURLToPath(import.meta.url)), '../migrations');
const sql = readdirSync(migrationsDir)
    .filter((file) => file.endsWith('.sql'))
    .sort((a, b) => a.localeCompare(b))
    .map((file) => readFileSync(join(migrationsDir, file), 'utf8'))
    .join('\n');

/**
 * The quoted values of the last `IN (...)` list that `statement` captures, sorted. Pure.
 *
 * @param statement - A global pattern whose first group is the list.
 * @returns The values; empty when nothing matches, which no list equals.
 */
function newestList(statement: RegExp): string[] {
    const list = [...sql.matchAll(statement)].at(-1)?.[1] ?? '';

    return [...list.matchAll(/'([^']*)'/gu)].map((value) => value[1]).sort((a, b) => a.localeCompare(b));
}

const sorted = (values: readonly string[]): string[] => [...values].sort((a, b) => a.localeCompare(b));

describe('the closed lists of the public-version tables', () => {
    it.each([
        ['public_version_jobs_state_check', PUBLIC_VERSION_JOB_STATES],
        ['public_version_jobs_path_check', PUBLIC_VERSION_JOB_PATHS],
        ['public_version_jobs_refusal_check', PUBLIC_VERSION_JOB_REFUSALS],
        ['recipe_source_records_source_class_check', SOURCE_RECORD_CLASSES],
        ['recipe_source_records_classification_check', SOURCE_RECORD_CLASSIFICATIONS],
        ['recipes_public_credit_value', RECIPE_PUBLIC_CREDITS],
    ])('%s holds the list the code names', (name, list) => {
        const statement = new RegExp(`CONSTRAINT ${name}\\s+CHECK \\([a-z_]+ IN\\s*\\(([^)]*)\\)`, 'gu');

        expect(newestList(statement)).toStrictEqual(sorted(list));
    });

    it('a job in a live state can have no end time', () => {
        const statement = /CONSTRAINT public_version_jobs_live_has_no_end\s+CHECK \(state NOT IN \(([^)]*)\)/gu;

        expect(newestList(statement)).toStrictEqual(sorted(PUBLIC_VERSION_LIVE_JOB_STATES));
    });

    it('the live-job index covers the live states', () => {
        const statement =
            /public_version_jobs_live_page_idx ON public_version_jobs \(page_key\)\s+WHERE state IN \(([^)]*)\)/gu;

        expect(newestList(statement)).toStrictEqual(sorted(PUBLIC_VERSION_LIVE_JOB_STATES));
    });
});
