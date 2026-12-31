import {
    aws_ssm as ssm,
    CfnOutput,
    Duration,
    Fn,
    Stack,
    Token,
    type StackProps,
    aws_ec2 as ec2,
    aws_lambda as lambda,
    aws_rds as rds,
    aws_logs as logs,
    aws_logs_destinations as logsDestinations,
    aws_secretsmanager as secretsmanager,
    RemovalPolicy,
} from 'aws-cdk-lib';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Construct } from 'constructs';

import { NODE_LAMBDA_RUNTIME } from '@radicle-co/infra-shared/security';
import { DATABASE_ROLES } from '@kitchensink/db-schema-guard';
import { recipeDatabaseNameParameter } from '@radicle-co/infra-shared/database';
import { recipeDatabaseNameForStage } from '@kitchensink/recipe-core/database-name';

export interface RecipeSchemaStackProps extends StackProps {
    /**
     * The log forwarder's ARN, resolved in CI. Absent means no subscription filter is attached —
     * see the drain comment below for the deadlock that makes absence a supported state (ADR-0042).
     */
    readonly logForwarderArn?: string;

    /** Deploy stage (`prod`, `sandbox`, `pr-{N}`, …). */
    readonly stage: string;
    /** The persistent platform stage this deploy imports from (ADR-0006). Defaults to `stage`. */
    readonly baseStage?: string;
    /** Shared VPC id to import. */
    readonly vpcId: string;
}

/**
 * The name of the keyring that keys the fingerprints of a public version's source (FR-050a). One per base stage: a
 * preview reads its base stage's. It ends in seven letters, so it cannot be taken for the random suffix AWS adds.
 */
export function fingerprintKeyringSecretName(baseStage: string): string {
    return `kitchensink-recipe-${baseStage}-fingerprint-keyring`;
}

/**
 * The recipe database's SCHEMA — its migration runner, and nothing that reads the schema. A base stage's copy also
 * owns the fingerprint keyring, which must exist before the service that reads it.
 *
 * ## Why this stack collapses TWO runners into one
 *
 * ADR-0022 put the schema apply inside each deploy, as an `aws-cdk-lib/triggers` Trigger. For recipe that
 * required TWO runners for ONE database: `RecipeServiceStack` ordered the API tasks behind its own, and
 * `RecipeWorkersStack` — a separate CDK app, applied by a separate `cdk deploy` that must run FIRST —
 * shipped a SECOND copy of this same bundle purely so its eight Lambdas could be ordered behind something.
 * `DependsOn` cannot leave a stack, so there was no other way to express it.
 *
 * There is now. The runner is deployed and invoked by its own pipeline step ahead of both, so one runner
 * orders every consumer of this schema regardless of which app or stack it lives in — which is strictly
 * more coverage than two in-stack barriers could give, because a barrier only ever reached its own stack.
 *
 * ⛔ NOTHING THAT READS THE SCHEMA MAY BE ADDED HERE. That is the stack's entire invariant.
 *
 * ⚠️ On a first-ever `pr-{N}` deploy this runner CREATES the per-PR logical database (ADR-0006), so it must
 * precede every recipe resource for that stage, not merely the ones that read a table.
 *
 * ⚠️ It lives in the recipe-SERVICE CDK app, which owns the SQL and the bundle, even though recipe-WORKERS
 * deploys before the service. That is fine and deliberate: the pipeline deploys this stack by name with
 * `--exclusively`, ahead of both, and `RecipeWorkersStack` no longer needs the `migrationBundlePath` reach
 * into another package's `dist-lambda/` that its own runner required.
 */
export class RecipeSchemaStack extends Stack {
    /** The migration runner's function name, for the pipeline's migrate step. */
    public readonly migrationFunctionName: string;

