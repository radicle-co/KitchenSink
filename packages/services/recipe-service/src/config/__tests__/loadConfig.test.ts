import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import { DEFAULT_REQUEST_TIMEOUT_MS } from '@kitchensink/recipe-service-client';

import {
    apiConfigSchema,
    MAX_POST_COMMIT_NUTRITION_TIMEOUT_MS,
    MAX_READ_NUTRITION_DEADLINE_MS,
    POST_COMMIT_RESPONSE_HEADROOM_MS,
    READ_RESPONSE_HEADROOM_MS,
} from '../config.types.js';
import { MAX_MATCH_SEARCH_TIMEOUT_MS } from '../matchBudget.js';
import { ConfigValidationError, isConfigValidationError, loadConfig, loadConfigWithSsm } from '../loadConfig.js';

// Mock the SSM client so the fallback path is exercised without any network / AWS credentials.
const ssmSend = vi.fn();

vi.mock('@aws-sdk/client-ssm', () => ({
    SSMClient: class {
        public send = ssmSend;
    },
    GetParametersCommand: class {
        public input: unknown;
        constructor(input: unknown) {
            this.input = input;
        }
    },
}));

/**
 * A minimal but fully-valid environment for {@link apiConfigSchema}: the required
 * Clerk/storage/database-connection values, relying on schema defaults for
 * everything else (port, pool, rate limits, etc.). The DB connection uses the
 * `DATABASE_URL` arm of the either/or union so the intersection resolves.
 */
const validEnv = (): Record<string, string> => ({
    NODE_ENV: 'production',
    CLERK_JWT_KEY: '-----BEGIN PUBLIC KEY-----abc-----END PUBLIC KEY-----',
    CLERK_AUTHORIZED_PARTIES: 'https://commise.app',
    S3_BUCKET_PHOTOS: 'commise-photos',
    S3_BUCKET_VERSIONS: 'commise-versions',
    MEDIA_CDN_URL: 'https://media.commise.app',
    MEDIA_DISTRIBUTION_ID: 'E1234567890',
    DATABASE_URL: 'postgres://recipe_app@localhost:5432/kitchensink_recipes',
    ACCOUNT_ERASURE_QUEUE_URL: 'https://sqs.us-east-1.amazonaws.com/000000000000/account-erasure',
    INGREDIENT_VERIFICATION_QUEUE_URL: 'https://sqs.us-east-1.amazonaws.com/000000000000/recipe-verification',
    RECIPE_PARSE_QUEUE_URL: 'https://sqs.us-east-1.amazonaws.com/000000000000/recipe-parse-line',
    FOOD_SERVICE_URL: 'https://food.commise.app',
});

