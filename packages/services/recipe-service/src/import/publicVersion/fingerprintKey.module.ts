/**
 * Where the fingerprint key reader is built: its client and the secret's name from `FINGERPRINT_KEYRING_SECRET`.
 */
import { SecretsManagerClient } from '@aws-sdk/client-secrets-manager';
import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { DEFAULT_AWS_REGION } from '../../config/config.types.js';
import {
    FingerprintKeys,
    fingerprintSecretsClientConfig,
    secretsManagerSecretText,
    type SecretValueReads,
} from './fingerprintKey.js';

/** The token of the Secrets Manager client, so a test can give one with another transport. */
export const FINGERPRINT_SECRETS_CLIENT = 'FINGERPRINT_SECRETS_CLIENT';

@Module({
    providers: [
        {
            provide: FINGERPRINT_SECRETS_CLIENT,
            inject: [ConfigService],
            useFactory: (config: ConfigService): SecretsManagerClient =>
                new SecretsManagerClient(
                    fingerprintSecretsClientConfig(config.get<string>('AWS_REGION') ?? DEFAULT_AWS_REGION),
                ),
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
// eslint-disable-next-line @typescript-eslint/no-extraneous-class -- a Nest module is its decorator; the class has no body
export class FingerprintKeyModule {}