    public constructor(scope: Construct, id: string, props: RecipeSchemaStackProps) {
        super(scope, id, props);

        const { stage, vpcId } = props;
        const baseStage = props.baseStage ?? stage;

        const vpc = ec2.Vpc.fromLookup(this, 'ImportedVpc', { vpcId });

        if (stage === baseStage) {
            // ⛔ NEVER CHANGE `generateSecretString`: CloudFormation answers a change with a NEW value, and every
            // stored fingerprint is lost with key 1. A new version is added by an operator, who writes the whole
            // JSON with both keys (`PutSecretValue`).
            new secretsmanager.Secret(this, 'FingerprintKeyring', {
                secretName: fingerprintKeyringSecretName(baseStage),
                description: 'Keys of the fingerprints of public version sources, by version (FR-050a)',
                generateSecretString: {
                    secretStringTemplate: '{}',
                    generateStringKey: '1',
                    passwordLength: 64,
                    excludePunctuation: true,
                    includeSpace: false,
                },
                // Not plain RETAIN: a rolled-back first deploy would leave the name behind and refuse every later one.
                removalPolicy: stage === 'prod' ? RemovalPolicy.RETAIN_ON_UPDATE_OR_DELETE : RemovalPolicy.DESTROY,
            });
        }

        const serviceSecurityGroup = ec2.SecurityGroup.fromSecurityGroupId(
            this,
            'ImportedServiceSg',
            Fn.importValue(`kitchensink-network-${baseStage}:ServiceSecurityGroupId`),
        );

        // NO RDS created here — owned by the global DataStack. `recipe_migrator` connects via RDS IAM auth, so
        // there is no secret; the instance resource id is imported so `grantConnect` can scope
        // `rds-db:connect` to that db-user.
        const database = rds.DatabaseInstance.fromDatabaseInstanceAttributes(this, 'ImportedDatabase', {
            instanceIdentifier: `kitchensink-data-${baseStage}`,
            instanceResourceId: Fn.importValue(`kitchensink-data-${baseStage}:DatabaseResourceId`),
            instanceEndpointAddress: Fn.importValue(`kitchensink-data-${baseStage}:DatabaseEndpoint`),
            port: Token.asNumber(Fn.importValue(`kitchensink-data-${baseStage}:DatabasePort`)),
            securityGroups: [
                ec2.SecurityGroup.fromSecurityGroupId(
                    this,
                    'ImportedDbSg',
                    Fn.importValue(`kitchensink-network-${baseStage}:DatabaseSecurityGroupId`),
                ),
            ],
        });

        // Per-PR logical database isolation (ADR-0006). Resolved through the SAME function the service and
        // the workers use, never re-spelled: a runner that migrated one database while the consumers read
        // another is #119's failure mode through a new door.
        const recipeDatabaseName = recipeDatabaseNameForStage(
            stage,
            baseStage,
            Fn.importValue(`kitchensink-data-${baseStage}:RecipeDatabaseName`),
        );

        // The RDS is PRIVATE_ISOLATED, so the pipeline cannot apply the schema itself; a VPC-attached
        // Lambda does it. Asset bundled by `esbuild.mjs` to `dist-lambda/`; a bare `cdk synth` (no bundle)
        // falls back to an inline placeholder so synth never fails. ⛔ The placeholder THROWS. It used to
        // resolve `{ ok: false, reason: "asset-not-built" }`, which is a SUCCESSFUL invocation — so an
        // unbundled deploy reported a clean migration run having applied nothing.
        const here = dirname(fileURLToPath(import.meta.url));
        const lambdaAssetDir =
            [resolve(here, '../../dist-lambda'), resolve(here, '../../../dist-lambda')].find((candidate) =>
                existsSync(candidate),
            ) ?? resolve(here, '../../dist-lambda');
        const hasLambdaAsset = existsSync(lambdaAssetDir);

        // ── An EXPLICIT log group, drained and registered (plan U18, ADR-0042) ──
        //
        // ⛔ THIS FUNCTION WROTE TO AN IMPLICIT GROUP. A Lambda with no declared group gets one created by
        // the service on first invocation — outside CloudFormation, so it exists in no template, is deleted
        // by no teardown, and has NO RETENTION: it keeps every line forever, and the cost of that is
        // invisible because nothing in the repository names the resource. Declaring it puts it under the
        // stack that owns the function, gives it the repo's retention, and — the reason this unit exists —
        // makes it something a subscription filter can attach to.
        //
        // ⚠️ NO `logGroupName`. CDK generates one from the construct path, which is what every other group
        // in this repository does. Naming it explicitly would require naming the FUNCTION explicitly too,
        // and changing a Lambda's name from generated to explicit REPLACES it — a needless replacement of
        // the function that migrates the production database.
        const migrationLogGroup = new logs.LogGroup(this, 'RecipeMigrationLogGroup', {
            retention: logs.RetentionDays.ONE_MONTH,
            removalPolicy: RemovalPolicy.DESTROY,
        });

        // ⛔ ONLY WHEN THE ARN IS KNOWN, and the import this replaces was a DEADLOCK rather than a race.
        // `Fn.importValue` on the webhooks app's export made THIS stack — the one ADR-0035 deploys ahead of
        // everything that reads the schema — wait for a stack the same pipeline deploys later. A sandbox
        // deploy died in `UPDATE_ROLLBACK_IN_PROGRESS` with "No export named
        // kitchensink-identity-webhooks-sandbox:LogForwarderArn found", and no ordering of the existing
        // steps could satisfy both rules at once. The ARN now arrives as a CI-resolved input.
        //
        // ⚠️ ABSENT IS A SUPPORTED STATE, not a failure: a fresh account has no forwarder to point at, and
        // a hard failure here would leave it with no way to bootstrap. The filter attaches on the next
        // deploy of this app — ADR-0042 records the convergence window as a residual.
        if (props.logForwarderArn !== undefined) {
            new logs.SubscriptionFilter(this, 'RecipeMigrationLogDrain', {
                logGroup: migrationLogGroup,
                destination: new logsDestinations.LambdaDestination(
                    lambda.Function.fromFunctionArn(this, 'ImportedLogForwarder', props.logForwarderArn),
                    { addPermissions: false },
                ),
                filterPattern: logs.FilterPattern.literal('-START -END -REPORT -"_aws"'),
                filterName: 'forward-app-logs',
            });
        }

        const migrationFn = new lambda.Function(this, 'RecipeMigrationFunction', {
            logGroup: migrationLogGroup,
            runtime: NODE_LAMBDA_RUNTIME,
            architecture: lambda.Architecture.ARM_64,
            handler: hasLambdaAsset ? 'lambdas/migrate/handler.handler' : 'index.handler',
            code: hasLambdaAsset
                ? lambda.Code.fromAsset(lambdaAssetDir)
                : lambda.Code.fromInline(
                      'exports.handler = async () => { throw new Error("recipe migration bundle missing: run `npm run bundle:lambda --workspace=packages/services/recipe-service` before deploying"); };',
                  ),
            timeout: Duration.seconds(300),
            memorySize: 512,
            environment: {
                STAGE: stage,
                DB_HOST: database.dbInstanceEndpointAddress,
                DB_PORT: Fn.importValue(`kitchensink-data-${baseStage}:DatabasePort`),
                DB_NAME: recipeDatabaseName,
                DB_USERNAME: DATABASE_ROLES.recipe.migrator,
            },
            vpc,
            vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
            securityGroups: [serviceSecurityGroup],
        });
        // The runner connects as the MIGRATOR (the role split, `docs/plans/2026-09-11-database-role-split.md`); the
        // service's own login is granted in the service stack, never here.
        database.grantConnect(migrationFn, DATABASE_ROLES.recipe.migrator);

        this.migrationFunctionName = migrationFn.functionName;

        // ⛔ The pipeline's migrate step resolves the runner through this output, and `runMigrations.sh`
        // treats a stack that EXISTS but publishes no such output as a FAILURE — that is a runner which
        // lost its `CfnOutput`, which is precisely how a migration path becomes unreachable while every
        // check stays green.
        // ⚠️ NO `exportName`, and that is deliberate. Its reader is `runMigrations.sh run`, which resolves
        // the function through `describe-stacks --query 'Stacks[0].Outputs'` and needs no export. An export
        // would let something `Fn.importValue` it and reintroduce the "cannot delete export … as it is in
        // use" deadlock, on a stack a per-PR teardown must always be able to delete.
        //
        // ⛔ It is NOT a per-PR database drop door. `teardownSandboxPr.sh` §1 used to discover doors on
        // each stack by this output's shape and invoke them with `{"action":"drop"}`; that was repointed to
        // `PerPrDatabaseReaperFunction` in `DataStack` (ADR-0031) precisely because a door inside the stack
        // whose database it drops is unreachable once that stack is deleted or stuck. Reclamation is the
        // reaper's; this output's only job is to make the schema reachable for MIGRATION.
        // ⛔ THE NAME THIS STACK ACTUALLY USED, PUBLISHED FOR THE STACKS THAT READ IT. `RecipeServiceStack`
        // and `RecipeWorkersStack` used to re-derive it, each calling `recipeDatabaseNameForStage` with its
        // own arguments — which is how #119 put the API on `kitchensink_recipes_pr_73` while six worker
        // Lambdas, three of them scheduled and destructive, ran against the shared sandbox database.
        //
        // A shared FUNCTION makes agreement likely; a shared LOOKUP makes it structural. This stack creates
        // the database, so it is the authority, and the value below is the one it really used.
        new ssm.StringParameter(this, 'RecipeDatabaseNameParameter', {
            parameterName: recipeDatabaseNameParameter(stage),
            stringValue: recipeDatabaseName,
            description: 'The logical recipe database this stage migrates and reads (ADR-0006, #119).',
        });

        new CfnOutput(this, 'RecipeMigrationFunctionName', { value: migrationFn.functionName });
    }
}