describe('loadConfig', () => {
    it('parses a fully-valid environment into the typed config with defaults applied', () => {
        const config = loadConfig(apiConfigSchema, validEnv());

        expect(config.NODE_ENV).toBe('production');
        expect(config.CLERK_JWT_KEY).toContain('BEGIN PUBLIC KEY');
        expect(config.S3_BUCKET_PHOTOS).toBe('commise-photos');
        expect(config.MEDIA_CDN_URL).toBe('https://media.commise.app');
        // Defaults from the schema are materialized and coerced to their target types.
        expect(config.PORT).toBe(3000);
        expect(config.LOG_LEVEL).toBe('info');
        expect(config.SENTRY_DSN).toBe('');
        expect(config.DATABASE_POOL_SIZE).toBe(50);
        // The DATABASE_URL arm of the connection union is present.
        expect('DATABASE_URL' in config ? config.DATABASE_URL : undefined).toBe(
            'postgres://recipe_app@localhost:5432/kitchensink_recipes',
        );
    });

    it('throws ConfigValidationError (guarded by isConfigValidationError) when a required var is missing', () => {
        const env = validEnv();
        delete env['CLERK_JWT_KEY'];

        let caught: unknown;

        try {
            loadConfig(apiConfigSchema, env);
        } catch (error) {
            caught = error;
        }

        expect(isConfigValidationError(caught)).toBe(true);
        expect(caught).toBeInstanceOf(ConfigValidationError);
        expect((caught as ConfigValidationError).message).toContain('CLERK_JWT_KEY');
    });

    it('requires ACCOUNT_ERASURE_QUEUE_URL — a stage must not boot unable to dispatch a GDPR erasure', () => {
        const env = validEnv();
        delete env['ACCOUNT_ERASURE_QUEUE_URL'];

        expect(() => loadConfig(apiConfigSchema, env)).toThrow(ConfigValidationError);
        expect(() => loadConfig(apiConfigSchema, env)).toThrow(/ACCOUNT_ERASURE_QUEUE_URL/);
    });

    it('requires INGREDIENT_VERIFICATION_QUEUE_URL — a stage must not boot asking the gate nothing', () => {
        // ⛔ THE FAILURE THIS PREVENTS ALREADY HAPPENED ONCE. U11 shipped the verification gate's consumer —
        // Lambda, queue, DLQ, IAM grant, alarms, spend ledger — with nothing producing a message, and every
        // check in the repository stayed green. An OPTIONAL URL is how that returns: the service boots, saves
        // recipes and silently asks nobody. Same reasoning as FOOD_SERVICE_URL below, same conclusion.
        const env = validEnv();
        delete env['INGREDIENT_VERIFICATION_QUEUE_URL'];

        expect(() => loadConfig(apiConfigSchema, env)).toThrow(ConfigValidationError);
        expect(() => loadConfig(apiConfigSchema, env)).toThrow(/INGREDIENT_VERIFICATION_QUEUE_URL/);
    });

    it('requires FOOD_SERVICE_URL — a stage must not boot pointed at nothing (issue #120)', () => {
        // There is deliberately NO in-code default. The old `?? 'http://localhost:3002'` fallback meant a
        // deploy that forgot the variable shipped a service calling ITSELF on food's port, and the failure was
        // invisible: the gateway is total, so every ingredient typeahead silently answered nothing.
        const env = validEnv();
        delete env['FOOD_SERVICE_URL'];

        expect(() => loadConfig(apiConfigSchema, env)).toThrow(ConfigValidationError);
        expect(() => loadConfig(apiConfigSchema, env)).toThrow(/FOOD_SERVICE_URL/);
    });

    it('⛔ refuses a FOOD_CATALOG_TYPEAHEAD_TIMEOUT_MS at which the paste matcher could never start a wave (ADR-0071)', () => {
        // The matcher starts a wave only while two searches at this timeout still end before its tail. At 1 500 ms and
        // above NO wave ever started, and the paste matched nothing, silently. The ceiling is derived, not chosen.
        expect(
            loadConfig(apiConfigSchema, {
                ...validEnv(),
                FOOD_CATALOG_TYPEAHEAD_TIMEOUT_MS: String(MAX_MATCH_SEARCH_TIMEOUT_MS),
            }),
        ).toMatchObject({ FOOD_CATALOG_TYPEAHEAD_TIMEOUT_MS: MAX_MATCH_SEARCH_TIMEOUT_MS });
        expect(() =>
            loadConfig(apiConfigSchema, {
                ...validEnv(),
                FOOD_CATALOG_TYPEAHEAD_TIMEOUT_MS: String(MAX_MATCH_SEARCH_TIMEOUT_MS + 1),
            }),
        ).toThrow(/FOOD_CATALOG_TYPEAHEAD_TIMEOUT_MS/);
        expect(() => loadConfig(apiConfigSchema, { ...validEnv(), FOOD_CATALOG_TYPEAHEAD_TIMEOUT_MS: '5000' })).toThrow(
            /FOOD_CATALOG_TYPEAHEAD_TIMEOUT_MS.*paste matcher/s,
        );
    });

    it('bounds FOOD_NUTRITION_POST_COMMIT_TIMEOUT_MS so twice the ceiling plus headroom fits the recipe client deadline', () => {
        // One single-recipe lookup is at most TWO requests (one chunk + the authored call), so the worst a
        // committed write can wait on food is 2x this value — and that has to land inside the web/mobile client's
        // own per-attempt timeout, or a write that SUCCEEDED is reported to the cook as a failure.
        expect(2 * MAX_POST_COMMIT_NUTRITION_TIMEOUT_MS + POST_COMMIT_RESPONSE_HEADROOM_MS).toBeLessThanOrEqual(
            DEFAULT_REQUEST_TIMEOUT_MS,
        );

        expect(
            loadConfig(apiConfigSchema, { ...validEnv(), FOOD_NUTRITION_POST_COMMIT_TIMEOUT_MS: '1500' }),
        ).toMatchObject({ FOOD_NUTRITION_POST_COMMIT_TIMEOUT_MS: 1500 });
        expect(() =>
            loadConfig(apiConfigSchema, { ...validEnv(), FOOD_NUTRITION_POST_COMMIT_TIMEOUT_MS: '249' }),
        ).toThrow(/FOOD_NUTRITION_POST_COMMIT_TIMEOUT_MS/);
        expect(() =>
            loadConfig(apiConfigSchema, {
                ...validEnv(),
                FOOD_NUTRITION_POST_COMMIT_TIMEOUT_MS: String(MAX_POST_COMMIT_NUTRITION_TIMEOUT_MS + 1),
            }),
        ).toThrow(/FOOD_NUTRITION_POST_COMMIT_TIMEOUT_MS/);
    });

    it('bounds FOOD_NUTRITION_READ_DEADLINE_MS so the ceiling plus the read headroom fits the recipe client deadline', () => {
        // ⛔ The owner ruling (2026-09-13): the client keeps its 10 s, and the server's read budget on food must sit
        // comfortably inside it. The deadline is ONE bound over every request a read's lookup issues (chunks, waves,
        // the authored call), so the relation is the ceiling itself plus what the read does around the lookup —
        // not a multiple of it, which is what the per-request posture made it (8 s x 2 = 16 s).
        expect(MAX_READ_NUTRITION_DEADLINE_MS + READ_RESPONSE_HEADROOM_MS).toBeLessThanOrEqual(
            DEFAULT_REQUEST_TIMEOUT_MS,
        );

        expect(loadConfig(apiConfigSchema, { ...validEnv(), FOOD_NUTRITION_READ_DEADLINE_MS: '3000' })).toMatchObject({
            FOOD_NUTRITION_READ_DEADLINE_MS: 3000,
        });
        expect(() => loadConfig(apiConfigSchema, { ...validEnv(), FOOD_NUTRITION_READ_DEADLINE_MS: '249' })).toThrow(
            /FOOD_NUTRITION_READ_DEADLINE_MS/,
        );
        expect(() =>
            loadConfig(apiConfigSchema, {
                ...validEnv(),
                FOOD_NUTRITION_READ_DEADLINE_MS: String(MAX_READ_NUTRITION_DEADLINE_MS + 1),
            }),
        ).toThrow(/FOOD_NUTRITION_READ_DEADLINE_MS/);
    });

    it('rejects a FOOD_SERVICE_URL that is not an absolute URL', () => {
        const env = validEnv();
        env['FOOD_SERVICE_URL'] = 'food-pr-73.commise.app';

        expect(() => loadConfig(apiConfigSchema, env)).toThrow(/FOOD_SERVICE_URL/);
    });

    it.each(['ssm', 'ssmFallback', 'environment'])(
        'validates synchronously even when the environment holds a key named %s',
        (key) => {
            const config = loadConfig(apiConfigSchema, { ...validEnv(), [key]: 'anything' });

            expect(config).not.toBeInstanceOf(Promise);
            expect(config.PORT).toBe(3000);
        },
    );

    it('has NO FOOD_SERVICE_TOKEN concept — food is called with the caller’s own Clerk token', () => {
        // A static env bearer cannot satisfy food's Clerk verifier (session tokens live ~60s), so the variable
        // is gone rather than left as a decoy for someone to "wire up". Setting it is simply ignored.
        const config = loadConfig(apiConfigSchema, { ...validEnv(), FOOD_SERVICE_TOKEN: 'static-token' });

        expect('FOOD_SERVICE_TOKEN' in config).toBe(false);
    });

    describe('TEST_PRINCIPAL_CONTAINMENT (ADR-0040)', () => {
        it('⛔ defaults to `enforce` when unset — a stage that forgets the variable is contained, never leaking', () => {
            expect(loadConfig(apiConfigSchema, validEnv()).TEST_PRINCIPAL_CONTAINMENT).toBe('enforce');
        });

        it.each(['enforce', 'off'] as const)('accepts `%s`', (mode) => {
            expect(
                loadConfig(apiConfigSchema, { ...validEnv(), TEST_PRINCIPAL_CONTAINMENT: mode })
                    .TEST_PRINCIPAL_CONTAINMENT,
            ).toBe(mode);
        });

        it.each(['OFF', 'false', 'disabled', ''])('⛔ refuses `%s` rather than guessing what it meant', (mode) => {
            // A typo must fail the boot, not silently select either mode: `off` on production is the leak this
            // switch exists to prevent, and `enforce` on sandbox breaks every co-author flow.
            expect(() => loadConfig(apiConfigSchema, { ...validEnv(), TEST_PRINCIPAL_CONTAINMENT: mode })).toThrow(
                ConfigValidationError,
            );
        });
    });

    it('throws ConfigValidationError on an invalid value', () => {
        const env = validEnv();
        env['NODE_ENV'] = 'banana';
        env['MEDIA_CDN_URL'] = 'not-a-url';

        expect(() => loadConfig(apiConfigSchema, env)).toThrow(ConfigValidationError);

        try {
            loadConfig(apiConfigSchema, env);
            expect.unreachable('loadConfig should have thrown');
        } catch (error) {
            expect(isConfigValidationError(error)).toBe(true);
            const message = (error as ConfigValidationError).message;
            expect(message).toContain('NODE_ENV');
            expect(message).toContain('MEDIA_CDN_URL');
        }
    });

    it('aggregates every offending key into the error message and issues list', () => {
        const env = validEnv();
        delete env['CLERK_JWT_KEY'];
        delete env['S3_BUCKET_PHOTOS'];
        delete env['S3_BUCKET_VERSIONS'];

        try {
            loadConfig(apiConfigSchema, env);
            expect.unreachable('loadConfig should have thrown');
        } catch (error) {
            expect(isConfigValidationError(error)).toBe(true);
            const configError = error as ConfigValidationError;

            const offendingKeys = configError.issues.map((issue) => String(issue.path[0]));
            expect(offendingKeys).toContain('CLERK_JWT_KEY');
            expect(offendingKeys).toContain('S3_BUCKET_PHOTOS');
            expect(offendingKeys).toContain('S3_BUCKET_VERSIONS');
            expect(configError.issues.length).toBeGreaterThanOrEqual(3);

            expect(configError.message).toContain('CLERK_JWT_KEY');
            expect(configError.message).toContain('S3_BUCKET_PHOTOS');
            expect(configError.message).toContain('S3_BUCKET_VERSIONS');
        }
    });

    /**
     * ADR-0064: the media CDN is where every stored photo is read from, and its distribution is what a delete or an
     * erasure must purge. A deployed task with either missing would serve URLs that do not resolve, or erase a photo
     * and leave it cached, so a deployed boot REFUSES. Locally neither is needed: the CDN URL falls back to the
     * LocalStack bucket in path style, and an unset distribution makes invalidation a logged no-op.
     */
    describe('media delivery (ADR-0064)', () => {
        it.each(['production', 'staging'])('%s refuses to boot without MEDIA_CDN_URL', (nodeEnv) => {
            const env: Record<string, string> = { ...validEnv(), NODE_ENV: nodeEnv };
            delete env['MEDIA_CDN_URL'];

            expect(() => loadConfig(apiConfigSchema, env)).toThrow(/MEDIA_CDN_URL/u);
        });

        it.each(['production', 'staging'])('%s refuses to boot without MEDIA_DISTRIBUTION_ID', (nodeEnv) => {
            const env: Record<string, string> = { ...validEnv(), NODE_ENV: nodeEnv };
            delete env['MEDIA_DISTRIBUTION_ID'];

            expect(() => loadConfig(apiConfigSchema, env)).toThrow(/MEDIA_DISTRIBUTION_ID/u);
        });

        it('treats a blank value as absent when deployed', () => {
            const env = { ...validEnv(), MEDIA_CDN_URL: '' };

            expect(() => loadConfig(apiConfigSchema, env)).toThrow(/MEDIA_CDN_URL/u);
        });

        it('locally, falls back to the LocalStack bucket in path style (an unsigned URL)', () => {
            const env: Record<string, string> = {
                ...validEnv(),
                NODE_ENV: 'development',
                S3_ENDPOINT: 'http://localhost:4566',
                S3_BUCKET_PHOTOS: 'commise-photos',
            };
            delete env['MEDIA_CDN_URL'];
            delete env['MEDIA_DISTRIBUTION_ID'];

            const config = loadConfig(apiConfigSchema, env);

            expect(config.MEDIA_CDN_URL).toBe('http://localhost:4566/commise-photos');
            expect(config.MEDIA_DISTRIBUTION_ID).toBeUndefined();
        });

        /**
         * A blank value is ABSENT, as the module documents: a `.env` template with `MEDIA_DISTRIBUTION_ID=` is a common
         * shape, and `.url()` / `.min(1)` rejected the empty string before the fallback could run.
         */
        it('locally, a blank MEDIA_CDN_URL and MEDIA_DISTRIBUTION_ID boot as absent', () => {
            const env: Record<string, string> = {
                ...validEnv(),
                NODE_ENV: 'development',
                S3_ENDPOINT: 'http://localhost:4566',
                S3_BUCKET_PHOTOS: 'commise-photos',
                MEDIA_CDN_URL: '',
                MEDIA_DISTRIBUTION_ID: '',
            };

            const config = loadConfig(apiConfigSchema, env);

            expect(config.MEDIA_CDN_URL).toBe('http://localhost:4566/commise-photos');
            expect(config.MEDIA_DISTRIBUTION_ID).toBeUndefined();
        });

        it('when deployed, a blank MEDIA_DISTRIBUTION_ID is still refused by name', () => {
            const env = { ...validEnv(), MEDIA_DISTRIBUTION_ID: '' };

            expect(() => loadConfig(apiConfigSchema, env)).toThrow(/MEDIA_DISTRIBUTION_ID is required/u);
        });

        it('locally, a configured MEDIA_CDN_URL wins over the fallback', () => {
            const env = { ...validEnv(), NODE_ENV: 'development', S3_ENDPOINT: 'http://localhost:4566' };

            expect(loadConfig(apiConfigSchema, env).MEDIA_CDN_URL).toBe('https://media.commise.app');
        });
    });

    describe('azp enforcement mode', () => {
        it('loads in pattern mode when CLERK_AZP_PATTERN replaces the list (non-prod)', () => {
            // Annotated: spreading `validEnv()`'s index signature into a literal with explicit keys
            // drops it, so an un-annotated `env` cannot be indexed (or `delete`d) by an arbitrary key.
            const env: Record<string, string> = {
                ...validEnv(),
                NODE_ENV: 'staging',
                CLERK_AZP_PATTERN: 'sandbox.commise.app',
            };
            delete env['CLERK_AUTHORIZED_PARTIES'];

            const config = loadConfig(apiConfigSchema, env);

            expect(config.CLERK_AZP_PATTERN).toBe('sandbox.commise.app');
            expect(config.CLERK_AUTHORIZED_PARTIES).toBeUndefined();
        });

        it('rejects setting BOTH the azp list and the pattern (ambiguous)', () => {
            const env = { ...validEnv(), NODE_ENV: 'staging', CLERK_AZP_PATTERN: 'sandbox.commise.app' };

            expect(() => loadConfig(apiConfigSchema, env)).toThrow();
        });

        it('rejects setting NEITHER the azp list nor the pattern (fail-open guard)', () => {
            const env: Record<string, string> = { ...validEnv(), NODE_ENV: 'staging' };
            delete env['CLERK_AUTHORIZED_PARTIES'];

            expect(() => loadConfig(apiConfigSchema, env)).toThrow();
        });

        it('rejects CLERK_AZP_PATTERN in production (prod uses exact-match)', () => {
            const env: Record<string, string> = { ...validEnv(), CLERK_AZP_PATTERN: 'sandbox.commise.app' };
            delete env['CLERK_AUTHORIZED_PARTIES'];

            expect(() => loadConfig(apiConfigSchema, env)).toThrow();
        });
    });
});

