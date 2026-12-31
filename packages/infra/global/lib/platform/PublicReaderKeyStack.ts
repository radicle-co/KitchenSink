/**
 * The public-reader signing keys of one base stage (specs/003A-signed-out-reading/contracts/publicReaderToken.md):
 * recipe-service signs with the pointer's key, and food-service trusts every generation's public key.
 *
 * Rotation, also after a leak:
 *
 * 1. In one change, add the new generation to {@link TRUSTED_GENERATIONS}, move {@link SIGNING_GENERATION} to it, and
 *    take the old one out of the set. Merge.
 * 2. Deploy global, then food, then recipe. A merge that changes only this app deploys neither service, so dispatch
 *    `prod-deploy.yml`, which has that order. At `sandbox` start it first, then force a deploy of both services in each
 *    open preview.
 * 3. Make sure that one open recipe shows its food names, read from the public API or 300 seconds later from the page.
 *    While no recipe is open, compare instead: the key set of each running food task has the new `kid`, and each
 *    running recipe task names the new secret.
 * 4. The old key is dead when no food service has the old `kid` in the key set of its current task definition or of a
 *    running task, rolled-back and scaled-to-zero ones included. After a leak, check this by hand before closing.
 * 5. A week later, delete the old secret by hand, after making sure that no recipe deployment at this stage, previews
 *    included, has a task definition that names it.
 *
 * Never go back by an old task definition after a rotation: add another new key. The first deploy ever has the same
 * order: global, then food, then recipe.
 *
 * @module
 */
import {
    Stack,
    type StackProps,
    Tags,
    aws_lambda as lambda,
    aws_logs as logs,
    aws_logs_destinations as logsDestinations,
    aws_ssm as ssm,
} from 'aws-cdk-lib';
import type { Construct } from 'constructs';

import {
    PUBLIC_READER_KEY_TAG,
    PUBLIC_READER_STAGE_TAG,
    publicReaderKeyParameter,
} from '@kitchensink/recipe-core/public-reader-key';

import { signingKeyGeneration, signingKeyProvisioner } from './signingKeyProvisioning.js';

/** The generations food-service trusts. */
export const TRUSTED_GENERATIONS: readonly number[] = [1];

/** The generation recipe-service signs with. */
export const SIGNING_GENERATION = 1;

/** Props for {@link PublicReaderKeyStack}. */
export interface PublicReaderKeyStackProps extends StackProps {
    /** The base stage: `prod`, or `sandbox`, whose keys every preview shares. */
    readonly stage: string;
    /** The log forwarder's ARN, resolved in CI. Absent means no subscription filter is attached (ADR-0042). */
    readonly logForwarderArn?: string;
    /** The trusted and signing generations. Absent means this stack's constants. */
    readonly keys?: { readonly trusted: readonly number[]; readonly signing: number };
}

/**
 * The provisioner makes each generation's Ed25519 key inside AWS. The private JWK stays in that generation's retained
 * secret; only the public JWK set and the signing secret's ARN are published to SSM.
 *
 * @pattern Valet Key — the key pair recipe-service signs public-reader tokens with and food-service verifies
 * @implements specs/003A-signed-out-reading/contracts/publicReaderToken.md
 */
export class PublicReaderKeyStack extends Stack {
    public constructor(scope: Construct, id: string, props: PublicReaderKeyStackProps) {
        super(scope, id, props);

        const { stage } = props;
        const keys = props.keys ?? { trusted: TRUSTED_GENERATIONS, signing: SIGNING_GENERATION };

        if (!keys.trusted.includes(keys.signing)) {
            throw new Error(
                `PublicReaderKeyStack: the signing generation ${keys.signing} is not in the trusted set ` +
                    `[${keys.trusted.join(', ')}], so food-service would refuse every token.`,
            );
        }

        const provisioning = signingKeyProvisioner(this, {
            keyName: 'public reader',
            handler: 'publicReaderSigningKey/handler.handler',
            functionDescription: `Provisions the public-reader signing key (${stage}), 003A`,
            roleDescription: 'Writes the public-reader signing private key into its secret, and reads it back.',
            createFunction: (functionProps) => new lambda.Function(this, 'SigningKeyProvisioner', functionProps),
        });

        const generations = keys.trusted.map((generation) => {
            const made = signingKeyGeneration(this, provisioning, {
                generation,
                secretDescription: `Public-reader signing private key, generation ${generation} (${stage}). Read by recipe-service.`,
                resourceType: 'Custom::PublicReaderSigningKey',
            });

            // recipe-service's execution role may read the secrets that carry both tags.
            Tags.of(made.secret).add(PUBLIC_READER_KEY_TAG.key, PUBLIC_READER_KEY_TAG.value);
            Tags.of(made.secret).add(PUBLIC_READER_STAGE_TAG, stage);

            return { generation, ...made };
        });

        new ssm.StringParameter(this, 'JwkSetParameter', {
            parameterName: publicReaderKeyParameter(stage, 'jwks'),
            stringValue: `{"keys":[${generations.map((entry) => entry.provisioned.getAttString('PublicJwk')).join(',')}]}`,
            description: 'The public keys food-service trusts for public-reader tokens (003A)',
        });

        const signing = generations.find((entry) => entry.generation === keys.signing);

        if (signing === undefined) {
            throw new Error(`PublicReaderKeyStack: no generation ${keys.signing}.`);
        }

        const pointer = new ssm.StringParameter(this, 'SigningKeySecretParameter', {
            parameterName: publicReaderKeyParameter(stage, 'signing-key-secret-arn'),
            stringValue: signing.secret.secretArn,
            description: 'The secret holding the private key recipe-service signs public-reader tokens with (003A)',
        });

        // The ARN is known before the key is written; recipe-service must not read it until the secret holds the key.
        pointer.node.addDependency(signing.provisioned);

        // ── Log drains (ADR-0042) ────────────────────────────────────────────────────────────────────
        if (props.logForwarderArn !== undefined) {
            const forwarder = lambda.Function.fromFunctionArn(this, 'ImportedLogForwarder', props.logForwarderArn);

            for (const group of provisioning.logGroups) {
                new logs.SubscriptionFilter(this, `${group.node.id}Drain`, {
                    logGroup: group,
                    destination: new logsDestinations.LambdaDestination(forwarder, { addPermissions: false }),
                    filterPattern: logs.FilterPattern.literal('-START -END -REPORT -"_aws"'),
                    filterName: 'forward-app-logs',
                });
            }
        }
    }
}
