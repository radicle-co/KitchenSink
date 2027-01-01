/**
 * The provisioning step of a signing key, run by CloudFormation through CDK's provider framework: the stack creates the
 * secret, and this makes sure it holds a private key of the given kind and answers with the public half.
 *
 * Only Create writes, and only over a secret that holds no key (the value CloudFormation generated when it created the
 * secret); a key a retried Create already wrote is kept. A stored key that is not usable is refused, never replaced.
 * Update keeps the key and REFUSES a secret that lost it: generating a new one there would change the trusted key while
 * a service still signs with the old one, behind a successful deploy. Rotation is a new generation instead. Delete
 * touches nothing.
 *
 * Only the public half leaves: the private key goes from the generator into the secret and nowhere else.
 *
 * @pattern Command — one CloudFormation event, handled idempotently on the secret's contents
 * @pattern Strategy — the kind of key: how it is read, generated and published
 * @module
 */
import type { CloudFormationCustomResourceEvent } from 'aws-lambda';

/** Where the private key is kept. */
export interface SigningKeyStore {
    /** The secret's current string value, or `undefined` when it holds none. Every other failure is thrown. */
    read(secretId: string): Promise<string | undefined>;
    /** Store a value as the secret's new current version. */
    write(secretId: string, value: string): Promise<void>;
}

/** What a kind of key publishes: the public half, under the attribute names the stack reads. */
export type SigningKeyData = Readonly<Record<string, string>>;

/** What a stored value holds: no key at all, a key that must not be replaced but cannot be used, or a key. */
export type StoredSigningKey<Data extends SigningKeyData> =
    { readonly state: 'absent' } | { readonly state: 'unusable' } | { readonly state: 'usable'; readonly data: Data };

/**
 * One kind of signing key.
 *
 * `read` never throws for a damaged key and never puts a parse error into its answer, because such an error can quote
 * a part of the private key.
 */
export interface SigningKeyKind<Data extends SigningKeyData> {
    /** What the refusal of a secret without a usable key says after naming the secret. */
    readonly refusal: string;
    read(stored: string | undefined): Promise<StoredSigningKey<Data>>;
    generate(): Promise<{ readonly value: string; readonly data: Data }>;
}

/** What CloudFormation receives on Create and Update: the resource's id and the public key. */
export interface ProvisionedSigningKey<Data extends SigningKeyData = SigningKeyData> {
    readonly PhysicalResourceId: string;
    readonly Data: Data;
}

/** What CloudFormation receives on Delete: the resource's id. */
export interface DeletedSigningKey {
    readonly PhysicalResourceId: string;
}

/** What CloudFormation receives. */
export type SigningKeyResponse<Data extends SigningKeyData = SigningKeyData> =
    ProvisionedSigningKey<Data> | DeletedSigningKey;

/** A provisioning step's answer, and what it did to the secret (for the log). */
export type SigningKeyResult<Data extends SigningKeyData = SigningKeyData> =
    | { readonly outcome: 'generated' | 'reused'; readonly response: ProvisionedSigningKey<Data> }
    | { readonly outcome: 'deleted'; readonly response: DeletedSigningKey };

/**
 * The secret the event names. Pure.
 *
 * @param event - The event.
 * @returns The secret's ARN.
 * @throws {Error} when the properties name no secret.
 */
function secretIdOf(event: CloudFormationCustomResourceEvent): string {
    const secretArn: unknown = event.ResourceProperties['SecretArn'];

    if (typeof secretArn !== 'string' || secretArn === '') {
        throw new Error('The signing key resource must name its secret as a non-empty SecretArn property.');
    }

    return secretArn;
}

/**
 * Handle one CloudFormation event for a signing key.
 *
 * @param event - The event.
 * @param store - Where the private key is kept.
 * @param kind - The kind of key.
 * @returns The response for CloudFormation, and what was done.
 * @throws {Error} when the event names no secret, the secret cannot be read or written, a Create finds a key it cannot
 *   use, or an Update finds no usable key.
 * @sideEffect Reads the secret, and on Create writes a new private key into a secret that holds none.
 */
export async function provisionSigningKey<Data extends SigningKeyData>(
    event: CloudFormationCustomResourceEvent,
    store: SigningKeyStore,
    kind: SigningKeyKind<Data>,
): Promise<SigningKeyResult<Data>> {
    const secretId = secretIdOf(event);

    if (event.RequestType === 'Delete') {
        return { response: { PhysicalResourceId: event.PhysicalResourceId }, outcome: 'deleted' };
    }

    const stored = await kind.read(await store.read(secretId));

    if (stored.state === 'usable') {
        return { response: { PhysicalResourceId: secretId, Data: stored.data }, outcome: 'reused' };
    }

    if (event.RequestType === 'Update' || stored.state === 'unusable') {
        throw new Error(`The secret ${secretId} ${kind.refusal}`);
    }

    const { value, data } = await kind.generate();

    await store.write(secretId, value);

    return { response: { PhysicalResourceId: secretId, Data: data }, outcome: 'generated' };
}