/**
 * SSM-fallback path (T017): when `ssmFallback` is enabled and a required var is absent from the
 * environment, the loader resolves it from AWS SSM Parameter Store at `/{prefix}/{environment}/{KEY}`
 * and re-validates. The async overload reads `process.env`, so each case snapshots + restores it.
 */
describe('loadConfig — SSM fallback', () => {
    const savedEnv = { ...process.env };

    beforeEach(() => {
        ssmSend.mockReset();

        // Seed process.env with a fully-valid environment, then remove one required var per case.
        for (const [key, value] of Object.entries(validEnv())) {
            process.env[key] = value;
        }
    });

    afterEach(() => {
        for (const key of Object.keys(process.env)) {
            if (!(key in savedEnv)) {
                delete process.env[key];
            }
        }

        for (const [key, value] of Object.entries(savedEnv)) {
            process.env[key] = value;
        }
    });

    it('resolves a missing required var from SSM and returns the merged, validated config', async () => {
        delete process.env['CLERK_JWT_KEY'];
        ssmSend.mockResolvedValue({
            Parameters: [
                {
                    Name: '/commise/production/CLERK_JWT_KEY',
                    Value: '-----BEGIN PUBLIC KEY-----ssm-----END PUBLIC KEY-----',
                },
            ],
        });

        const config = await loadConfigWithSsm(apiConfigSchema, {
            ssmFallback: true,
            ssm: { prefix: '/commise', region: 'us-east-1', withDecryption: true, cacheTtlSeconds: 0 },
            environment: 'production',
        });

        expect(ssmSend).toHaveBeenCalledOnce();
        // The missing key was requested from SSM at the namespaced path.
        const command = ssmSend.mock.calls[0]![0] as { input: { Names: string[]; WithDecryption?: boolean } };
        expect(command.input.Names).toContain('/commise/production/CLERK_JWT_KEY');
        expect(command.input.WithDecryption).toBe(true);
        // The value fetched from SSM is present in the validated config.
        expect(config.CLERK_JWT_KEY).toContain('ssm');
        expect(config.NODE_ENV).toBe('production');
    });

    it('does not touch SSM when the environment already validates', async () => {
        const config = await loadConfigWithSsm(apiConfigSchema, {
            ssmFallback: true,
            ssm: { prefix: '/commise', region: 'us-east-1', withDecryption: true, cacheTtlSeconds: 0 },
            environment: 'production',
        });

        expect(ssmSend).not.toHaveBeenCalled();
        expect(config.S3_BUCKET_PHOTOS).toBe('commise-photos');
    });

    it('still throws ConfigValidationError when SSM cannot supply the missing var', async () => {
        delete process.env['CLERK_JWT_KEY'];
        ssmSend.mockResolvedValue({ Parameters: [] });

        let caught: unknown;

        try {
            await loadConfigWithSsm(apiConfigSchema, {
                ssmFallback: true,
                ssm: { prefix: '/commise', region: 'us-east-1', withDecryption: true, cacheTtlSeconds: 0 },
                environment: 'production',
            });
        } catch (error) {
            caught = error;
        }

        expect(isConfigValidationError(caught)).toBe(true);
        expect((caught as ConfigValidationError).message).toContain('CLERK_JWT_KEY');
    });
});

describe('the paste switch (`IMPORT_PASTE_MODE`)', () => {
    it.each(['closed', 'granted', 'open'])('reads %s', (mode) => {
        expect(loadConfig(apiConfigSchema, { ...validEnv(), IMPORT_PASTE_MODE: mode }).IMPORT_PASTE_MODE).toBe(mode);
    });

    it.each([
        ['absent', undefined],
        ['the wrong case', 'OPEN'],
        ['empty', ''],
        ['unknown', 'yes'],
    ])('is closed when the value is %s, and the service still starts', (_label, value) => {
        const env = value === undefined ? validEnv() : { ...validEnv(), IMPORT_PASTE_MODE: value };

        expect(loadConfig(apiConfigSchema, env).IMPORT_PASTE_MODE).toBe('closed');
    });
});
