/**
 * The message-substrate table, DERIVED FROM ONE SHARED SHAPE, for the integration tier (plan U5/U6).
 *
 * ## Why this does not transcribe the key schema
 *
 * The integration suite's whole claim is that the adapter and the infrastructure agree. Hand-copying
 * `PK`/`SK`/`ttl` into a `CreateTableCommand` here would make that claim circular: the test would create the
 * table the adapter expects and then discover, unsurprisingly, that the adapter can write to it. Renaming a
 * key in `FoodServiceStack` would leave every test green while production `PutItem`s failed with
 * `ValidationException: One of the required keys was not given a value`.
 *
 * ⚠️ It USED to synthesize the real stack and read the table out of the template, which kept the two in step
 * by construction. That is no longer possible — see the note below — so the anti-circularity property is
 * preserved by INVERSION instead: both this file and the stack read `messageTableShape` from
 * `@kitchensink/messaging`, and `FoodServiceStack.test.ts` asserts on the CDK side that the synthesized
 * table still matches it. A key rename fails there, next to the stack that caused it.
 *
 * ## The one place a translation is unavoidable
 *
 * CloudFormation folds TTL into the table resource (`TimeToLiveSpecification`); the DynamoDB *API* does not
 * — `CreateTable` has no such parameter and TTL is a separate `UpdateTimeToLive` call. `StreamSpecification`
 * differs too: CFN infers `StreamEnabled` from the presence of a view type, the API demands it explicitly.
 * Both translations are mechanical and are done here, once, rather than in each spec.
 *
 * @module
 */
import {
    CreateTableCommand,
    DynamoDBClient,
    UpdateTimeToLiveCommand,
    waitUntilTableExists,
    type CreateTableCommandInput,
    type KeySchemaElement,
    type StreamViewType,
} from '@aws-sdk/client-dynamodb';
// ⛔ NO `aws-cdk-lib` AND NO STACK IMPORT. This file used to construct `FoodServiceStack` and read the
// table out of the synthesized template, which kept the two in step by construction. It cannot any more: a
// CDK app installs its own aws-cdk-lib under `infra/` so 149 MB of it stops shipping in the service image,
// so a workspace test synthesizing that stack holds a DIFFERENT instance than the stack it synthesizes —
// `FoodServiceStack is not assignable to Stack`.
//
// The anti-drift property is inverted rather than dropped: the shape is declared once in
// `@kitchensink/messaging`, both sides read it, and `FoodServiceStack.test.ts` — on the CDK side, where
// synthesis is legal — asserts the synthesized table still matches it.
import {
    MESSAGE_TABLE_ATTRIBUTE_DEFINITIONS,
    MESSAGE_TABLE_BILLING_MODE,
    MESSAGE_TABLE_KEY_SCHEMA,
    MESSAGE_TABLE_PARTITION_KEY,
    MESSAGE_TABLE_SORT_KEY,
    MESSAGE_TABLE_STREAM_VIEW_TYPE,
    MESSAGE_TABLE_TTL_ATTRIBUTE,
} from '@kitchensink/messaging';
import { runResourceName } from '@kitchensink/service-test-harness';

/** This run's substrate table, and the attribute names it was created with. */
export interface MessageTable {
    readonly tableName: string;
    /** The attribute DynamoDB expires items by. */
    readonly ttlAttribute: string;
    readonly partitionKeyAttribute: string;
    readonly sortKeyAttribute: string;
}

/**
 * Build a DynamoDB client pointed at the local harness.
 *
 * Credentials are the LocalStack constants: `test`/`test` is not a secret, it is the fixed pair LocalStack
 * accepts and namespaces its account under. They are stated rather than read from the environment so the
 * suite can never accidentally authenticate against a real account and create a real table.
 *
 * @returns A client bound to `AWS_ENDPOINT_URL` (default `http://localhost:4566`).
 */
export function localDynamoClient(): DynamoDBClient {
    return new DynamoDBClient({
        endpoint: process.env['AWS_ENDPOINT_URL'] ?? 'http://localhost:4566',
        region: process.env['AWS_REGION'] ?? 'us-east-1',
        credentials: { accessKeyId: 'test', secretAccessKey: 'test' },
    });
}

/**
 * Create this run's substrate table, with TTL enabled, from the shape `@kitchensink/messaging` declares — the same
 * constants `FoodServiceStack` builds its table from.
 *
 * The name carries the run's token, so the table is always new and the run's teardown deletes it. It does not need to
 * agree with the deployed name: the stack injects that one as `MESSAGE_TABLE_NAME`. What must agree is the SHAPE.
 *
 * @param client - The DynamoDB client.
 * @returns The table.
 * @sideEffect Creates the table and enables its TTL.
 */
export async function createMessageTable(client: DynamoDBClient): Promise<MessageTable> {
    const tableName = runResourceName('kitchensink-messages');

    await client.send(
        new CreateTableCommand({
            TableName: tableName,
            KeySchema: MESSAGE_TABLE_KEY_SCHEMA.map((entry) => ({ ...entry })) as KeySchemaElement[],
            AttributeDefinitions: MESSAGE_TABLE_ATTRIBUTE_DEFINITIONS.map((entry) => ({ ...entry })),
            BillingMode: MESSAGE_TABLE_BILLING_MODE as CreateTableCommandInput['BillingMode'],
            // CFN infers `StreamEnabled` from the presence of a view type; the API requires it stated.
            StreamSpecification: {
                StreamEnabled: true,
                StreamViewType: MESSAGE_TABLE_STREAM_VIEW_TYPE as StreamViewType,
            },
        }),
    );
    await waitUntilTableExists({ client, maxWaitTime: 60 }, { TableName: tableName });

    // Separate call by necessity: `CreateTable` has no TTL parameter. This is also the assertion's anchor —
    // `DescribeTimeToLive` later reports the attribute name the ADAPTER must be writing.
    await client.send(
        new UpdateTimeToLiveCommand({
            TableName: tableName,
            TimeToLiveSpecification: { AttributeName: MESSAGE_TABLE_TTL_ATTRIBUTE, Enabled: true },
        }),
    );

    return {
        tableName,
        ttlAttribute: MESSAGE_TABLE_TTL_ATTRIBUTE,
        partitionKeyAttribute: MESSAGE_TABLE_PARTITION_KEY,
        sortKeyAttribute: MESSAGE_TABLE_SORT_KEY,
    };
}
