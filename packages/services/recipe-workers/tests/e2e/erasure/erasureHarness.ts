/**
 * What an erasure e2e replaces around the REAL handler: the database connection (RDS-IAM in a deployed stage), the
 * CloudFront client and the S3 client's endpoint. Each factory is the body of a `vi.mock`.
 */
import type * as S3Module from '@aws-sdk/client-s3';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { vi } from 'vitest';

/** The `common/db.js` module over whatever handle the holder has at call time. */
export const holderDbModule = (holder: { db: NodePgDatabase | undefined }) => ({
    getRecipeDb: (): NodePgDatabase => {
        if (holder.db === undefined) {
            throw new Error('test setup: the recipe database handle was not initialised');
        }

        return holder.db;
    },
});

/** The CloudFront SDK, handing every command to `send`. */
export const cloudFrontModule = (send: (command: unknown) => unknown) => ({
    CloudFrontClient: vi.fn(function () {
        return { send };
    }),
    CreateInvalidationCommand: vi.fn(function (input: unknown) {
        return { input };
    }),
});

/** The S3 SDK with a client that always talks to LocalStack. */
export const localStackS3Module = (actual: typeof S3Module): typeof S3Module => {
    class LocalStackS3Client extends actual.S3Client {
        constructor(config: ConstructorParameters<typeof actual.S3Client>[0] = {}) {
            super({
                ...config,
                endpoint: process.env['S3_ENDPOINT'],
                forcePathStyle: true,
                region: process.env['AWS_REGION'] ?? 'us-east-1',
                credentials: { accessKeyId: 'test', secretAccessKey: 'test' },
            });
        }
    }

    return { ...actual, S3Client: LocalStackS3Client };
};
