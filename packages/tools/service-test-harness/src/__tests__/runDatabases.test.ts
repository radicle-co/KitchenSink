import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DATABASE_ROLES } from '@kitchensink/db-schema-guard';

import { provisionRdsLikeDatabase } from '../rdsLikeDatabase.js';
import {
    RUN_TOKEN_VARIABLE,
    isUnownedDatabaseNameError,
    mintRunToken,
    runDatabaseName,
    runResourceName,
    runToken,
    runUniqueName,
} from '../runDatabases.js';

const TOKEN = '1797900000123456';

describe('the names of one LOCAL e2e run', () => {
    beforeEach(() => {
        vi.stubEnv(RUN_TOKEN_VARIABLE, TOKEN);
    });

    afterEach(() => {
        vi.unstubAllEnvs();
    });

    it('carry the run’s token, and a database keeps the `_test` suffix that marks it throwaway', () => {
        expect(runDatabaseName('food_e2e')).toBe(`food_e2e_${TOKEN}_test`);
        expect(runUniqueName('ksb_food_owner')).toBe(`ksb_food_owner_${TOKEN}`);
    });

    it('can be a real per-PR name, whose suffix is digits only', () => {
        expect(runUniqueName('kitchensink_food_pr')).toMatch(/^kitchensink_food_pr_\d+$/u);
    });

    it('⛔ are refused past 63 bytes, where PostgreSQL would cut the token off without an error', () => {
        const longest = 'x'.repeat(63 - TOKEN.length - 1);

        expect(runUniqueName(longest)).toHaveLength(63);
        expect(() => runUniqueName(`${longest}x`)).toThrow(/63/u);
    });

    it('are legal for a bucket, a queue and a table alike, which PostgreSQL’s underscore is not', () => {
        expect(runResourceName('recipe-parse-line')).toBe(`recipe-parse-line-${TOKEN}`);
        expect(() => runResourceName('recipe_parse')).toThrow(/recipe_parse/u);
        expect(() => runResourceName('Recipe')).toThrow(/Recipe/u);
        expect(() => runResourceName('')).toThrow(/lower-case/u);
    });

    it('⛔ are refused past the 63 characters a bucket’s name can have', () => {
        const longest = 'x'.repeat(63 - TOKEN.length - 1);

        expect(runResourceName(longest)).toHaveLength(63);
        expect(() => runResourceName(`${longest}x`)).toThrow(/63/u);
    });

    it.each(['', 'not-a-token', '123'])('⛔ are refused when the run has no token (%j)', (value) => {
        vi.stubEnv(RUN_TOKEN_VARIABLE, value);

        expect(() => runToken()).toThrow(/withRunDatabases/u);
        expect(() => runDatabaseName('food_e2e')).toThrow(/withRunDatabases/u);
        expect(() => runResourceName('food-e2e')).toThrow(/withRunDatabases/u);
    });

    it('⛔ are the only ones the fixture creates: a fixed name is refused before it connects', async () => {
        vi.stubEnv('DATABASE_ADMIN_URL', '');

        const refused = await provisionRdsLikeDatabase({
            roles: DATABASE_ROLES.food,
            database: 'food_e2e_test',
        }).catch((error: unknown) => error);

        expect(isUnownedDatabaseNameError(refused)).toBe(true);
    });
});

describe('mintRunToken', () => {
    it('gives a fixed-width run of digits, different each time', () => {
        const tokens = Array.from({ length: 50 }, () => mintRunToken());

        expect(tokens.every((token) => /^\d{16}$/u.test(token))).toBe(true);
        expect(new Set(tokens).size).toBeGreaterThan(45);
    });
});
