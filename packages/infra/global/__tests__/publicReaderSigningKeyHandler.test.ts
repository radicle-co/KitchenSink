/**
 * The REAL public-reader provisioner handler over a stubbed Secrets Manager client: its answer and its log line are
 * compared whole, so no private part can ride along, and a damaged stored value gives a fixed error with no cause.
 */
import type { CloudFormationCustomResourceEvent } from 'aws-lambda';
import { afterEach, describe, expect, it, vi } from 'vitest';

const secret = vi.hoisted(() => ({ value: '' }));

vi.mock('@aws-sdk/client-secrets-manager', () => {
    class GetSecretValueCommand {
        public constructor(public readonly input: object) {}
    }

    class PutSecretValueCommand {
        public constructor(public readonly input: { readonly SecretString: string }) {}
    }

    class SecretsManagerClient {
        public send(command: GetSecretValueCommand | PutSecretValueCommand): Promise<{ SecretString?: string }> {
            if (command instanceof PutSecretValueCommand) {
                secret.value = command.input.SecretString;

                return Promise.resolve({});
            }

            return Promise.resolve({ SecretString: secret.value });
        }
    }

    return { GetSecretValueCommand, PutSecretValueCommand, SecretsManagerClient };
});

const SECRET_ARN = 'arn:aws:secretsmanager:us-east-1:123456789012:secret:Key1Secret-AbCdEf';

const EVENT: CloudFormationCustomResourceEvent = {
    ServiceToken: 'token',
    ResponseURL: 'https://example.test/response',
    StackId: 'stack',
    RequestId: 'request-1',
    LogicalResourceId: 'SigningKey1',
    ResourceType: 'Custom::PublicReaderSigningKey',
    ResourceProperties: { ServiceToken: 'token', SecretArn: SECRET_ARN },
    RequestType: 'Create',
};

/**
 * Run the real handler over a secret holding a value, collecting what it logs.
 *
 * @param value - The secret's value.
 * @returns The handler's outcome and every log line.
 */
async function run(value: string): Promise<{ result: Promise<unknown>; lines: string[] }> {
    secret.value = value;
    const lines: string[] = [];

    vi.spyOn(console, 'log').mockImplementation((line: string) => {
        lines.push(line);
    });
    const { handler } = await import('../src/publicReaderSigningKey/handler.js');

    return { result: handler(EVENT), lines };
}

afterEach(() => {
    vi.restoreAllMocks();
});

describe('the public-reader signing key provisioner handler', () => {
    it('answers the public key only and logs the outcome only', async () => {
        const { result, lines } = await run('r7J#k2!pQx9Lw$vB3nZt8Ye5Mc6Ud4Hs');
        const response = await result;
        const { x, kid } = JSON.parse(secret.value) as { x: string; kid: string };

        expect(response).toStrictEqual({
            PhysicalResourceId: SECRET_ARN,
            Data: {
                PublicJwk: JSON.stringify({ kty: 'OKP', crv: 'Ed25519', x, kid, alg: 'EdDSA', use: 'sig' }),
            },
        });
        expect(lines).toStrictEqual([
            JSON.stringify({
                message: 'public reader signing key provisioned',
                requestType: 'Create',
                logicalResourceId: 'SigningKey1',
                outcome: 'generated',
            }),
        ]);
    });

    it('refuses a damaged stored key with a fixed message and no cause', async () => {
        const { result, lines } = await run('{"kty":"OKP","d":"secretpart"}');
        const error = await result.catch((caught: unknown) => caught);

        expect(error).toStrictEqual(
            new Error(
                `The secret ${SECRET_ARN} does not hold a usable Ed25519 signing key. Restore it, or rotate by ` +
                    'adding a signing key generation (PublicReaderKeyStack); never replace the key recipe-service ' +
                    'signs with in place.',
            ),
        );
        expect(error).not.toHaveProperty('cause');
        expect(lines).toStrictEqual([]);
    });
});
