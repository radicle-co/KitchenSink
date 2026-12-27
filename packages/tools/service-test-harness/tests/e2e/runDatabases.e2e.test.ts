/**
 * `withRunDatabases` against a real PostgreSQL and a real LocalStack: what one run leaves behind, and what it must not touch.
 *
 * Each case plays a whole run, setup to teardown, with its own token. The suite's own run token is put back afterwards.
 */
import { CreateTableCommand, DynamoDBClient, ListTablesCommand } from '@aws-sdk/client-dynamodb';
import { CreateBucketCommand, ListBucketsCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { CreateQueueCommand, ListQueuesCommand, SQSClient } from '@aws-sdk/client-sqs';
import pg from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { DATABASE_ROLES } from '@kitchensink/db-schema-guard';

import { provisionRdsLikeDatabase, type RdsLikeDatabase } from '../../src/rdsLikeDatabase.js';
import {
    RUN_TOKEN_VARIABLE,
    runDatabaseName,
    runResourceName,
    runToken,
    runUniqueName,
    withRunDatabases,
} from '../../src/runDatabases.js';

const OWN_TOKEN = runToken();

describe('withRunDatabases', () => {
    let provisioned: RdsLikeDatabase;
    let master: pg.Pool;

    // The tier's pin sends these to LocalStack with the dummy key.
    const s3 = new S3Client({ forcePathStyle: true });
    const sqs = new SQSClient({});
    const dynamo = new DynamoDBClient({});

    /** The queues, buckets and tables on LocalStack whose names carry `token`. */
    async function carryingOnLocalStack(token: string): Promise<readonly string[]> {
        const { QueueUrls = [] } = await sqs.send(new ListQueuesCommand({}));
        const { Buckets = [] } = await s3.send(new ListBucketsCommand({}));
        const { TableNames = [] } = await dynamo.send(new ListTablesCommand({}));

        return [...QueueUrls, ...Buckets.map(({ Name = '' }) => Name), ...TableNames].filter((name) =>
            name.includes(token),
        );
    }

    /** The databases and roles on the server whose names carry `token`. */
    async function carrying(token: string): Promise<readonly string[]> {
        const found = await master.query<{ name: string }>(
            `SELECT datname AS name FROM pg_database WHERE strpos(datname, $1) > 0
             UNION ALL SELECT rolname FROM pg_roles WHERE strpos(rolname, $1) > 0 ORDER BY 1`,
            [token],
        );

        return found.rows.map(({ name }) => name);
    }

    /** What a suite does: one database, and one role that owns another. */
    async function createSome(): Promise<void> {
        await provisionRdsLikeDatabase({ roles: DATABASE_ROLES.food, database: runDatabaseName('harness_run') });

        const role = runUniqueName('harness_run_owner');

        await master.query(`CREATE ROLE "${role}" NOLOGIN`);
        await master.query(`GRANT "${role}" TO CURRENT_USER WITH SET TRUE`);
        await master.query(`CREATE DATABASE "${runUniqueName('harness_run_pr')}" OWNER "${role}"`);

        const bucket = runResourceName('harness-run');

        await sqs.send(new CreateQueueCommand({ QueueName: runResourceName('harness-run') }));
        await s3.send(new CreateBucketCommand({ Bucket: bucket }));
        // S3 refuses to delete a bucket that holds an object.
        await s3.send(new PutObjectCommand({ Bucket: bucket, Key: 'a/b.json', Body: '{}' }));
        await dynamo.send(
            new CreateTableCommand({
                TableName: runResourceName('harness-run'),
                KeySchema: [{ AttributeName: 'PK', KeyType: 'HASH' }],
                AttributeDefinitions: [{ AttributeName: 'PK', AttributeType: 'S' }],
                BillingMode: 'PAY_PER_REQUEST',
            }),
        );
    }

    beforeAll(async () => {
        provisioned = await provisionRdsLikeDatabase({
            roles: DATABASE_ROLES.food,
            database: runDatabaseName('harness_run_own'),
        });
        master = new pg.Pool({ connectionString: provisioned.masterUrl, max: 1 });
    });

    afterEach(() => {
        vi.unstubAllEnvs();
        expect(runToken()).toBe(OWN_TOKEN);
    });

    afterAll(async () => {
        await master.end();
        s3.destroy();
        sqs.destroy();
        dynamo.destroy();
    });

    /** Start a run whose token does not outlive the test. */
    async function start(prepare?: () => Promise<void>): Promise<{ token: string; teardown: () => Promise<void> }> {
        // Stubbing first is what lets `unstubAllEnvs` put this suite's own token back.
        vi.stubEnv(RUN_TOKEN_VARIABLE, OWN_TOKEN);

        const teardown = await withRunDatabases(prepare, ['s3', 'sqs', 'dynamodb'])();

        return { token: runToken(), teardown };
    }

    it('drops what this run named, open sessions and stored objects included, and nothing of another run’s', async () => {
        const other = await start(createSome);
        const run = await start(createSome);

        expect(run.token).not.toBe(other.token);
        expect(await carrying(run.token)).toHaveLength(3);
        expect(await carryingOnLocalStack(run.token)).toHaveLength(3);

        const open = new pg.Client({
            connectionString: provisioned.urlFor(DATABASE_ROLES.food.app, `harness_run_${run.token}_test`),
        });

        // The forced drop ends this session, which `pg` reports as an error on the idle client.
        open.on('error', () => undefined);
        await open.connect();

        await run.teardown();

        expect(await carrying(run.token)).toEqual([]);
        expect(await carryingOnLocalStack(run.token)).toEqual([]);
        expect(await carrying(other.token)).toHaveLength(3);
        expect(await carryingOnLocalStack(other.token)).toHaveLength(3);

        await other.teardown();

        expect(await carrying(other.token)).toEqual([]);
        expect(await carryingOnLocalStack(other.token)).toEqual([]);
        expect(await carrying(OWN_TOKEN)).toContain(provisioned.database);
    });

    it('drops the rest when one drop is refused, and fails the run', async () => {
        const run = await start(createSome);
        const stuck = `harness_run_pr_${run.token}`;
        const superuser = new pg.Pool({ connectionString: process.env['DATABASE_ADMIN_URL'], max: 1 });
        const exitCode = process.exitCode;

        try {
            // PostgreSQL refuses to drop a template database, FORCE or not.
            await superuser.query(`ALTER DATABASE "${stuck}" IS_TEMPLATE true`);

            await expect(run.teardown()).rejects.toThrow(/cannot drop a template database/u);

            expect(process.exitCode).toBe(1);
            expect(await carrying(run.token)).toEqual([`harness_run_owner_${run.token}`, stuck]);
            expect(await carryingOnLocalStack(run.token)).toEqual([]);
        } finally {
            process.exitCode = exitCode;
            await superuser.query(`ALTER DATABASE "${stuck}" IS_TEMPLATE false`);
            await run.teardown();
            await superuser.end();
        }

        expect(await carrying(run.token)).toEqual([]);
    });

    it('drops them from a process of its own when the run exits before its teardown', async () => {
        const before = process.listeners('exit');
        const run = await start(createSome);
        const onExit = process.listeners('exit').filter((listener) => !before.includes(listener));

        expect(onExit).toHaveLength(1);
        onExit.forEach((listener) => {
            listener(143);
        });

        await expect
            .poll(async () => [...(await carrying(run.token)), ...(await carryingOnLocalStack(run.token))], {
                timeout: 20_000,
                interval: 200,
            })
            .toEqual([]);
        await run.teardown();
        expect(process.listeners('exit')).toEqual(before);
    });

    it('drops what a failed setup created, and still reports the setup’s own error', async () => {
        let token = '';

        await expect(
            start(async () => {
                token = runToken();
                await createSome();
                throw new Error('the setup failed');
            }),
        ).rejects.toThrow('the setup failed');

        expect(token).toMatch(/^\d{16}$/u);
        expect(await carrying(token)).toEqual([]);
        expect(await carryingOnLocalStack(token)).toEqual([]);
    });
});
