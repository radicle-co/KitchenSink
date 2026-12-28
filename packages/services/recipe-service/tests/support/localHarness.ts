/**
 * The recipe service's LOCAL e2e harness (`docs/CODING_STANDARDS.md` §7.1a), which `tests/e2e/globalSetup.ts` runs
 * ONCE per test process, before any spec file. It prepares the external dependencies (Docker Postgres +
 * LocalStack from `compose.test.yml`):
 *
 *   1. Provision the test Postgres under the production role model (ADR-0039) and migrate it with the
 *      service's OWN runner as `recipe_migrator`, so the tier's schema is built the way a stage's is. With no
 *      `DATABASE_ADMIN_URL` this throws, so a run with no database fails before any suite instead of skipping.
 *   2. Wait for LocalStack to be reachable, then create this run's S3 buckets.
 *   3. Create this run's SQS queues, which the erasure, verification and parse suites drive.
 *   4. Seed the deterministic dataset via the shared `src/database/seed.ts` module (T096) — the ONE
 *      authoritative "seeded world" (ingredient catalog + recipes + collection), idempotent via
 *      `ON CONFLICT DO NOTHING` — that later specs rely on when they don't manage their own fixtures.
 *
 * Every database, bucket and queue carries this run's token, so runs share one server and one LocalStack
 * (`@kitchensink/service-test-harness`'s `runDatabases.ts`), and the run's teardown deletes them.
 */
import { setTimeout as sleep } from 'node:timers/promises';

import { CreateBucketCommand, S3Client } from '@aws-sdk/client-s3';
import { CreateQueueCommand, SQSClient } from '@aws-sdk/client-sqs';
import pg from 'pg';

import {
    provisionRoleDatabase,
    roleDatabase,
    runResourceName,
    type RoleDatabaseSpec,
} from '@kitchensink/service-test-harness';
import { localE2eAwsPin } from '@kitchensink/service-test-harness/local-aws-pin';

import { seed } from '../../src/database/seed.js';

// Re-exported so the specs that reference the seeded world import it from one place. The authoritative
// definitions live in `src/database/seed.ts` (the T096 seed module this setup now drives); forwarding
// them here keeps a single source of truth while leaving those specs' import paths unchanged.
export { SEED_INGREDIENTS, SEED_OWNER_FREE } from '../../src/database/seed.js';

/** LocalStack, the address the tier's pin gives every suite and the teardown deletes from. */
export const { endpoint: LOCALSTACK_ENDPOINT } = localE2eAwsPin(process.env);

/** The prefixes of the buckets the app stores into. */
const BUCKETS = { photos: 'commise-photos', versions: 'commise-versions' } as const;

/** This run's recipe-photo bucket (`S3_BUCKET_PHOTOS`). @returns Its name. @sideEffect Reads the environment. */
export const photosBucket = (): string => runResourceName(BUCKETS.photos);

/** This run's version-archive bucket (`S3_BUCKET_VERSIONS`). @returns Its name. @sideEffect Reads the environment. */
export const versionsBucket = (): string => runResourceName(BUCKETS.versions);

/** The prefixes of the queues the app sends to. Each of their URLs is a boot precondition of the app under test. */
const QUEUES = {
    erasure: 'account-erasure',
    verification: 'recipe-verification',
    parse: 'recipe-parse-line',
} as const;

/**
 * LocalStack's fixed default AWS account id. Not a secret and not configurable — it is the constant
 * LocalStack namespaces every queue URL under.
 */
const LOCALSTACK_ACCOUNT_ID = '000000000000';

/**
 * The URL of one of this run's queues, for the booted app and the specs alike, so the two can never address
 * different queues.
 *
 * Deliberately PATH-STYLE (`{endpoint}/{account}/{name}`) rather than the URL `CreateQueue` returns
 * (`http://sqs.us-east-1.localhost.localstack.cloud:4566/...`), which depends on `localhost.localstack.cloud`
 * resolving. LocalStack resolves a queue from the URL's path, so it accepts either.
 *
 * @param queue - Which queue.
 * @returns Its URL.
 * @sideEffect Reads the environment.
 */
