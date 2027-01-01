/**
 * The reader of the fingerprint keyring: one Secrets Manager secret that holds every key version, kept for five
 * minutes. A key that cannot be given is a {@link FingerprintKeyError}, never an empty answer.
 *
 * @pattern Adapter — Secrets Manager behind {@link SecretTextReader}
 * @pattern Proxy — {@link FingerprintKeys} caches that reader's text
 * @module
 */
import {
    GetSecretValueCommand,
    type GetSecretValueCommandOutput,
    type SecretsManagerClientConfig,
} from '@aws-sdk/client-secrets-manager';
import { LRUCache } from 'lru-cache';

import {
    FingerprintKeyError,
    keyOfVersion,
    newestKeyOf,
    type VersionedKey,
} from '@kitchensink/wording-fingerprint/keyring';

/**
 * The settings of the client that reads the keyring. The SDK's own default is no timeout, and every caller waits on the
 * one shared read. `requestTimeout` ends at the response's headers, so `socketTimeout` is what ends a body that stops.
 *
 * @param region - The secret's region.
 * @param timeoutMs - The limit of each wait on the answer; shorter only in a test.
 * @returns The client's settings.
 */
export function fingerprintSecretsClientConfig(region: string, timeoutMs = 3_000): SecretsManagerClientConfig {
    return {
        region,
        maxAttempts: 2,
        requestHandler: {
            connectionTimeout: 1_000,
            requestTimeout: timeoutMs,
            socketTimeout: timeoutMs,
            throwOnRequestTimeout: true,
        },
    };
}

/** The keyring's text, from wherever it is kept. */
export interface SecretTextReader {
    read(): Promise<string>;
}

/** The one call the adapter makes. A `SecretsManagerClient` is one. */
export interface SecretValueReads {
    send(command: GetSecretValueCommand): Promise<GetSecretValueCommandOutput>;
}

/**
 * The reader over Secrets Manager. It keeps only the NAME of an AWS error: its message can hold the secret's ARN.
 *
 * @param client - The client.
 * @param secretId - The secret's name. Absent, every read is `unreadable`, so a process without it still starts.
 * @returns The reader.
 * @sideEffect Its `read` calls Secrets Manager.
 */
export function secretsManagerSecretText(client: SecretValueReads, secretId: string | undefined): SecretTextReader {
    return {
        read: async () => {
            if (secretId === undefined || secretId === '') {
                throw new FingerprintKeyError('unreadable');
            }

            let output: GetSecretValueCommandOutput;

            try {
                output = await client.send(new GetSecretValueCommand({ SecretId: secretId }));
            } catch (error) {
                throw new FingerprintKeyError('unreadable', error instanceof Error ? error.name : undefined);
            }

            if (output.SecretString === undefined || output.SecretString === '') {
                throw new FingerprintKeyError('unreadable');
            }

            return output.SecretString;
        },
    };
}

const TTL_MS = 5 * 60_000;
const ENTRY = 'keyring';

/**
 * The keys of the keyring. The TEXT is kept, not a parsed key, so a version added by a rotation is seen after five
 * minutes, and a record that names an unknown version costs one read per five minutes, not one per request.
 */
export class FingerprintKeys {
    private readonly text: LRUCache<string, string>;

    public constructor(reader: SecretTextReader) {
        // A failed read is not kept, and two callers at once share one read.
        this.text = new LRUCache<string, string>({ max: 1, ttl: TTL_MS, fetchMethod: async () => reader.read() });
    }

    /**
     * The key a stored fingerprint names.
     *
     * @throws {FingerprintKeyError} when it cannot be given.
     * @sideEffect May read the secret.
     */
    public async ofVersion(keyVersion: number): Promise<VersionedKey> {
        return keyOfVersion(await this.text.forceFetch(ENTRY), keyVersion);
    }

    /**
     * The key for a new record.
     *
     * @throws {FingerprintKeyError} when it cannot be given.
     * @sideEffect May read the secret.
     */
    public async newest(): Promise<VersionedKey> {
        return newestKeyOf(await this.text.forceFetch(ENTRY));
    }
}
