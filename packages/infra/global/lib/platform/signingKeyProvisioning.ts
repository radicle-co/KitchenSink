/**
 * The resources every signing key stack shares: the provisioner Lambda with its role and provider, the log groups and
 * their drains, and one retained secret for each generation. The kind of key is the handler's business.
 *
 * ⛔ A plain function and not a Construct: every child is created directly under the stack with the ids below, so a
 * stack that moved to this function keeps its logical ids, and with them its stored keys.
 *
 * @module
 */
import {
    CustomResource,
    Duration,
    RemovalPolicy,
    type Stack,
    aws_iam as iam,
    aws_lambda as lambda,
    aws_logs as logs,
    aws_logs_destinations as logsDestinations,
    aws_secretsmanager as secretsmanager,
    custom_resources as cr,
} from 'aws-cdk-lib';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { NODE_LAMBDA_RUNTIME } from '@radicle-co/infra-shared/security';

/** What names one stack's provisioner. */
export interface SigningKeyProvisionerProps {
    /** The key's name in the inline placeholder's refusal. */
    readonly keyName: string;
    /** The bundled handler, as `directory/handler.handler`. */
    readonly handler: string;
    readonly functionDescription: string;
    readonly roleDescription: string;
    /** The log forwarder's ARN, resolved in CI. Absent means no subscription filter is attached (ADR-0042). */
    readonly logForwarderArn?: string;
}

/** The parts a generation's secret and custom resource attach to. */
export interface SigningKeyProvisioner {
    readonly role: iam.Role;
    readonly provider: cr.Provider;
}

/** One generation: the secret holding its private key and the resource that wrote it. */
export interface SigningKeyGeneration {
    readonly secret: secretsmanager.Secret;
    readonly provisioned: CustomResource;
}

/**
 * Create the provisioner of a stack.
 *
 * @param stack - The stack that owns every resource.
 * @param props - What names them.
 * @returns The role and provider.
 * @sideEffect Adds constructs to the stack.
 */
export function signingKeyProvisioner(stack: Stack, props: SigningKeyProvisionerProps): SigningKeyProvisioner {
    // Bundled by esbuild.mjs to dist-lambda/ (npm run bundle:lambda, run by every global deploy). A bare synth
    // ships an inline placeholder that refuses to provision, so an unbundled deploy fails instead of trusting a
    // key nobody wrote, and that still answers Delete so a stack delete is never wedged.
    const here = dirname(fileURLToPath(import.meta.url));
    const lambdaAssetDir =
        [resolve(here, '../../dist-lambda'), resolve(here, '../../../dist-lambda')].find((candidate) =>
            existsSync(candidate),
        ) ?? resolve(here, '../../dist-lambda');
    const hasLambdaAsset = existsSync(lambdaAssetDir);

    const logGroups = [
        new logs.LogGroup(stack, 'SigningKeyProvisionerLogGroup', {
            retention: logs.RetentionDays.ONE_MONTH,
            removalPolicy: RemovalPolicy.DESTROY,
        }),
        new logs.LogGroup(stack, 'SigningKeyProviderLogGroup', {
            retention: logs.RetentionDays.ONE_MONTH,
            removalPolicy: RemovalPolicy.DESTROY,
        }),
    ] as const;
    const [provisionerLogGroup, providerLogGroup] = logGroups;

    const role = new iam.Role(stack, 'SigningKeyProvisionerRole', {
        assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com'),
        description: props.roleDescription,
    });

    provisionerLogGroup.grantWrite(role);

    const provisioner = new lambda.Function(stack, 'SigningKeyProvisioner', {
        description: props.functionDescription,
        role,
        runtime: NODE_LAMBDA_RUNTIME,
        architecture: lambda.Architecture.ARM_64,
        handler: hasLambdaAsset ? props.handler : 'index.handler',
        code: hasLambdaAsset
            ? lambda.Code.fromAsset(lambdaAssetDir)
            : lambda.Code.fromInline(
                  'exports.handler = async (e) => { if (e.RequestType === "Delete") { ' +
                      'return { PhysicalResourceId: e.PhysicalResourceId }; } ' +
                      `throw new Error("${props.keyName} signing key provisioner deployed WITHOUT its bundle; run ` +
                      '`npm run bundle:lambda` in packages/infra/global before cdk deploy"); };',
              ),
        memorySize: 256,
        timeout: Duration.seconds(30),
        logGroup: provisionerLogGroup,
    });

    const provider = new cr.Provider(stack, 'SigningKeyProvider', {
        onEventHandler: provisioner,
        logGroup: providerLogGroup,
    });

    // ── Log drains (ADR-0042) ────────────────────────────────────────────────────────────────────
    if (props.logForwarderArn !== undefined) {
        const forwarder = lambda.Function.fromFunctionArn(stack, 'ImportedLogForwarder', props.logForwarderArn);

        for (const group of logGroups) {
            new logs.SubscriptionFilter(stack, `${group.node.id}Drain`, {
                logGroup: group,
                destination: new logsDestinations.LambdaDestination(forwarder, { addPermissions: false }),
                filterPattern: logs.FilterPattern.literal('-START -END -REPORT -"_aws"'),
                filterName: 'forward-app-logs',
            });
        }
    }

    return { role, provider };
}

/**
 * Create one signing key generation: its retained secret, the provisioner's right to it, and the resource that makes
 * the key.
 *
 * @param stack - The stack that owns every resource.
 * @param provisioner - The stack's provisioner.
 * @param props - The generation, the secret's description and the custom resource type.
 * @returns The secret and the resource.
 * @sideEffect Adds constructs to the stack.
 */
export function signingKeyGeneration(
    stack: Stack,
    provisioner: SigningKeyProvisioner,
    props: { readonly generation: number; readonly secretDescription: string; readonly resourceType: string },
): SigningKeyGeneration {
    // ⚠️ Its generated initial value is overwritten by the provisioner; nothing may change how it is
    // generated, because CloudFormation would then generate a new value over the stored key.
    const secret = new secretsmanager.Secret(stack, `SigningKey${props.generation}Secret`, {
        description: props.secretDescription,
        removalPolicy: RemovalPolicy.RETAIN,
    });

    provisioner.role.addToPolicy(
        new iam.PolicyStatement({
            actions: ['secretsmanager:GetSecretValue', 'secretsmanager:PutSecretValue'],
            resources: [secret.secretArn],
        }),
    );

    const provisioned = new CustomResource(stack, `SigningKey${props.generation}`, {
        serviceToken: provisioner.provider.serviceToken,
        resourceType: props.resourceType,
        properties: { SecretArn: secret.secretArn },
    });

    return { secret, provisioned };
}