const queueUrl = (queue: keyof typeof QUEUES): string =>
    `${LOCALSTACK_ENDPOINT}/${LOCALSTACK_ACCOUNT_ID}/${runResourceName(QUEUES[queue])}`;

/** The account-erasure queue (`ACCOUNT_ERASURE_QUEUE_URL`). @returns Its URL. @sideEffect Reads the environment. */
export const erasureQueueUrl = (): string => queueUrl('erasure');

/**
 * The ingredient-verification queue (`INGREDIENT_VERIFICATION_QUEUE_URL`, ADR-0024).
 *
 * @returns Its URL.
 * @sideEffect Reads the environment.
 */
export const verificationQueueUrl = (): string => queueUrl('verification');

/** The parse-line queue (`RECIPE_PARSE_QUEUE_URL`). @returns Its URL. @sideEffect Reads the environment. */
export const parseQueueUrl = (): string => queueUrl('parse');

/** Poll `predicate` until it resolves truthy or the deadline passes. */
async function waitFor(label: string, timeoutMs: number, predicate: () => Promise<boolean>): Promise<void> {
    const deadline = Date.now() + timeoutMs;

    for (;;) {
        try {
            if (await predicate()) {
                return;
            }
        } catch {
            // Swallow — a not-yet-ready dependency throws (ECONNREFUSED etc.); retry until the deadline.
        }

        if (Date.now() >= deadline) {
            throw new Error(`Timed out after ${timeoutMs}ms waiting for ${label}.`);
        }

        await sleep(500);
    }
}

/**
 * Wait for LocalStack to accept requests, then create this run's buckets and queues.
 *
 * Static `test` credentials mirror `createSqsErasureQueue`'s LocalStack branch, so the harness is
 * self-contained rather than depending on ambient host AWS config.
 *
 * @sideEffect Network calls to LocalStack; creates buckets and queues.
 */
async function provisionLocalStack(): Promise<void> {
    await waitFor(`LocalStack at ${LOCALSTACK_ENDPOINT}`, 60_000, async () => {
        const response = await fetch(`${LOCALSTACK_ENDPOINT}/_localstack/health`);

        return response.ok;
    });

    const config = {
        endpoint: LOCALSTACK_ENDPOINT,
        region: 'us-east-1',
        credentials: { accessKeyId: 'test', secretAccessKey: 'test' },
    };
    const s3 = new S3Client({ ...config, forcePathStyle: true });
    const sqs = new SQSClient(config);

    try {
        for (const prefix of Object.values(BUCKETS)) {
            await s3.send(new CreateBucketCommand({ Bucket: runResourceName(prefix) }));
        }

        for (const prefix of Object.values(QUEUES)) {
            await sqs.send(new CreateQueueCommand({ QueueName: runResourceName(prefix) }));
        }
    } finally {
        s3.destroy();
        sqs.destroy();
    }
}

/**
 * Prepare the harness for one database: provision, migrate and seed it, then the S3 buckets and SQS queues.
 *
 * @param spec - The database to build.
 *
 * @sideEffect Network + database I/O as described above.
 */
export async function prepareHarness(spec: RoleDatabaseSpec): Promise<void> {
    // The production role model + the service's OWN runner, as `recipe_migrator` (ADR-0039). First, because it
    // is what refuses a run with no `DATABASE_ADMIN_URL`. The seed then runs as `recipe_app`: DML is all a seed
    // has ever needed, and running it as the subject proves that.
    await provisionRoleDatabase(spec);
    await provisionLocalStack();

    const pool = new pg.Pool({ connectionString: roleDatabase(spec).appUrl });

    try {
        await waitFor(`Postgres at ${spec.database}`, 60_000, async () => {
            await pool.query('SELECT 1');

            return true;
        });

        await seed(pool);
    } finally {
        await pool.end();
    }
}
