/**
 * The entry point every signing key provisioner shares: the `onEvent` function of the provider framework. It reads and
 * writes the one secret the event names, and writes one log line that says what it did and never what the key is.
 *
 * Every failure fails the CloudFormation event, and with it the deploy that ran it: there is no path on which this
 * function succeeds without doing its job, so it sends nothing to Sentry.
 *
 * @module
 */
import { GetSecretValueCommand, PutSecretValueCommand, SecretsManagerClient } from '@aws-sdk/client-secrets-manager';
import type { CloudFormationCustomResourceEvent } from 'aws-lambda';

import {
    provisionSigningKey,
    type SigningKeyData,
    type SigningKeyKind,
    type SigningKeyResponse,
    type SigningKeyStore,
} from './signingKeyProvisioner.js';

/**
 * Build the handler for one kind of key.
 *
 * @param kind - The kind of key.
 * @param message - The log line's message.
 * @returns The handler.
 * @sideEffect Creates the Secrets Manager client; each call reads the secret, may write it, and writes one log line.
 */
export function signingKeyHandler<Data extends SigningKeyData>(
    kind: SigningKeyKind<Data>,
    message: string,
): (event: CloudFormationCustomResourceEvent) => Promise<SigningKeyResponse<Data>> {
    const client = new SecretsManagerClient({});

    /** The store over Secrets Manager. A secret with no string value (binary, or empty) reads as holding none. */
    const store: SigningKeyStore = {
        read: async (secretId) => {
            const { SecretString } = await client.send(new GetSecretValueCommand({ SecretId: secretId }));

            return SecretString === undefined || SecretString === '' ? undefined : SecretString;
        },
        write: async (secretId, value) => {
            await client.send(new PutSecretValueCommand({ SecretId: secretId, SecretString: value }));
        },
    };

    return async (event) => {
        const { response, outcome } = await provisionSigningKey(event, store, kind);

        console.log(
            JSON.stringify({
                message,
                requestType: event.RequestType,
                logicalResourceId: event.LogicalResourceId,
                outcome,
            }),
        );

        return response;
    };
}
