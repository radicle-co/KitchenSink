/**
 * @module dropRunLocalStack — deletes the queues, buckets and tables of ONE LOCAL e2e run, by its token
 * (`runDatabases.ts`).
 *
 * ⛔ It runs in vitest's main process and in a process of its own, where no tier's `test.env` pin applies. So every
 * client here states the pin itself (`localAwsPin.ts`): the loopback endpoint and the dummy key. A default client would
 * read the developer's own profile and list a real account.
 *
 * Each SDK client loads only when its service is asked for: every suite imports the harness, and few need all three.
 *
 * It imports through the package's `#` map, because plain Node loads it (`dropRunDatabases.ts`).
 */
import { localE2eAwsPin } from '#localAwsPin';

/** One resource, and how to delete it. */
interface Droppable {
    readonly name: string;
    readonly drop: () => Promise<unknown>;
}

/** How a client reaches LocalStack. */
interface LocalStackClientConfig {
    readonly endpoint: string;
    readonly region: string;
    readonly credentials: { readonly accessKeyId: string; readonly secretAccessKey: string };
}

/** Everything on one LocalStack service, by service. */
const SERVICES = {
    sqs: async (config: LocalStackClientConfig) => {
        const { DeleteQueueCommand, SQSClient, paginateListQueues } = await import('@aws-sdk/client-sqs');
        const client = new SQSClient(config);
        const resources: Droppable[] = [];

        // SQS gives a next page only to a request that states its page size.
        for await (const { QueueUrls = [] } of paginateListQueues({ client, pageSize: 1000 }, {})) {
            resources.push(
                ...QueueUrls.map((QueueUrl) => ({
                    name: QueueUrl.slice(QueueUrl.lastIndexOf('/') + 1),
                    drop: () => client.send(new DeleteQueueCommand({ QueueUrl })),
                })),
            );
        }

        return resources;
    },
    s3: async (config: LocalStackClientConfig) => {
        const { DeleteBucketCommand, DeleteObjectsCommand, S3Client, paginateListBuckets, paginateListObjectsV2 } =
            await import('@aws-sdk/client-s3');
        const client = new S3Client({ ...config, forcePathStyle: true });
        const resources: Droppable[] = [];

        /** S3 refuses to delete a bucket that holds an object. */
        const empty = async (Bucket: string): Promise<void> => {
            for await (const { Contents = [] } of paginateListObjectsV2({ client }, { Bucket })) {
                if (Contents.length > 0) {
                    const Objects = Contents.map(({ Key }) => ({ Key }));

                    await client.send(new DeleteObjectsCommand({ Bucket, Delete: { Objects, Quiet: true } }));
                }
            }
        };

        for await (const { Buckets = [] } of paginateListBuckets({ client }, {})) {
            resources.push(
                ...Buckets.map(({ Name = '' }) => ({
                    name: Name,
                    drop: async () => {
                        await empty(Name);
                        await client.send(new DeleteBucketCommand({ Bucket: Name }));
                    },
                })),
            );
        }

        return resources;
    },
    dynamodb: async (config: LocalStackClientConfig) => {
        const { DeleteTableCommand, DynamoDBClient, paginateListTables } = await import('@aws-sdk/client-dynamodb');
        const client = new DynamoDBClient(config);
        const resources: Droppable[] = [];

        for await (const { TableNames = [] } of paginateListTables({ client }, {})) {
            resources.push(
                ...TableNames.map((TableName) => ({
                    name: TableName,
                    drop: () => client.send(new DeleteTableCommand({ TableName })),
                })),
            );
        }

        return resources;
    },
} satisfies Record<string, (config: LocalStackClientConfig) => Promise<readonly Droppable[]>>;

/** Whether `error` says that no server listens on the endpoint. Pure. */
const isNothingListening = (error: unknown): boolean =>
    error instanceof Error && 'code' in error && error.code === 'ECONNREFUSED';

/** A LocalStack service a run can create something on. */
export type LocalStackService = keyof typeof SERVICES;

/**
 * Whether this module can delete from `service`.
 *
 * @param service - A service's name.
 * @returns Whether it is one of {@link LocalStackService}. Pure.
 */
export function isLocalStackService(service: string): service is LocalStackService {
    return Object.hasOwn(SERVICES, service);
}

/**
 * Delete every queue, bucket and table whose name carries `token`. One refused delete does not stop the others.
 *
 * When nothing listens on the endpoint, it warns and does not fail: most suites of a tier need only PostgreSQL, and a
 * suite that needs LocalStack fails by itself.
 *
 * @param token - The run's token, already checked to be a whole one.
 * @param services - Where to look.
 * @throws {AggregateError} naming what could not be checked or deleted.
 * @sideEffect Deletes on the LocalStack that `AWS_ENDPOINT_URL` names, or the default one.
 */
export async function dropRunLocalStack(token: string, services: readonly LocalStackService[]): Promise<void> {
    const { endpoint, env } = localE2eAwsPin(process.env);
    const config: LocalStackClientConfig = {
        endpoint,
        region: env['AWS_REGION'],
        credentials: { accessKeyId: env['AWS_ACCESS_KEY_ID'], secretAccessKey: env['AWS_SECRET_ACCESS_KEY'] },
    };

    const drops = await Promise.allSettled(
        services.map(async (service) => {
            const own = (await SERVICES[service](config)).filter(({ name }) => name.includes(token));
            const refused = (await Promise.allSettled(own.map(async ({ drop }) => drop()))).flatMap((each, index) =>
                each.status === 'rejected' ? [`${own[index].name}: ${String(each.reason)}`] : [],
            );

            if (refused.length > 0) {
                throw new Error(refused.join('; '));
            }
        }),
    );

    if (drops.some((each) => each.status === 'rejected' && isNothingListening(each.reason))) {
        console.warn(`run ${token}: nothing listens on ${endpoint}, so nothing was deleted there`);
    }

    const failures = drops.flatMap((each, index) =>
        each.status === 'rejected' && !isNothingListening(each.reason)
            ? [`${services[index]}: ${String(each.reason)}`]
            : [],
    );

    if (failures.length > 0) {
        throw new AggregateError(
            failures,
            `run ${token} could not check or delete on ${endpoint}: ${failures.join('; ')}`,
        );
    }
}
