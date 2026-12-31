/**
 * Where the fingerprint key reader is built: its client and the secret's name from `FINGERPRINT_KEYRING_SECRET`.
 */
import { SecretsManagerClient } from '@aws-sdk/client-secrets-manager';
import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { DEFAULT_AWS_REGION } from '../../config/config.types.js';
import { FingerprintKeys, secretsManagerSecretText, type SecretValueReads } from './fingerprintKey.js';

/** The token of the Secrets Manager client, so a test can give one with another transport. */
export const FINGERPRINT_SECRETS_CLIENT = 'FINGERPRINT_SECRETS_CLIENT';

@Module({
    providers: [
        {
            provide: FINGERPRINT_SECRETS_CLIENT,
            inject: [ConfigService],
            useFactory: (config: ConfigService): SecretsManagerClient =>
                new SecretsManagerClient({
                    region: config.get<string>('AWS_REGION') ?? DEFAULT_AWS_REGION,
                    // The SDK's own default is no timeout, and every caller would wait on the one shared read.
                    requestHandler: { connectionTimeout: 1_000, requestTimeout: 3_000, throwOnRequestTimeout: true },
                }),
        },
        {
            provide: FingerprintKeys,
            inject: [FINGERPRINT_SECRETS_CLIENT, ConfigService],
            useFactory: (client: SecretValueReads, config: ConfigService): FingerprintKeys =>
                new FingerprintKeys(secretsManagerSecretText(client, config.get<string>('FINGERPRINT_KEYRING_SECRET'))),
        },
    ],
    exports: [FingerprintKeys],
})
export class FingerprintKeyModule {}
