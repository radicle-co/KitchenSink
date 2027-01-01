import {
    CfnOutput,
    Duration,
    Fn,
    RemovalPolicy,
    Stack,
    Token,
    type StackProps,
    aws_cloudwatch as cloudwatch,
    aws_cloudwatch_actions as cloudwatch_actions,
    aws_dynamodb as dynamodb,
    aws_ec2 as ec2,
    aws_ecr as ecr,
    aws_ecs as ecs,
    aws_elasticloadbalancingv2 as elbv2,
    aws_events as events,
    aws_events_targets as targets,
    aws_iam as iam,
    aws_lambda as lambda,
    aws_logs as logs,
    aws_logs_destinations as logsDestinations,
    aws_rds as rds,
    aws_route53 as route53,
    aws_route53_targets as route53_targets,
    aws_secretsmanager as secretsmanager,
    aws_sns as sns,
    aws_ssm as ssm,
} from 'aws-cdk-lib';
import type { Construct } from 'constructs';

import {
    cutOverServicesFromEnv,
    edgeOriginHeaderFor,
    internalOriginForStage,
    listenerPriorityForStage,
    publicRecordOwnerFor,
    publicSubdomainForStage,
} from '@radicle-co/infra-shared/alb';
import {
    messageTableArnParameter,
    messageTableNameForStage,
    messageTableNameParameter,
} from '@radicle-co/infra-shared/messaging';
import {
    remoteSearchOriginParameter,
    remoteSearchSharedParameter,
    type RemoteSearchSharedParameter,
} from '@radicle-co/infra-shared/remote-search';
// ⚠️ From the WORKSPACE messaging package, not the CDK one. The table's shape is shared with the integration
// tier, which cannot import anything from the CDK side of the boundary — see messageTableShape.ts.
import {
    MESSAGE_TABLE_PARTITION_KEY,
    MESSAGE_TABLE_SORT_KEY,
    MESSAGE_TABLE_TTL_ATTRIBUTE,
} from '@kitchensink/messaging';
import { publicReaderKeyParameter } from '@kitchensink/recipe-core/public-reader-key';
import { DATABASE_ROLES } from '@kitchensink/db-schema-guard';
import { stageDimensions } from '@kitchensink/metric-dimensions';
import {
    AcceptedNagFindings,
    clerkAuthEnvironment,
    acceptNagFindings,
    CONTAINER_INSIGHTS_TIER,
    subscribeAlarmEmail,
    schemaCurrencyEnvironment,
} from '@radicle-co/infra-shared/security';

import { importAlarmRelayArn, relayAlarmTransitions } from './alarmRelaySubscription.js';
import { holdScheduledRulesForTheSandbox } from './scheduledRuleGate.js';

/**
 * Canonical food worker metric names — MUST stay byte-identical to `src/observability/emfMetrics.ts`
 * `FOOD_METRIC` (the worker emits these EMF metric names; the dashboard charts and the alarms alarm on
 * them). Re-declared rather than imported because the infra tsconfig's `rootDir` forbids reaching into
 * `src` (TS6059).
 *
 * ⚠️ NO CDK TEST CROSS-CHECKS THIS AGAINST THE SOURCE CONSTANTS.
 * `infra/__tests__/FoodServiceStack.test.ts` declares a THIRD copy of its own, so it only proves the
 * synthesized template matches itself. The real guard is repo-wide and lives in
 * `packages/tools/repoGuards/__tests__/serviceInfraWiringInvariants.test.ts` W3: an alarm on a custom
 * metric must watch a name that appears as a string literal in the service's runtime sources, so an
 * alarm on a renamed or never-implemented metric reds there. Do not re-add the claim about a local one.
 */
/**
 * The worker lease window in seconds — a copy of `FOOD_LEASE_FLOOR_SECONDS` (`src/worker/leaseWindow.ts`,
 * which is also the default of `FOOD_LEASE_TIMEOUT_SECONDS`), for the same `rootDir` reason as
 * {@link FOOD_METRIC} above. `FoodServiceStack.test.ts` reads that module's SOURCE and derives the value,
 * so the copy cannot drift silently.
 */
const FOOD_LEASE_FLOOR_SECONDS = 250;

/**
 * Seconds of genuinely un-drained demand, on TOP of one lease window, before the freshness alarm fires.
 * This is the "5 minutes" the alarm has always meant; the lease term in front of it is what stops an
 * ordinary crash recovery counting as five minutes of neglect.
 */
const PENDING_AGE_GRACE_SECONDS = 300;

/** The share of a stage's remote searches, in percent, that pages when it goes dark for three periods running. */
const REMOTE_SEARCH_DARK_PERCENT = 50;

/** The fewest remote searches a five-minute period needs before the unavailable rate is judged at all. */
const REMOTE_SEARCH_MIN_SEARCHES = 5;

const FOOD_METRIC_NAMESPACE = 'Commise/Food';
const FOOD_METRIC = {
    fetchQueueDepth: 'food-fetch-queue-depth',
    resolutionLatencySeconds: 'food-resolution-latency-seconds',
    sourceRollingWindowCount: 'source-rolling-window-count',
    sourceRateLimitRemaining: 'source-rate-limit-remaining',
    unresolvedBacklog: 'food-unresolved-backlog',
    tombstoneCount: 'food-tombstone-count',
    failedBacklog: 'food-failed-backlog',
    pendingAgeSeconds: 'food-fetch-pending-age-seconds',
    inFlightLeases: 'food-in-flight-leases',
    workerErrorCount: 'food-worker-error-count',
    localStoreServeRate: 'food-local-store-serve-rate',
    retryBudgetExhausted: 'food-retry-budget-exhausted',
    forwardUnresolved: 'food-forward-unresolved',
    lineageMatch: 'food-lineage-match',
    remoteSearchUnavailableRate: 'remote-search-unavailable-rate',
} as const;

/** The single shared base logical database on the persistent platform instance (ADR-0006). */
export const BASE_FOOD_DATABASE_NAME = 'kitchensink_food';

/**
 * Resolve the food service's logical database name for a stage.
 *
 * Base stages (`stage === baseStage`, i.e. prod/sandbox) use the imported shared `kitchensink_food`
 * database. A per-PR stage gets an isolated logical database `kitchensink_food_{suffix}` on the SAME
 * shared instance, where the suffix is the stage sanitized to a valid lowercase pg identifier (e.g.
 * `pr-7` → `kitchensink_food_pr_7`). The result always matches `^kitchensink_food(_[a-z0-9_]+)?$`, the
 * pattern the migration runner validates before quoting it into `CREATE DATABASE` (ADR-0006).
 *
 * @param stage - The deploy stage (identity: naming/routing/DB isolation).
 * @param baseStage - The persistent platform stage the deploy rides (prod → prod, else → sandbox).
 * @param importedBaseName - The `Fn.importValue` token for the base stage's `FoodDatabaseName` export.
 * @returns The imported base name for a base stage, else the derived per-PR database name.
 */
export function foodDatabaseNameForStage(stage: string, baseStage: string, importedBaseName: string): string {
    if (stage === baseStage) {
        return importedBaseName;
    }

    const suffix = stage
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        // Single-character and anchored, matching `recipeDatabaseNameForStage` in `@kitchensink/recipe-core`,
        // which owns this rule and states the reasoning: the collapse above turns every maximal run of
        // non-alphanumerics into exactly one `_`, so `+` could never consume a second character, while the
        // `_+$` form it replaces is quadratic on a long underscore run (CodeQL `js/polynomial-redos`).
        // ⚠️ That copy got the fix and this one did not, which is the drift this comment exists to end; the
        // two cannot share a module until a home exists that both a workspace package and a CDK app outside
        // the workspace can import.
        .replace(/^_/, '')
        .replace(/_$/, '');

    if (suffix === '') {
        throw new Error(
            `Cannot derive a per-PR food database name from stage '${stage}': it sanitizes to an empty ` +
                'suffix. A non-base stage must contain at least one alphanumeric character.',
        );
    }

    return `${BASE_FOOD_DATABASE_NAME}_${suffix}`;
}

/**
 * Resolve the food service's DNS label (the `Host` header + A-record name) for a stage.
 *
 * The shared ALB certificate covers `commise.app`, `*.commise.app`, and `*.sandbox.commise.app` (ADR-0003 /
 * DomainStack) — all **single-label** wildcards. prod is the bare label `food` (`food.commise.app`); every
 * other stage uses the DASH form, `food-{stage}` → `food-pr-7.commise.app`, because a 3-label
 * `food.pr-7.commise.app` matches no wildcard and fails the TLS handshake (ADR-0006; matches the
 * `{service}-pr-{N}.commise.app` convention in `sandbox-deploy.yml`). Pure, total.
 *
 * There is deliberately NO way to produce a stage-qualified `food.{stage}` host — every PR deploys its own
 * food service and prod is the only persistent one, so that label has no referent and this function takes no
 * `baseStage` to compare against. Which stages may be deployed is decided in `infra/bin/app.ts`.
 *
 * @param stage - The deploy stage.
 * @returns The subdomain label to prefix onto the apex domain.
 */
export function foodSubdomainForStage(stage: string): string {
    // Delegated to the SHARED authority (plan U18) — the shape lives once in `@kitchensink/alb`, beside
    // the listener priorities and the internal-origin host, for the drift reason both of those moved.
    return publicSubdomainForStage('food', stage);
}

/**
 * The food service's full public ORIGIN for a stage — the one authoritative composition of
 * {@link foodSubdomainForStage} with the apex domain.
 *
 * Used by this stack for its own `serviceUrl`/DNS record AND by `infra/bin/printFoodHost.ts`, which is how
 * the recipe deploy learns which food service to point `RECIPE_FOOD_SERVICE_URL` at (issue #120). One
 * function so a pipeline can never grow a second, drifting copy of the host shape in YAML. Pure, total.
 *
 * @param stage - The deploy stage.
 * @param domainName - The apex domain.
 * @returns The `https://` origin, no trailing slash.
 */
export function foodServiceOriginForStage(stage: string, domainName: string): string {
    return `https://${foodSubdomainForStage(stage)}.${domainName}`;
}

/** Props for {@link FoodServiceStack}. */
export interface FoodServiceStackProps extends StackProps {
    /**
     * The log forwarder's ARN, resolved in CI. Absent means no subscription filter is attached —
     * see the drain comment in the body for the deadlock that makes absence a supported state (ADR-0042).
     */
    readonly logForwarderArn?: string;

    /**
     * Email that receives this stack's alarms (R3.2 / plan U11). Supplied per-stage from
     * `COST_ALERT_EMAIL` / the `costAlertEmail` context in `infra/bin/app.ts`; when omitted the topic is
     * created with NO subscription, so no address is ever baked into a committed template (this repo is
     * public).
     */
    readonly alertEmail?: string;

    /**
     * Whether this stack creates its CloudWatch alarms. Resolved at SYNTH time from `ALARMS_ENABLED`, which
     * the deploy pipeline reads from `/kitchensink/{stage}/observability/alarms-enabled`; the default is OFF,
     * so a sandbox or `pr-{N}` preview provisions none.
     *
     * ⛔ REQUIRED rather than optional — an optional prop lets a call site keep the old behaviour by saying
     * nothing. And never read from SSM inside CDK: `valueForStringParameter` resolves at DEPLOY time and
     * returns a token, so gating on it compiles, deploys, and does nothing. Both rules are enforced by
     * `packages/tools/repoGuards/__tests__/alarmFeatureFlag.test.ts`.
     */
    readonly alarmsEnabled: boolean;

    /** Deploy stage (`prod`, `sandbox`, `pr-{N}`, …) — drives naming, tagging, routing, DB isolation. */
    readonly stage: string;
    /**
     * The persistent platform stage this deploy imports from (ADR-0006): `prod → prod`, everything
     * else → `sandbox`. All platform imports (network/data/alb/domain, the USDA key secret, the VPC)
     * resolve against `baseStage`; `stage` still drives names, tags, routing, the EventBus, the per-PR
     * DB name, and cleanup. Defaults to `stage` (a stage is its own base) so a base-stage synth is
     * byte-identical to the pre-ADR-0006 template.
     */
    readonly baseStage?: string;
    /** Apex domain for the service's `food[.stage].{domain}` record. */
    readonly domainName: string;
    /** Container image tag (commit SHA) for the API and worker tasks. */
    readonly imageTag: string;
    /** Desired count for the ALB-fronted API service. */
    readonly desiredCount: number;
    /** Desired count for the Fargate fetch worker (FR-022: exactly one consumer at MVP). */
    readonly workerDesiredCount: number;
    /** Shared VPC id to import. */
    readonly vpcId: string;
    /** Optional UNRESOLVED-candidate TTL (days) for the change-refresh task (`FOOD_UNRESOLVED_TTL_DAYS`). */
    readonly unresolvedTtlDays?: number;
}

/**
 * Food service infrastructure (feature 003).
 *
 * Mirrors `IdentityServiceStack`: an ECS/Fargate NestJS service fronted by the shared per-stage ALB
 * (owned by the global infra) via a host-based listener rule. Additionally defines the **Fargate
 * consumer worker** (single desired count — the Postgres `fetch_queue` is the demand queue, so there
 * is NO SQS), the **change-refresh Fargate scheduled task** (EventBridge → ECS `RunTask`, T-001c), and
 * the food **observability** surface (EMF-backed dashboard + alarms). It does NOT create an RDS instance — it `Fn.importValue`s the shared
 * `kitchensink-data-{stage}` exports plus `:FoodDbSecretArn` / `:FoodDatabaseName` and connects to the
 * `kitchensink_food` database.
 *
 * Subnet placement (ADR-0004): the API + worker + change-refresh Fargate workloads run in PUBLIC
 * subnets with `assignPublicIp` (egress to USDA/AWS via the IGW, inbound locked to the service SG). The
 * migration-runner Lambda is the ONLY food workload on the NAT (a VPC Lambda cannot egress via a public
 * IP, and it must reach the private RDS).
 *
 * @implements ARCH-001 FR-022 FR-031 FR-032 FR-046 FR-048 SC-002 SC-006
 */
export class FoodServiceStack extends Stack {
    /** Public HTTPS URL of the food API. */
    public readonly serviceUrl: string;
    /** ECS service name of the Fargate fetch worker (exported for ops/deploy tooling). */
    public readonly foodFetchWorkerServiceName: string;

    public constructor(scope: Construct, id: string, props: FoodServiceStackProps) {
        super(scope, id, props);

        // ⚠️ DELIBERATE — ADR-0060. Outside prod, every scheduled rule in this stack synthesizes DISABLED and tagged
        // with its stage; the sandbox scheduler's `sync` switches it on only while the stage is up. Prod: no change.
        holdScheduledRulesForTheSandbox(this, props.stage);

        const { stage, imageTag, desiredCount, workerDesiredCount, vpcId, domainName } = props;

        // ADR-0006: platform imports ride the persistent BASE stage (prod → prod, else → sandbox); the
        // `stage` above still drives naming/tagging/routing/DB-isolation. For prod/sandbox stage ===
        // baseStage, so every import string below is unchanged and the synthesized template does not
        // diff. `vpcId` is supplied by the caller already pointing at the base stage's VPC.
        const baseStage = props.baseStage ?? stage;

        // Fargate Spot for non-prod (ADR-0008). Prod runs on-demand `FARGATE` (unchanged → no prod
        // diff); every non-prod stage (sandbox + ephemeral pr-{N} previews) runs interruption-tolerant
        // `FARGATE_SPOT` — the previews are disposable and the fetch worker is idempotent (leased
        // fetch_queue rows re-lease after an interruption). The cluster must advertise the FARGATE_SPOT
        // capacity provider before a service/task strategy can bind, so the flag and strategy are gated
        // together on `stage`, NOT `baseStage` (a pr-{N} preview must run Spot even though it imports
        // the sandbox platform).
        const useSpot = stage !== 'prod';
        const capacityProviderStrategies = useSpot ? [{ capacityProvider: 'FARGATE_SPOT', weight: 1 }] : undefined;
        // ADR-0008, amended 2026-10-22 (owner ruling): the API a test run calls runs ON-DEMAND outside prod. One Spot
        // task means a minute of 503s on every interruption (the pr-91 recipe API, 2026-10-22). A strategy, not a
        // launch type, so an existing service updates in place; prod keeps `undefined` and does not diff.
        const apiCapacityProviderStrategies = useSpot ? [{ capacityProvider: 'FARGATE', weight: 1 }] : undefined;

        const vpc = ec2.Vpc.fromLookup(this, 'ImportedVpc', { vpcId });

        const albSecurityGroup = ec2.SecurityGroup.fromSecurityGroupId(
            this,
            'ImportedAlbSg',
            Fn.importValue(`kitchensink-network-${baseStage}:AlbSecurityGroupId`),
        );

        const serviceSecurityGroup = ec2.SecurityGroup.fromSecurityGroupId(
            this,
            'ImportedServiceSg',
            Fn.importValue(`kitchensink-network-${baseStage}:ServiceSecurityGroupId`),
        );

        // NO RDS is created here — the instance is owned by the global DataStack. `food_app` connects via
        // RDS IAM auth (feature 003), so there is no DB secret to import; the instance resource id is
        // imported so `grantConnect` can scope `rds-db:connect` to the food_app db-user.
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

        const repository = ecr.Repository.fromRepositoryName(this, 'FoodServiceRepository', 'kitchensink-food');

        const cluster = new ecs.Cluster(this, 'FoodServiceCluster', {
            vpc,
            // Per-stage observability depth (ADR-0007, amended 2026-08-27). ONE resolver shared by all three
            // service stacks — prod and named non-prod run the STANDARD tier, `pr-{N}` runs none, and NO stage
            // resolves to ENHANCED any more. ENHANCED's unbounded `TaskId` dimension was 81% of a $155/mo
            // CloudWatch bill; see containerInsights.ts for the measurement.
            containerInsightsV2: CONTAINER_INSIGHTS_TIER,
            // ADR-0008: advertise the FARGATE_SPOT capacity provider for non-prod only. `false` (prod)
            // creates no ClusterCapacityProviderAssociations resource, so the prod template is unchanged.
            enableFargateCapacityProviders: useSpot,
        });

        const taskExecutionRole = new iam.Role(this, 'FoodTaskExecutionRole', {
            assumedBy: new iam.ServicePrincipal('ecs-tasks.amazonaws.com'),
            managedPolicies: [
                iam.ManagedPolicy.fromAwsManagedPolicyName('service-role/AmazonECSTaskExecutionRolePolicy'),
            ],
        });
        // ARCH-IT-4: no manual `secretsmanager:GetSecretValue` on `*` here. Every secret a container's
        // `secrets:` block references is granted to the execution role, scoped to that one secret, by
        // `ecs.Secret.fromSecretsManager` itself. (Food connects to RDS via IAM auth, so there is no DB
        // secret.) A wildcard statement would let these tasks read EVERY secret in the account, so it is
        // omitted (verified against the synthesized policy).

        // EventBridge bus the worker uses to signal fetch lifecycle (no SQS). The completion event
        // (`FoodFetchCompleted`) is still emitted as part of the event contract for future consumers;
        // there is deliberately NO rule consumer on the bus right now (the prior search-indexer rule
        // was removed — T-180 ships search_vector as a STORED generated column, so no indexer is needed).
        const eventBus = new events.EventBus(this, 'FoodEventBus', {
            eventBusName: `kitchensink-food-${stage}`,
        });

        // Per-PR logical database isolation (ADR-0006). A base stage (prod/sandbox) uses the imported
        // shared `kitchensink_food`; a per-PR stage gets `kitchensink_food_pr_{N}` on the SAME shared
        // instance. For base stages this equals the imported token, so the template does not diff.
        const importedFoodDatabaseName = Fn.importValue(`kitchensink-data-${baseStage}:FoodDatabaseName`);
        const foodDatabaseName = foodDatabaseNameForStage(stage, baseStage, importedFoodDatabaseName);

        // ── The message substrate (R1, plan U5/U6) ──────────────────────────────────────────────
        //
        // Ownership splits on stage, and the reason is mechanical rather than stylistic. A BASE stage's
        // table is owned by `MessageSubstrateStack` in the global app; a `pr-{N}` preview's table is
        // created HERE, because `packages/infra/global/bin/app.ts` tags that whole app
        // with its persistent TIER (`sandbox`/`production`) and sandbox-deploy never runs it with
        // `stage=pr-{N}` — a per-PR table added there would never be created, and if it were it would carry
        // a tag no per-PR teardown can claim, leaking a table per closed PR forever. This stack is already
        // deployed per-PR and already tagged `Environment=pr-{N}-sandbox`, so a table created here is torn down
        // with the preview. Mirrors `foodDatabaseNameForStage`'s `stage === baseStage` branch.
        const ownsPerPrSubstrate = stage !== baseStage;
        const messageTable = ownsPerPrSubstrate
            ? new dynamodb.Table(this, 'FoodMessageTable', {
                  tableName: messageTableNameForStage(stage),
                  // ⛔ The shape is declared ONCE, in `@kitchensink/messaging`. The integration tier
                  // stands up a local twin of this table and used to derive it by synthesizing this very
                  // stack — impossible now that a CDK app owns its own aws-cdk-lib — so both sides read the
                  // same constants, and the stack test asserts the synthesized table still matches them.
                  partitionKey: { name: MESSAGE_TABLE_PARTITION_KEY, type: dynamodb.AttributeType.STRING },
                  sortKey: { name: MESSAGE_TABLE_SORT_KEY, type: dynamodb.AttributeType.STRING },
                  billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
                  // ⚠️ NUMBER-typed at write time (U6). A string TTL is SILENTLY ignored by DynamoDB —
                  // nothing expires, nothing errors, and a per-PR table grows unbounded.
                  timeToLiveAttribute: MESSAGE_TABLE_TTL_ATTRIBUTE,
                  stream: dynamodb.StreamViewType.KEYS_ONLY,
                  removalPolicy: RemovalPolicy.DESTROY,
              })
            : undefined;

        if (messageTable !== undefined) {
            // ⛔ The SAME decision as `MessageSubstrateStack`'s base-stage table (ADR-0013 triage
            // 2026-09-03), applied to the per-PR twin because it is the same shape for the same reasons.
            // ⚠️ It is applied here rather than left alone precisely BECAUSE the cdk-nag census measures at
            // `prod` only: this table exists solely at a `pr-{N}` stage, so its identical `DDB3` finding is
            // currently invisible to that census — and invisible is not decided.
            acceptNagFindings(messageTable, AcceptedNagFindings.MESSAGE_SUBSTRATE_ROWS_OUTLIVE_NOTHING);
        }

        // The table this stage's producers write to: the one just created, or the base stage's, resolved
        // from SSM at DEPLOY time. ⛔ SSM, never `Fn.importValue`: a per-PR substrate export IS deleted on
        // PR close, and `RecipeServiceStack` documents what that costs — PR-close deletes a PR's stacks in
        // no fixed order, so an importing stack holds the export hostage and deadlocks the teardown,
        // unattended, in CI (the ADR-0002 export-in-use failure).
        const messageTableName =
            messageTable?.tableName ??
            ssm.StringParameter.valueForStringParameter(this, messageTableNameParameter(baseStage));
        const messageTableArn =
            messageTable?.tableArn ??
            ssm.StringParameter.valueForStringParameter(this, messageTableArnParameter(baseStage));

        // When this stack OWNS the per-PR table it must also publish its coordinates, because it is not the
        // only producer in the preview: the recipe import processors write to the SAME table (there is one
        // substrate per stage, not one per producer — a group split across two tables is a consumer that
        // silently sees half its messages). Ordering is already guaranteed by ADR-0010: `deploy-food` gates
        // `deploy-recipe`, and food is ensure-exists deployed on every non-closed pull-request event, so
        // these parameters exist before any reader runs. They are stack-owned, so PR close removes them.
        if (messageTable !== undefined) {
            new ssm.StringParameter(this, 'FoodMessageTableNameParameter', {
                parameterName: messageTableNameParameter(stage),
                stringValue: messageTable.tableName,
                description: 'The per-PR message-substrate table name every producer in this preview writes to',
            });

            new ssm.StringParameter(this, 'FoodMessageTableArnParameter', {
                parameterName: messageTableArnParameter(stage),
                stringValue: messageTable.tableArn,
                description: 'The per-PR message-substrate table ARN producers are granted PutItem on',
            });
        }

        // ── Sentry, for the API, the worker and the change-refresh task (plan U17/U22) ──
        //
        // ⛔ Per-STAGE parameter at the BASE stage: a `pr-{N}` preview has no Sentry project of its own and
        // resolves sandbox's, separating itself by the `environment` tag. That is what keeps previews from
        // costing a project each.
        //
        // ⚠️ `SENTRY_DSN` has been DECLARED in `config/env.schema.ts` all along with nothing reading it and
        // nothing supplying it — an optional variable that was never set, so the schema documented an
        // intention rather than a wiring. This is the line that makes it true.
        const sentryEnvironment: Record<string, string> = {
            SENTRY_DSN: ssm.StringParameter.valueForStringParameter(
                this,
                `/kitchensink/${baseStage}/sentry/food-service-dsn`,
            ),
            SENTRY_TRACES_SAMPLE_RATE: stage === 'prod' ? '0.1' : '1.0',
            SENTRY_RELEASE: process.env['SENTRY_RELEASE'] ?? stage,
        };

        const foodDbEnvironment: Record<string, string> = {
            NODE_ENV: 'production',
            STAGE: stage,
            ...sentryEnvironment,
            // ⛔ The boot-time schema-currency check's mode (ADR-0035). Ships as `warn`, where it reports and
            // lets the task serve; `enforce` refuses a boot against a database behind this release. The flip
            // is a DEPLOY-TIME setting rather than a code change, so the soak has an ending somebody will
            // actually reach for — and an unset or unrecognised value normalises to `warn` at synth, so a
            // typo cannot arm a check that can crash-loop a service.
            ...schemaCurrencyEnvironment(process.env),
            DB_HOST: database.dbInstanceEndpointAddress,
            DB_PORT: Fn.importValue(`kitchensink-data-${baseStage}:DatabasePort`),
            DB_NAME: foodDatabaseName,
            // `food_app` authenticates via RDS IAM (no password) — see src/database/poolConfig.ts.
            DB_USERNAME: DATABASE_ROLES.food.app,
            FOOD_EVENT_BUS_NAME: eventBus.eventBusName,
            // The substrate the worker's FoodEventEmitter publishes to (U6). Absent locally → ConsolePublisher.
            MESSAGE_TABLE_NAME: messageTableName,
            // Clerk session-token verification (FoodAuthGuard → verifyClerkToken). The JWT *public* key
            // and the authorized-parties allowlist are non-secret, resolved from SSM at deploy — same
            // wiring as the identity service. Without these the guard fail-closes and every `/api/v1/foods/*`
            // request is 401. Prod reads prod params; every other stage (incl. `pr-{N}`) reads the shared
            // sandbox (dev-instance) params, matching `baseStage`.
            // ⛔ Clerk auth env — the ONE definition lives in `@radicle-co/infra-shared/security`
            // (`clerkAuthEnvironment`): the JWT public key, EXACTLY ONE azp mode (prod = exact-match list,
            // non-prod = anchored preview pattern + preview mode), and the every-stage native-admission gate.
            // Extracted 2026-09-02 after this same rule, written by hand in three stacks, had to be corrected
            // in three places — the shape that already cost this repo the ALB priority collision.
            ...clerkAuthEnvironment(this, baseStage),
            // CR-002 / U4b / R11 — the PUBLIC EdDSA verification key for the internal service-principal
            // erasure route (`FoodServiceErasureAuthService`). Non-secret, resolved from SSM at deploy (same
            // wiring as CLERK_JWT_KEY). The matching PRIVATE key is held only by the identity deletion-worker
            // / erasure-reconciliation Lambdas. Absent → the internal route fails closed (401). Per-stage
            // keypair (pr-{N} shares the sandbox key via baseStage), matching the shared-service model.
            FOOD_SERVICE_PRINCIPAL_JWT_KEY: ssm.StringParameter.valueForStringParameter(
                this,
                `/kitchensink/${baseStage}/food/service-principal-jwt-public-key`,
            ),
        };

        // Stage-gated azp enforcement (ADR-0001), mirroring the identity service. Prod: exact-match list.
        // Non-prod (sandbox / pr-{N}, baseStage=sandbox): the self-owned preview pattern for per-PR
        // subdomains, with the preview MODE (strict|transition) from SSM so the cutover + rollback is an
        // SSM change + task restart, not a code deploy. These are mutually exclusive per the food config.

        // Optional load-test override (see packages/tools/loadtest, ADR-0053 §6): a preview can lower a source's
        // declared limit via CDK context, as the JSON the service reads from `FOOD_SOURCE_LIMIT_OVERRIDES`
        // (`-c 'foodSourceLimitOverrides={"usda":{"requests":15,"windowSeconds":60}}'`), to watch a window fill and
        // drain under real load without 900+ USDA calls or an hour's wait. The service refuses at boot an override
        // that would RAISE a limit. Absent on normal deploys → every source runs at its declared limit → no diff.
        //
        // ⛔ The two retired source-agnostic keys are refused here rather than ignored: a deploy still passing them
        // would synthesize clean and run at the declared limits the operator meant to lower.
        for (const retired of ['foodSourceRateLimitPerHour', 'foodSourceWindowSeconds']) {
            if (this.node.tryGetContext(retired) !== undefined) {
                throw new Error(
                    `CDK context '${retired}' is retired (ADR-0053 §6); pass foodSourceLimitOverrides as JSON instead`,
                );
            }
        }

        const limitOverrides: unknown = this.node.tryGetContext('foodSourceLimitOverrides');

        if (limitOverrides !== undefined) {
            foodDbEnvironment['FOOD_SOURCE_LIMIT_OVERRIDES'] =
                typeof limitOverrides === 'string' ? limitOverrides : JSON.stringify(limitOverrides);
        }

        // Source API credential (`USDA_API_KEY`). The Nest app env validation requires it
        // (config/env.schema.ts) and both the worker and the change-refresh entrypoint THROW without it,
        // so all three containers receive it — injected from Secrets Manager as an `ecs.Secret` (like the
        // DB creds) so the value never lands in the CloudFormation template. The secret is created
        // out-of-band per stage (it is an externally-issued third-party key CDK cannot generate) and
        // imported here by name; the value is set via `aws secretsmanager put-secret-value`.
        const usdaApiKeySecret = secretsmanager.Secret.fromSecretNameV2(
            this,
            'ImportedUsdaApiKeySecret',
            `kitchensink/${baseStage}/food/usda-api-key`,
        );

        const sourceCredentialsSecrets = {
            USDA_API_KEY: ecs.Secret.fromSecretsManager(usdaApiKeySecret),
        };

        // ── The remote search service (ADR-0055 points 3, 7 and 10) ────────────────────────────────────
        //
        // The API calls the search copy at THIS stage (a preview runs its own, as it runs its own food), whose
        // origin that copy publishes to SSM (`packages/services/remote-search/infra`). It signs with the BASE
        // stage's key, which every copy at the base stage trusts (`RemoteSearchSharedStack` in
        // `packages/infra/global`). All three are resolved at deploy, from SSM rather than `Fn.importValue`, so
        // PR-close may delete the stacks in either order; and because CloudFormation cannot see the dependency,
        // every pipeline deploys the search stack first.
        const signingKeyParameter = (name: RemoteSearchSharedParameter): string =>
            ssm.StringParameter.valueForStringParameter(this, remoteSearchSharedParameter(baseStage, name));
        const remoteSearchSigningKey = secretsmanager.Secret.fromSecretCompleteArn(
            this,
            'ImportedRemoteSearchSigningKey',
            signingKeyParameter('signing-key-secret-arn'),
        );
        // The key that seals a remote hit's reference (point 10): food's own, per stage, generated by Secrets
        // Manager. 43 characters from exactly the 64 of the base64url alphabet are 32 random bytes as unpadded
        // base64url, the form `config/env.schema.ts` reads.
        const remoteReferenceKey = new secretsmanager.Secret(this, 'FoodRemoteReferenceKey', {
            description: `Seals the references food issues for remote search hits (${stage}), ADR-0055 point 10`,
            generateSecretString: {
                passwordLength: 43,
                excludeCharacters: '!"#$%&\'()*+,./:;<=>?@[\\]^`{|}~',
                includeSpace: false,
                requireEachIncludedType: false,
            },
        });

        // ADR-0020 trap 5's secret origin header: defined only on the stage the CloudFront edge fronts, where the
        // listener rule below demands it. Read once, because it decides two things: that rule's condition, and how
        // many proxies stand in front of the API.
        const originHeader = edgeOriginHeaderFor(stage);

        // The proxies that append to `X-Forwarded-For` before a request reaches the API: the ALB always, and
        // CloudFront as well where the rule demands the edge's header, because then no request arrives any other
        // way. The auth shedder counts this many entries from the right to find the client (security review F8).
        const trustedProxyHops = originHeader === undefined ? 1 : 2;

        // ── API service (ECS/Fargate behind the shared ALB) ─────────────────────────────────────
        const apiTaskRole = new iam.Role(this, 'FoodApiTaskRole', {
            assumedBy: new iam.ServicePrincipal('ecs-tasks.amazonaws.com'),
            description: 'Least-privilege runtime role for the food API',
        });
        database.grantConnect(apiTaskRole, DATABASE_ROLES.food.app);
        eventBus.grantPutEventsTo(apiTaskRole);

        const apiTaskDefinition = new ecs.FargateTaskDefinition(this, 'FoodApiTaskDefinition', {
            cpu: 512,
            memoryLimitMiB: 1024,
            runtimePlatform: {
                operatingSystemFamily: ecs.OperatingSystemFamily.LINUX,
                cpuArchitecture: ecs.CpuArchitecture.X86_64,
            },
            executionRole: taskExecutionRole,
            taskRole: apiTaskRole,
        });

        // AwsSolutions-ECS2 accepted: every plaintext container Environment entry here is non-secret, and
        // every real secret is injected via ecs.Secret.fromSecretsManager (i.e. under Secrets, not
        // Environment). Justification -- including the invariant it depends on -- in
        // @radicle-co/infra-shared/security.
        acceptNagFindings(apiTaskDefinition, AcceptedNagFindings.TASK_ENVIRONMENT_HOLDS_NO_SECRET);

        // ⚠️ Deleted with its stack outside production (ADR-0061): the midnight reclaim deletes this stack and
        // Sandbox Up rebuilds it, so a retained group would leak (or, when named, fail the rebuild with AlreadyExists).
        const apiLogGroup = new logs.LogGroup(this, 'FoodApiLogGroup', {
            retention: logs.RetentionDays.ONE_MONTH,
            removalPolicy: props.stage === 'prod' ? RemovalPolicy.RETAIN : RemovalPolicy.DESTROY,
        });

        apiTaskDefinition.addContainer('FoodApiContainer', {
            image: ecs.ContainerImage.fromEcrRepository(repository, imageTag),
            logging: ecs.LogDrivers.awsLogs({ streamPrefix: 'food-service', logGroup: apiLogGroup }),
            environment: {
                ...foodDbEnvironment,
                PORT: '3000',
                FOOD_TRUSTED_PROXY_HOPS: String(trustedProxyHops),
                REMOTE_SEARCH_ORIGIN: ssm.StringParameter.valueForStringParameter(
                    this,
                    remoteSearchOriginParameter(stage),
                ),
                REMOTE_SEARCH_KEY_PAIR_ID: signingKeyParameter('key-pair-id'),
                // The public keys of the base stage's public-reader token (003A). The API alone verifies it.
                FOOD_PUBLIC_READER_JWKS: ssm.StringParameter.valueForStringParameter(
                    this,
                    publicReaderKeyParameter(baseStage, 'jwks'),
                ),
            },
            secrets: {
                ...sourceCredentialsSecrets,
                REMOTE_SEARCH_SIGNING_KEY: ecs.Secret.fromSecretsManager(remoteSearchSigningKey),
                FOOD_REMOTE_REFERENCE_KEY: ecs.Secret.fromSecretsManager(remoteReferenceKey),
            },
            // ⛔ `--import` loads Sentry BEFORE the app (plan U17). `@sentry/nestjs` instruments modules by
            // patching them as they load, so anything imported first is never instrumented.
            command: ['node', '--import', './dist/src/instrument.js', 'dist/src/main.js'],
            portMappings: [{ containerPort: 3000 }],
            healthCheck: {
                command: ['CMD-SHELL', 'curl -f http://localhost:3000/health || exit 1'],
                interval: Duration.seconds(30),
                timeout: Duration.seconds(10),
                retries: 3,
                startPeriod: Duration.seconds(60),
            },
        });

        const apiService = new ecs.FargateService(this, 'FoodApiService', {
            cluster,
            taskDefinition: apiTaskDefinition,
            desiredCount,
            // ADR-0008 (amended 2026-10-22): non-prod runs on the on-demand FARGATE provider (undefined for prod keeps
            // on-demand LaunchType FARGATE → no prod diff). Providing a strategy omits LaunchType from the resource.
            capacityProviderStrategies: apiCapacityProviderStrategies,
            // Public subnet + public IP so the task egresses to USDA/AWS via the Internet Gateway (free)
            // instead of the NAT. Inbound stays locked to the ALB SG (serviceSecurityGroup), so the
            // public IP is egress-only; the task still reaches the private RDS intra-VPC by SG. This
            // keeps the NAT serving ONLY the migration-runner Lambda (ADR-0004 minimize-nat).
            assignPublicIp: true,
            vpcSubnets: { subnetType: ec2.SubnetType.PUBLIC },
            securityGroups: [serviceSecurityGroup],
            // 100, NOT 50, and it is load-bearing at `desiredCount: 1`. ECS keeps
            // `floor(desiredCount * minimumHealthyPercent / 100)` tasks running through a rolling deploy: at
            // two tasks 50% kept one serving, but at ONE task it floors to ZERO — permitting ECS to stop the
            // only task before its replacement is up, so the task-count saving would have quietly bought
            // deploy downtime. With `maximumPercent: 200` this is start-new-then-stop-old.
            minHealthyPercent: 100,
            maxHealthyPercent: 200,
            healthCheckGracePeriod: Duration.seconds(120),
            circuitBreaker: { rollback: true },
        });

        // ── Fargate consumer worker (single desired count; LISTEN/NOTIFY drain loop) ─────────────
        const workerTaskRole = new iam.Role(this, 'FoodWorkerTaskRole', {
            assumedBy: new iam.ServicePrincipal('ecs-tasks.amazonaws.com'),
            description: 'Least-privilege runtime role for the food fetch worker',
        });
        database.grantConnect(workerTaskRole, DATABASE_ROLES.food.app);
        eventBus.grantPutEventsTo(workerTaskRole);

        const workerTaskDefinition = new ecs.FargateTaskDefinition(this, 'FoodWorkerTaskDefinition', {
            cpu: 256,
            memoryLimitMiB: 512,
            runtimePlatform: {
                operatingSystemFamily: ecs.OperatingSystemFamily.LINUX,
                cpuArchitecture: ecs.CpuArchitecture.X86_64,
            },
            executionRole: taskExecutionRole,
            taskRole: workerTaskRole,
        });

        // AwsSolutions-ECS2 accepted: every plaintext container Environment entry here is non-secret, and
        // every real secret is injected via ecs.Secret.fromSecretsManager (i.e. under Secrets, not
        // Environment). Justification -- including the invariant it depends on -- in
        // @radicle-co/infra-shared/security.
        acceptNagFindings(workerTaskDefinition, AcceptedNagFindings.TASK_ENVIRONMENT_HOLDS_NO_SECRET);

        // ── Producer IAM for the substrate (R1.4, plan U6) ───────────────────────────────────────
        //
        // `PutItem` on ONE table ARN. Nothing else: no Query, no Scan, no GetItem, no DeleteItem. The
        // producer half is fire-and-forget by design and never reads what it wrote — a read grant here
        // would be a permission with no caller, i.e. exactly the surface an attacker inherits if the worker
        // is compromised. It is also the practical guard on KTD-4: the substrate must not become a place
        // the food worker can go looking for a user↔food linkage that lives outside food's erasure
        // boundary.
        workerTaskDefinition.addToTaskRolePolicy(
            new iam.PolicyStatement({
                sid: 'FoodWorkerPublishesMessages',
                actions: ['dynamodb:PutItem'],
                resources: [messageTableArn],
            }),
        );

        // ⚠️ Deleted with its stack outside production (ADR-0061): the midnight reclaim deletes this stack and
        // Sandbox Up rebuilds it, so a retained group would leak (or, when named, fail the rebuild with AlreadyExists).
        const workerLogGroup = new logs.LogGroup(this, 'FoodWorkerLogGroup', {
            retention: logs.RetentionDays.ONE_MONTH,
            removalPolicy: props.stage === 'prod' ? RemovalPolicy.RETAIN : RemovalPolicy.DESTROY,
        });

        workerTaskDefinition.addContainer('FoodWorkerContainer', {
            image: ecs.ContainerImage.fromEcrRepository(repository, imageTag),
            logging: ecs.LogDrivers.awsLogs({ streamPrefix: 'food-worker', logGroup: workerLogGroup }),
            environment: { ...foodDbEnvironment, FOOD_WORKER: '1' },
            secrets: { ...sourceCredentialsSecrets },
            // ⛔ `--import` loads Sentry BEFORE the app (plan U17). `@sentry/nestjs` instruments modules by
            // patching them as they load, so anything imported first is never instrumented.
            command: ['node', '--import', './dist/src/instrument.js', 'dist/src/worker/main.js'],
        });

        const workerService = new ecs.FargateService(this, 'FoodFetchWorkerService', {
            cluster,
            taskDefinition: workerTaskDefinition,
            // FR-022: exactly one consumer holds the LISTEN connection at MVP.
            desiredCount: workerDesiredCount,
            // ADR-0008: non-prod runs on FARGATE_SPOT (undefined for prod keeps on-demand LaunchType
            // FARGATE → no prod diff). The worker is interruption-tolerant — an interrupted lease
            // expires and the row re-leases, so a Spot reclaim only delays, never drops, a fetch.
            capacityProviderStrategies,
            // Public subnet + public IP (egress-only, inbound SG-locked) — IGW egress off the NAT path,
            // intra-VPC reach to the private RDS by SG (ADR-0004), same as the API service above.
            assignPublicIp: true,
            vpcSubnets: { subnetType: ec2.SubnetType.PUBLIC },
            securityGroups: [serviceSecurityGroup],
            // A rolling deploy must not run two consumers; keep at most one task during deploys.
            minHealthyPercent: 0,
            maxHealthyPercent: 100,
        });
        this.foodFetchWorkerServiceName = workerService.serviceName;

        // ── Change-refresh Fargate scheduled task (T-001c / D-REFRESH) ──────────────────────────
        // An EventBridge schedule → ECS `RunTask` of a dedicated task definition running the
        // change-refresh entrypoint (`runOnce()` then exit). This is NOT a long-running ECS *service*
        // (RunTask uses only a task def), so the "exactly 2 ECS services" invariant still holds.
        const changeRefreshTaskRole = new iam.Role(this, 'FoodChangeRefreshTaskRole', {
            assumedBy: new iam.ServicePrincipal('ecs-tasks.amazonaws.com'),
            description: 'Least-privilege runtime role for the change-refresh scheduled task (T-053)',
        });
        database.grantConnect(changeRefreshTaskRole, DATABASE_ROLES.food.app);
        // T-053: this named role is the only refresh-path principal allowed to PutEvents on the bus.
        eventBus.grantPutEventsTo(changeRefreshTaskRole);

        const changeRefreshTaskDefinition = new ecs.FargateTaskDefinition(this, 'FoodChangeRefreshTaskDefinition', {
            cpu: 256,
            memoryLimitMiB: 512,
            runtimePlatform: {
                operatingSystemFamily: ecs.OperatingSystemFamily.LINUX,
                cpuArchitecture: ecs.CpuArchitecture.X86_64,
            },
            executionRole: taskExecutionRole,
            taskRole: changeRefreshTaskRole,
        });

        // AwsSolutions-ECS2 accepted: every plaintext container Environment entry here is non-secret, and
        // every real secret is injected via ecs.Secret.fromSecretsManager (i.e. under Secrets, not
        // Environment). Justification -- including the invariant it depends on -- in
        // @radicle-co/infra-shared/security.
        acceptNagFindings(changeRefreshTaskDefinition, AcceptedNagFindings.TASK_ENVIRONMENT_HOLDS_NO_SECRET);

        // ⚠️ Deleted with its stack outside production (ADR-0061): the midnight reclaim deletes this stack and
        // Sandbox Up rebuilds it, so a retained group would leak (or, when named, fail the rebuild with AlreadyExists).
        const changeRefreshLogGroup = new logs.LogGroup(this, 'FoodChangeRefreshLogGroup', {
            retention: logs.RetentionDays.ONE_MONTH,
            removalPolicy: props.stage === 'prod' ? RemovalPolicy.RETAIN : RemovalPolicy.DESTROY,
        });

        // ── Drain this group to Sentry (plan U15, ADR-0042) ──
        //
        // ⛔ THE FILTER LIVES HERE, in the stack that OWNS the group, because a subscription filter is a
        // property of the group: attaching from elsewhere means importing another stack's resource, which is
        // how `WebhooksStack` once pinned a reclaimable stack and blocked its deletion. So the forwarder's
        // ARN travels instead of the group.
        //
        // ⚠️ `addPermissions: false` — the `lambda:InvokeFunction` grant for `logs.amazonaws.com` is made
        // ONCE in `WebhooksStack`, scoped by `sourceAccount`. An imported function cannot carry a resource
        // policy from here anyway, so asking CDK to add one would be a silent no-op rather than a second
        // grant.
        //
        // ⚠️ The filter pattern excludes Lambda platform lines and EMF metric payloads, matching the webhook
        // stack's own filters — an EMF line forwarded as a log is a metric turned into noise.
        //
        // ⛔ ONLY WHEN THE ARN IS KNOWN. `Fn.importValue` on the webhooks app's export made this stack wait
        // for a stack the same pipeline deploys LATER, which is a deadlock rather than a race: a sandbox
        // deploy died in `UPDATE_ROLLBACK_IN_PROGRESS` with "No export named
        // kitchensink-identity-webhooks-sandbox:LogForwarderArn found". The ARN now arrives as a CI-resolved
        // input, the same form `DataStack` and `SandboxSchedulerStack` already take it in.
        //
        // ⚠️ ABSENT IS A SUPPORTED STATE, not a failure: a fresh account has no forwarder to point at, and
        // a hard failure here would leave it with no way to bootstrap. The filter attaches on the next
        // deploy of this app — ADR-0042 records the convergence window as a residual.
        const logForwarder =
            props.logForwarderArn === undefined
                ? undefined
                : lambda.Function.fromFunctionArn(this, 'ImportedLogForwarder', props.logForwarderArn);

        if (logForwarder !== undefined) {
            new logs.SubscriptionFilter(this, 'FoodApiLogDrain', {
                logGroup: apiLogGroup,
                destination: new logsDestinations.LambdaDestination(logForwarder, { addPermissions: false }),
                filterPattern: logs.FilterPattern.literal('-START -END -REPORT -"_aws"'),
                filterName: 'forward-app-logs',
            });

            new logs.SubscriptionFilter(this, 'FoodWorkerLogDrain', {
                logGroup: workerLogGroup,
                destination: new logsDestinations.LambdaDestination(logForwarder, { addPermissions: false }),
                filterPattern: logs.FilterPattern.literal('-START -END -REPORT -"_aws"'),
                filterName: 'forward-app-logs',
            });

            new logs.SubscriptionFilter(this, 'FoodChangeRefreshLogDrain', {
                logGroup: changeRefreshLogGroup,
                destination: new logsDestinations.LambdaDestination(logForwarder, { addPermissions: false }),
                filterPattern: logs.FilterPattern.literal('-START -END -REPORT -"_aws"'),
                filterName: 'forward-app-logs',
            });
        }

        const changeRefreshEnvironment: Record<string, string> = {
            ...foodDbEnvironment,
        };

        if (props.unresolvedTtlDays !== undefined) {
            changeRefreshEnvironment.FOOD_UNRESOLVED_TTL_DAYS = String(props.unresolvedTtlDays);
        }

        changeRefreshTaskDefinition.addContainer('FoodChangeRefreshContainer', {
            image: ecs.ContainerImage.fromEcrRepository(repository, imageTag),
            logging: ecs.LogDrivers.awsLogs({ streamPrefix: 'food-change-refresh', logGroup: changeRefreshLogGroup }),
            environment: changeRefreshEnvironment,
            secrets: { ...sourceCredentialsSecrets },
            // ⛔ `--import` loads Sentry BEFORE the app (plan U17). `@sentry/nestjs` instruments modules by
            // patching them as they load, so anything imported first is never instrumented.
            command: ['node', '--import', './dist/src/instrument.js', 'dist/src/worker/change-refresh/main.js'],
        });

        // D-REFRESH is explicitly low-priority idle-drain background work that yields to live demand
        // (no fixed-cadence promise). Every 6 hours is frequent enough to pick up upstream changes
        // without competing with the demand-driven fetch path.
        const changeRefreshRule = new events.Rule(this, 'IngestionScheduled', {
            description:
                'Change-refresh: re-enqueue RESOLVED foods for a selective in-place re-pull (FR-032, D-REFRESH)',
            schedule: events.Schedule.rate(Duration.hours(6)),
            targets: [
                new targets.EcsTask({
                    cluster,
                    taskDefinition: changeRefreshTaskDefinition,
                    taskCount: 1,
                    // ADR-0004: Fargate egress to USDA via the IGW (public subnet + public IP); inbound
                    // SG-locked (egress-only). Reaches the private RDS intra-VPC by SG.
                    subnetSelection: { subnetType: ec2.SubnetType.PUBLIC },
                    assignPublicIp: true,
                    securityGroups: [serviceSecurityGroup],
                }),
            ],
        });

        // ADR-0008: run the change-refresh RunTask on FARGATE_SPOT for non-prod too (the 6-hourly
        // re-pull is idempotent and interruption-tolerant). The L2 `EcsTask` target (CDK 2.254) only
        // exposes `launchType`, not a capacity-provider strategy, so inject the strategy on the
        // synthesized rule target via an escape hatch. `LaunchType` and `CapacityProviderStrategy` are
        // mutually exclusive in `EcsParameters`, so the default `LaunchType: FARGATE` is deleted first.
        // Guarded to non-prod, so prod keeps `LaunchType: FARGATE` unchanged → no prod diff.
        if (useSpot) {
            const cfnChangeRefreshRule = changeRefreshRule.node.defaultChild as events.CfnRule;
            cfnChangeRefreshRule.addPropertyDeletionOverride('Targets.0.EcsParameters.LaunchType');
            cfnChangeRefreshRule.addPropertyOverride('Targets.0.EcsParameters.CapacityProviderStrategy', [
                { CapacityProvider: 'FARGATE_SPOT', Weight: 1 },
            ]);
        }

        // ⛔ THE MIGRATION RUNNER AND ITS TRIGGER USED TO SIT HERE, and their absence is the decision.
        //
        // ADR-0022 put the schema apply inside this deploy because CloudFormation's `DependsOn` cannot
        // leave a stack, so the only seam in which the new SQL existed and the new tasks were not yet
        // serving was between the runner's code update and the services' rollout. That made the schema a
        // hostage of the application's release, and — because the runner also CREATES a per-PR logical
        // database (ADR-0006) — it made database creation a hostage of it too.
        //
        // The runner now lives in `kitchensink-food-schema-{stage}` (`FoodSchemaStack`) and is deployed +
        // invoked by its own pipeline step ahead of this one. The ordering guarantee did not weaken, it
        // changed hands: position in the pipeline, plus the manifest expectation the invoke carries, which
        // is what makes "nothing was pending" provable rather than indistinguishable from "this runner has
        // never heard of the new migrations".
        //
        // ⛔ Do NOT re-add a runner here. The EXPAND-FIRST discipline ADR-0022 introduced still binds and is
        // now load-bearing on its own: every migration must be safe to apply while the previous release is
        // still serving, so a contracting change ships a release LATER than the code that stopped using it.

        // ── Shared ALB host-rule + DNS (mirrors identity) ───────────────────────────────────────
        // This service does NOT create its own ALB. It imports the shared per-stage ALB's HTTPS
        // listener (owned by the global infra — kitchensink-alb-${stage}) and attaches a host-based
        // rule for its subdomain. See docs/architecture/decisions/0003-shared-alb-per-stage.md.
        const isProd = stage === 'prod';
        const subdomain = foodSubdomainForStage(stage);
        const serviceDomain = `${subdomain}.${domainName}`;

        // ADR-0020 / plan U15 — the origin host the CloudFront distribution will dial in U16. Resolved by
        // @radicle-co/infra-shared/alb, never spelled here: the rule condition below, the A-record below, and
        // EdgeStack's origin must be the SAME string, and nothing at synth checks that they are. `undefined`
        // outside prod is the normal case (only prod has a distribution, and only prod's DomainStack mints
        // the `*.internal` certificate that can terminate the name).
        const internalOrigin = internalOriginForStage({ service: 'food', stage, domainName });

        const hostedZone = route53.HostedZone.fromHostedZoneAttributes(this, 'ImportedHostedZone', {
            hostedZoneId: Fn.importValue(`kitchensink-domain-${baseStage}:HostedZoneId`),
            zoneName: domainName,
        });

        // Named '…SharedTargets' to match identity's shared-ALB convention (a TG belongs to exactly one
        // load balancer — the shared ALB — and cannot be moved). See IdentityServiceStack.ts.
        const targetGroup = new elbv2.ApplicationTargetGroup(this, 'FoodServiceSharedTargets', {
            vpc,
            port: 3000,
            protocol: elbv2.ApplicationProtocol.HTTP,
            targetType: elbv2.TargetType.IP,
            targets: [apiService.loadBalancerTarget({ containerName: 'FoodApiContainer', containerPort: 3000 })],
            healthCheck: {
                enabled: true,
                path: '/health',
                healthyHttpCodes: '200',
                interval: Duration.seconds(30),
                timeout: Duration.seconds(10),
                healthyThresholdCount: 2,
                unhealthyThresholdCount: 10,
            },
        });

        const sharedHttpsListener = elbv2.ApplicationListener.fromApplicationListenerAttributes(
            this,
            'SharedHttpsListener',
            {
                listenerArn: Fn.importValue(`kitchensink-alb-${baseStage}:SharedAlbHttpsListenerArn`),
                securityGroup: albSecurityGroup,
            },
        );

        // Listener-rule priorities are ONE namespace shared across every service's stack on this stage's
        // single HTTPS listener, so they are allocated by @radicle-co/infra-shared/alb and NOT restated here — the
        // copy-per-service that preceded it drifted (ADR-0003). A base stage keeps food's fixed 200 (no prod
        // diff); a per-PR preview rides the SHARED sandbox listener and takes food's own per-PR band.
        // The internal origin is a SECOND HOST ON THIS RULE, never a second rule: priority is a namespace
        // shared across independently-deployed stacks, so a second rule would have to claim one and the
        // deploy would fail with `Priority 'N' is currently in use` (ADR-0003). Public host stays FIRST and
        // keeps serving — U15 adds a door, U17 is what closes the old one.
        //
        // U17 closes it. Once food is named in `EDGE_CUTOVER_SERVICES`, EdgeStack owns the public record
        // (aliased to the distribution) and this rule stops answering on the public host, so the ALB is
        // reachable only at the origin name CloudFront dials. Both halves move together — see the resolver
        // for why keeping one without the other is the actual failure.
        const publicRecordOwner = publicRecordOwnerFor({
            service: 'food',
            stage,
            cutOverServices: cutOverServicesFromEnv(process.env),
        });

        // `publicRecordOwnerFor` returns `edge` only on prod, which is exactly where `internalOrigin` is
        // defined — but that agreement lives in two modules, so the fallback is real rather than a cast: an
        // empty host list is a synth-time CDK error, which is the right way to find out they disagreed.
        const ruleHosts =
            publicRecordOwner === 'edge' && internalOrigin !== undefined
                ? [internalOrigin.host]
                : [serviceDomain, ...(internalOrigin === undefined ? [] : [internalOrigin.host])];

        // ADR-0020 trap 5 — the secret origin header, which is the boundary the prefix-list restriction is
        // NOT. That restriction admits CloudFront, not OURS: `food.internal.{apex}` is published in the
        // public zone, so anyone may point their own distribution at it and reach this target group with
        // the edge verifier out of the path. Prod only, and `undefined` everywhere else — a preview whose
        // rule demanded a header nothing sends would answer ADR-0003's default 404 to every request.
        //
        // ⛔ DEPLOY ORDER, and it does not commute: `EdgeStack` must be sending the header BEFORE this
        // condition exists, or production traffic 404s. See ADR-0020's U17 correction.
        new elbv2.ApplicationListenerRule(this, 'FoodServiceListenerRule', {
            listener: sharedHttpsListener,
            priority: listenerPriorityForStage({ service: 'food', stage, baseStage }),
            // ⛔ An additional condition on THIS rule, never a second rule. Conditions are ANDed, whereas a
            // second rule would have to claim its own priority on a namespace shared across independently
            // deployed stacks and fail with `Priority 'N' is currently in use` (ADR-0003). ALB allows five.
            conditions: [
                elbv2.ListenerCondition.hostHeaders(ruleHosts),
                ...(originHeader === undefined
                    ? []
                    : [elbv2.ListenerCondition.httpHeader(originHeader.headerName, [originHeader.value])]),
            ],
            targetGroups: [targetGroup],
        });

        const sharedAlb = elbv2.ApplicationLoadBalancer.fromApplicationLoadBalancerAttributes(this, 'SharedAlb', {
            loadBalancerArn: Fn.importValue(`kitchensink-alb-${baseStage}:SharedAlbArn`),
            securityGroupId: Fn.importValue(`kitchensink-network-${baseStage}:AlbSecurityGroupId`),
            loadBalancerDnsName: Fn.importValue(`kitchensink-alb-${baseStage}:SharedAlbDnsName`),
            loadBalancerCanonicalHostedZoneId: Fn.importValue(
                `kitchensink-alb-${baseStage}:SharedAlbCanonicalHostedZoneId`,
            ),
        });

        // Released to EdgeStack at cutover (U17), never deleted outright: Route 53 refuses a duplicate, so
        // the two stacks cannot both hold it, and whichever holds it is the one that must publish it.
        if (publicRecordOwner === 'service') {
            new route53.ARecord(this, 'FoodServiceAliasRecord', {
                zone: hostedZone,
                recordName: subdomain,
                target: route53.RecordTarget.fromAlias(new route53_targets.LoadBalancerTarget(sharedAlb)),
            });
        }

        // Prod only (ADR-0020 / U15). Same ALB, second name: the distribution origins at this record, and
        // the listener rule above already matches the host it resolves to.
        if (internalOrigin !== undefined) {
            new route53.ARecord(this, 'FoodServiceInternalAliasRecord', {
                zone: hostedZone,
                recordName: internalOrigin.recordName,
                target: route53.RecordTarget.fromAlias(new route53_targets.LoadBalancerTarget(sharedAlb)),
            });
        }

        this.serviceUrl = foodServiceOriginForStage(stage, domainName);

        // ── Observability: SNS + alarms (T-183) + dashboard (T-182) ─────────────────────────────
        // Food-specific alarms read the EMF metrics the worker emits (Commise/Food namespace, no extra
        // IAM — CloudWatch auto-extracts from the worker log group). The API 5xx alarm uses the
        // TARGET-group 5xx (per ADR-0003 §Decision-5; the shared ALB's own 5xx is now multi-tenant).
        const alarmTopic = new sns.Topic(this, 'FoodAlarmTopic', {
            enforceSSL: true,
            displayName: `Food service alarms (${stage})`,
        });
        // R3.2 / U11 — every alarm must reach a human. Absent address = no subscription, never a
        // synth failure: an account that has not configured a recipient must still deploy.
        subscribeAlarmEmail(alarmTopic, props.alertEmail);

        // ⛔ WITHOUT THIS EVERY ALARM BELOW FIRES AND REACHES NOBODY. `enforceSSL: true` above makes CDK
        // attach an `AWS::SNS::TopicPolicy`, which REPLACES the SNS DEFAULT document — and the statement it
        // replaces is the implicit account `Allow` that is the only reason a same-account CloudWatch alarm
        // could publish here at all. Nothing fails at deploy: the topic exists, the action is attached, the
        // diff is clean, and the sole symptom is an `Action  Failed to execute action` line in an alarm
        // history nobody reads. That is how a correctly-firing production crash-loop alarm stayed silent for
        // 14.2 days. `packages/tools/repoGuards/__tests__/alarmTopicPublishGrant.test.ts` carries the measured
        // account and asserts this grant on every alarm topic in the repository.
        alarmTopic.addToResourcePolicy(
            new iam.PolicyStatement({
                sid: 'AllowCloudWatchAlarmPublish',
                effect: iam.Effect.ALLOW,
                principals: [new iam.ServicePrincipal('cloudwatch.amazonaws.com')],
                actions: ['sns:Publish'],
                resources: [alarmTopic.topicArn],
                // Confused-deputy guard, mirroring `CostGuardrailsStack`'s budgets/cost-anomaly grants: only
                // CloudWatch acting for THIS account may publish to this topic.
                conditions: { StringEquals: { 'aws:SourceAccount': this.account } },
            }),
        );
        const alarmAction = new cloudwatch_actions.SnsAction(alarmTopic);

        // ⛔ EVERY `Commise/Food` SERIES IS DIMENSIONED BY `Stage` (ADR-0062), so every alarm and chart built here selects
        // THIS stage's. The series used to be dimensionless and shared by prod and every `pr-{N}` worker: prod's
        // tombstone alarm went ALARM each morning when the preview workers started. Alarms and dashboard move together
        // because both are built from this one helper.
        const emfMetric = (metricName: string, statistic: string): cloudwatch.Metric =>
            new cloudwatch.Metric({
                namespace: FOOD_METRIC_NAMESPACE,
                metricName,
                dimensionsMap: stageDimensions(stage),
                period: Duration.minutes(5),
                statistic,
            });

        // ⛔ THE ALARMS ARE GATED; THE TOPIC ABOVE IS NOT — CloudWatch bills per alarm above a 10-alarm free
        // tier this account is already over, while SNS bills per publish, so a topic nothing publishes to
        // costs nothing. Gating it would thread an `SnsAction | undefined` through every alarm for $0. The
        // reasoning and the enforcement live in `packages/tools/repoGuards/__tests__/alarmFeatureFlag.test.ts`.
        //
        // ⚠️ `emfMetric` stays OUTSIDE the gate on purpose: the dashboard below reads the same EMF series,
        // and a dashboard is a different line item from an alarm slot. Only the alarms move.
        if (props.alarmsEnabled) {
            // ADR-0062: deliver this topic's transitions to the stage's alarm relay, and forward the OKs too. Inside the
            // switch, like the alarms: no alarm, nothing to deliver.
            relayAlarmTransitions(this, alarmTopic, importAlarmRelayArn(stage));

            // Any tombstone (NOT_FOUND/FAILED) row is worth a look — alarm at > 0 (DSN-9 / FR-016).
            // ⛔ SEPARATE from the tombstone alarm below, deliberately (U9). DSN-9 keeps the `NOT_FOUND`
            // tombstone quiet because "no wired source has this food" is a normal outcome — but a food that
            // burned five REAL failures across the whole backoff curve is blackholed for every user until an
            // operator requeues it, and folding it into the tombstone count buries it among the outcomes it
            // does not resemble. Recovery is `POST /api/v1/foods/admin/foods/{id}/requeue`.
            const retryExhaustedAlarm = new cloudwatch.Alarm(this, 'FoodRetryBudgetExhaustedAlarm', {
                metric: emfMetric(FOOD_METRIC.retryBudgetExhausted, 'sum'),
                threshold: 0,
                comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_THRESHOLD,
                evaluationPeriods: 1,
                datapointsToAlarm: 1,
                alarmDescription:
                    'A food exhausted its five-attempt retry budget and is blackholed until an operator ' +
                    'requeues it (POST /api/v1/foods/admin/foods/{id}/requeue).',
                treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
            });
            retryExhaustedAlarm.addAlarmAction(alarmAction);

            // ⛔ FAILED TOMBSTONES ONLY — REQ-NF-016 says this alarm "SHALL fire on `FAILED` tombstones
            // only", and until now it read `food-tombstone-count`, which counts every `fetch_queue` row in
            // `tombstone`. DSN-9 calls the `NOT_FOUND` tombstone a NORMAL outcome ("no wired source has this
            // food"), and tombstones PERSIST — so a single ordinary NOT_FOUND left this alarm lit forever,
            // which is an alarm nobody can act on and everybody learns to ignore. The FAILED series is the
            // population that means a food is blackholed until an operator requeues it.
            //
            // ⚠️ It reads the BACKLOG series (`food` rows in `FAILED`), not a queue-row count: the two are the
            // same population by construction — a food is tombstoned `FAILED` only after the retry budget is
            // exhausted — and the backlog query already computed it, so this adds a metric rather than a
            // second source of truth. `FoodRetryBudgetExhaustedAlarm` above stays: that one is the EVENT (a
            // food exhausted its budget just now), this one is the STANDING STATE (foods still blackholed).
            const failedTombstoneAlarm = new cloudwatch.Alarm(this, 'FoodTombstoneAlarm', {
                metric: emfMetric(FOOD_METRIC.failedBacklog, 'max'),
                threshold: 0,
                comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_THRESHOLD,
                evaluationPeriods: 1,
                datapointsToAlarm: 1,
                treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
                alarmDescription:
                    'One or more foods are tombstoned FAILED: blackholed for every user until an operator ' +
                    'requeues them (POST /api/v1/foods/admin/foods/{id}/requeue). REQ-NF-016.',
            });
            failedTombstoneAlarm.addAlarmAction(alarmAction);

            // API error rate > 5% — target-group target 5xx over request count (ADR-0003). Division by a
            // zero request count yields no datapoint (no traffic → no alarm), treated as not-breaching.
            const target5xx = targetGroup.metrics.httpCodeTarget(elbv2.HttpCodeTarget.TARGET_5XX_COUNT, {
                period: Duration.minutes(5),
                statistic: 'sum',
            });
            const requestCount = targetGroup.metrics.requestCount({ period: Duration.minutes(5), statistic: 'sum' });
            const apiErrorRate = new cloudwatch.MathExpression({
                expression: '100 * (errors / requests)',
                usingMetrics: { errors: target5xx, requests: requestCount },
                period: Duration.minutes(5),
                label: 'API 5xx error rate (%)',
            });
            const apiErrorRateAlarm = new cloudwatch.Alarm(this, 'FoodApiErrorRateAlarm', {
                metric: apiErrorRate,
                threshold: 5,
                comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_THRESHOLD,
                evaluationPeriods: 1,
                datapointsToAlarm: 1,
                treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
                alarmDescription: 'Food API target 5xx error rate > 5%',
            });
            apiErrorRateAlarm.addAlarmAction(alarmAction);

            // fetch_queue backlog: pending depth > 10,000 (FR-046). An alarm only — no path refuses work on depth.
            const queueDepthAlarm = new cloudwatch.Alarm(this, 'FoodQueueDepthAlarm', {
                metric: emfMetric(FOOD_METRIC.fetchQueueDepth, 'max'),
                threshold: 10_000,
                comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_THRESHOLD,
                evaluationPeriods: 1,
                datapointsToAlarm: 1,
                treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
                alarmDescription: 'Food fetch_queue pending depth > 10,000 (FR-046 backlog)',
            });
            queueDepthAlarm.addAlarmAction(alarmAction);

            // Freshness: the oldest pending row is not being drained — five minutes ON TOP OF one full
            // lease recovery.
            //
            // ⛔ DERIVED, not the flat 300 it used to be. A hard-killed worker's row is reverted by the
            // reaper only once its lease lapses, and it re-enters the pending set carrying its ORIGINAL
            // `first_requested` — so under U5's derived lease a single RECOVERED crash presents an age of
            // one whole lease window before the queue has done anything wrong. At a flat 300 against a 250
            // second lease that left fifty seconds between ordinary crash recovery and a page, which turns
            // a freshness alarm into a crash detector and teaches its reader to ignore it. Deriving the
            // threshold keeps the two numbers from drifting apart again: lengthen the lease and this
            // follows.
            // ── the detector this stack did not have, and the 14-day outage that proved it ────────────
            //
            // ⛔ EVERY ALARM ABOVE IS BLIND TO A SERVICE THAT NEVER STARTS. They read EMF series the API and
            // the worker PUBLISH, under `treatMissingData: NOT_BREACHING` — so a task that cannot start
            // publishes nothing and all five report a confident `OK`. `kitchensink-food-service-prod` ran
            // `desiredCount > 0, runningCount = 0` from 2026-09-05 to 2026-09-19 (its task execution role
            // could not create a log stream: the log group had been deleted, and
            // `ResourceInitializationError … The specified log group does not exist` fails a task before any
            // of its metrics exist) and this stack said nothing for fourteen days.
            //
            // ⛔ `TreatMissingData.BREACHING` IS THE WHOLE MECHANISM, not a defensive default. Measured on
            // this account: `HealthyHostCount` on the identity target group returned ZERO DATAPOINTS for
            // every hour of the outage — the ALB reports the metric only while the target group is
            // non-empty, so there is no `0` to compare against and every other treatment yields `OK`. This
            // is the same shape `IdentityServiceStack`'s crash-loop alarm already had, and it is the one
            // alarm in this account that actually detected the outage (`OK -> ALARM` three minutes after
            // the last task died).
            //
            // ⚠️ Rejected, on measurement rather than taste: `ECS/ContainerInsights RunningTaskCount` vs
            // `DesiredTaskCount` would be the most direct statement of "should be running and is not", but
            // Container Insights is DISABLED on both prod clusters and enabling it bills per published
            // metric — several times this account's entire alarm spend — for a signal this one already
            // carries. ALB `HTTPCode_ELB_5XX_Count` (the 503 a target-less ALB returns) is
            // LoadBalancer-dimensioned on a SHARED ALB (ADR-0003), so it cannot name the service that is
            // down; the target-group 5xx the error-rate alarm reads needs a target to produce the 5xx.
            //
            // ⚠️ THREE MINUTES, deliberately: one minute would page on an ordinary rolling deploy's gap.
            // ⚠️ It selects the TARGET GROUP's dimensions, which are per-stage by construction. The
            // `Commise/Food` alarms above select NO dimension because their emitter attaches none — so
            // prod's copies read a series sandbox and every `pr-{N}` also write into. That is pre-existing,
            // is NOT changed here, and is the reason this alarm must not be modelled on them.
            //
            // ACTION WHEN IT FIRES: `aws ecs describe-services` for this stage's cluster. `runningCount = 0`
            // with `desiredCount > 0` means tasks cannot start — read `describe-tasks`' `stoppedReason`
            // (`ResourceInitializationError` names a missing log group or secret; `CannotPullContainerError`
            // names the image). `runningCount > 0` with no healthy host means the container boots and fails
            // its health check: read this stage's container log group.
            const healthyHostAlarm = new cloudwatch.Alarm(this, 'FoodApiHealthyHostAlarm', {
                metric: targetGroup.metrics.healthyHostCount({
                    period: Duration.minutes(1),
                    statistic: 'min',
                }),
                comparisonOperator: cloudwatch.ComparisonOperator.LESS_THAN_THRESHOLD,
                threshold: 1,
                evaluationPeriods: 3,
                datapointsToAlarm: 3,
                treatMissingData: cloudwatch.TreatMissingData.BREACHING,
                alarmDescription:
                    'The food API has no healthy target for three minutes: either its tasks cannot start ' +
                    '(check describe-tasks stoppedReason — a deleted log group fails a task before it runs) ' +
                    'or the container boots and fails its health check.',
            });
            healthyHostAlarm.addAlarmAction(alarmAction);

            // ⛔ AND THE WORKLOAD THE ALARM ABOVE CANNOT SEE. `FoodChangeRefresh` is not a SERVICE — it is a
            // task definition an EventBridge rule runs every six hours. No ALB, no target group, no
            // `HealthyHostCount`; and its EMF metrics only exist once it is RUNNING, so a task that never
            // starts reads as healthy to every `notBreaching` alarm above. Measured in production on
            // 2026-09-19, the day the outage was declared resolved: CloudFormation drift reports
            // `FoodChangeRefreshLogGroup462CB492` as DELETED — three of the four log groups were recreated
            // by hand during recovery and this one was missed — and the latest scheduled task stopped with
            // `stopCode: TaskFailedToStart` and `ResourceInitializationError … ResourceNotFoundException:
            // The specified log group does not exist`. The catalog has not refreshed since, and nothing in
            // this account said so.
            //
            // ⛔ AN EVENT RULE, NOT A METRIC ALARM, and the choice is about what CAN be observed. A task that
            // fails to start publishes no metric of any kind — that is the property that made the whole
            // September outage invisible — so the only artefact is the ECS Task State Change EVENT. This
            // catches the fault CLASS rather than one symptom of it: a deleted log group, an unreadable
            // secret, an unpullable image and an exhausted ENI budget all arrive here. It also consumes no
            // CloudWatch alarm slot.
            //
            // ⚠️ SCOPED TO THIS STAGE'S CLUSTER. The account hosts an unrelated production application, and
            // an unscoped `aws.ecs` pattern would page on its task failures — wrong, and the fastest route
            // to a muted rule.
            //
            // ⚠️ Gated with the alarms rather than always-on, for one reason: this is detection, and the
            // flag is what decides which stages detect. A `pr-{N}` preview would otherwise publish its own
            // routine start failures to a topic nobody reads.
            //
            // ACTION WHEN IT FIRES: the message body is the raw ECS event — read `detail.stoppedReason`.
            // `ResourceInitializationError … log group does not exist` means the task's log group is gone:
            // recreate it with the EXACT name in the task definition's `awslogs-group` (a CDK deploy of
            // this stack also recreates it, because CloudFormation still believes it owns it). Never
            // resolve it by deleting anything.
            const taskStartFailureRule = new events.Rule(this, 'FoodTaskFailedToStartRule', {
                description:
                    'An ECS task in this stage could not start. Read detail.stoppedReason — a missing log ' +
                    'group, an unreadable secret or an unpullable image all stop a task before it runs, ' +
                    'and before any of its metrics exist.',
                eventPattern: {
                    source: ['aws.ecs'],
                    detailType: ['ECS Task State Change'],
                    detail: {
                        clusterArn: [cluster.clusterArn],
                        lastStatus: ['STOPPED'],
                        stopCode: ['TaskFailedToStart'],
                    },
                },
            });
            taskStartFailureRule.addTarget(new targets.SnsTopic(alarmTopic));

            const pendingAgeAlarm = new cloudwatch.Alarm(this, 'FoodPendingAgeAlarm', {
                metric: emfMetric(FOOD_METRIC.pendingAgeSeconds, 'max'),
                threshold: FOOD_LEASE_FLOOR_SECONDS + PENDING_AGE_GRACE_SECONDS,
                comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_THRESHOLD,
                evaluationPeriods: 1,
                datapointsToAlarm: 1,
                treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
                alarmDescription: 'Oldest pending fetch_queue row un-drained for 5 minutes beyond one lease',
            });
            pendingAgeAlarm.addAlarmAction(alarmAction);

            // ADR-0055 point 7. A signature the search CDN refuses is CloudFront's own `403`: it never invokes the search
            // function, so that stack's alarms stay green while every search food sends goes dark. Food observes each
            // search it makes (`src/sources/remote/remoteSearchEndings.ts`) under its own stage, which keeps a preview's
            // broken signatures off prod's alarm, as every other alarm on this namespace now does (see `emfMetric`).
            //
            // ACTION WHEN IT FIRES: chart `remote-search-ending` for this stage by `reason`. `noEcho` is the CDN refusing
            // food's request, so check the key-pair id food signs with against the key group (the rotation runbook in
            // `RemoteSearchSharedStack.ts`); `upstreamStatus` is the search function or USDA answering an error;
            // `accountingFailed` is food's own database.
            const remoteSearchRate = (statistic: string): cloudwatch.Metric =>
                emfMetric(FOOD_METRIC.remoteSearchUnavailableRate, statistic);
            const remoteSearchUnavailableAlarm = new cloudwatch.Alarm(this, 'FoodRemoteSearchUnavailableAlarm', {
                metric: new cloudwatch.MathExpression({
                    expression: `IF(searches >= ${String(REMOTE_SEARCH_MIN_SEARCHES)}, unavailable, 0)`,
                    usingMetrics: {
                        unavailable: remoteSearchRate('Average'),
                        searches: remoteSearchRate('SampleCount'),
                    },
                    period: Duration.minutes(5),
                    label: 'Remote searches unavailable (%)',
                }),
                threshold: REMOTE_SEARCH_DARK_PERCENT,
                comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_THRESHOLD,
                evaluationPeriods: 3,
                datapointsToAlarm: 3,
                treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
                alarmDescription:
                    "Most of this stage's remote searches went dark for 15 minutes. Chart remote-search-ending for " +
                    'this stage by reason: noEcho is the search CDN refusing food (check the key-pair id food signs ' +
                    'with against the key group); upstreamStatus is the search function or USDA failing.',
            });
            remoteSearchUnavailableAlarm.addAlarmAction(alarmAction);
        }

        // Dashboard (T-182). Per-stage name; ephemeral (pr-{N}) stages carry the pr-{N} prefix so the
        // PR-close name sweep catches it (ADR-0005); prod keeps the bare `food-data`.
        const dashboardName = isProd ? 'food-data' : `${stage}-food-data`;
        const dashboard = new cloudwatch.Dashboard(this, 'FoodDataDashboard', { dashboardName });
        dashboard.addWidgets(
            new cloudwatch.GraphWidget({
                title: 'Fetch queue depth & oldest-pending age',
                left: [emfMetric(FOOD_METRIC.fetchQueueDepth, 'max')],
                right: [emfMetric(FOOD_METRIC.pendingAgeSeconds, 'max')],
            }),
            new cloudwatch.GraphWidget({
                title: 'In-flight leases',
                left: [emfMetric(FOOD_METRIC.inFlightLeases, 'max')],
            }),
        );
        dashboard.addWidgets(
            new cloudwatch.GraphWidget({
                title: 'Per-source rolling-60-min calls — modelled vs reported',
                // ⛔ A SEARCH EXPRESSION, NOT `emfMetric`. `recordSourceRollingWindow` publishes this one
                // under `Dimensions: [['source']]`, and EMF publishes ONLY the dimension sets it is given —
                // there is no aggregate series beside them. The dimensionless `emfMetric` form therefore
                // resolved to a series that has never existed and drew an EMPTY GRAPH, which is
                // indistinguishable from a quiet system. SEARCH also means a newly wired source appears
                // without a template change, where a hardcoded per-source `dimensionsMap` would not.
                left: [
                    new cloudwatch.MathExpression({
                        expression: `SEARCH('{${FOOD_METRIC_NAMESPACE},Stage,source} Stage="${stage}" MetricName="${FOOD_METRIC.sourceRollingWindowCount}"', 'Sum', 300)`,
                        usingMetrics: {},
                        label: '',
                        period: Duration.minutes(5),
                    }),
                    // U38 — the quota the SOURCE reports, on the same axis as the one we MODEL. That
                    // pairing is the point: while the two move together the window is ours alone
                    // (per-key), and a `remaining` falling faster than our count says the bucket is
                    // shared (per-IP) — the question food's public-subnet tasks make load-bearing, since
                    // each already has its own address. `Minimum` because the closest approach to zero in
                    // the period is the reading that matters; an average would hide it.
                    new cloudwatch.MathExpression({
                        expression: `SEARCH('{${FOOD_METRIC_NAMESPACE},Stage,source} Stage="${stage}" MetricName="${FOOD_METRIC.sourceRateLimitRemaining}"', 'Minimum', 300)`,
                        usingMetrics: {},
                        label: '',
                        period: Duration.minutes(5),
                    }),
                ],
            }),
            new cloudwatch.GraphWidget({
                title: 'UNRESOLVED backlog & tombstones',
                left: [emfMetric(FOOD_METRIC.unresolvedBacklog, 'max'), emfMetric(FOOD_METRIC.tombstoneCount, 'max')],
            }),
        );
        dashboard.addWidgets(
            new cloudwatch.GraphWidget({
                title: 'Resolution latency (p50/p90, seconds)',
                left: [
                    emfMetric(FOOD_METRIC.resolutionLatencySeconds, 'p50'),
                    emfMetric(FOOD_METRIC.resolutionLatencySeconds, 'p90'),
                ],
            }),
            new cloudwatch.GraphWidget({
                title: 'Worker error rate',
                left: [emfMetric(FOOD_METRIC.workerErrorCount, 'sum')],
            }),
        );
        // SC-004/SC-005 (T-199b). The API emits ONE `Percent` observation per golden-record read (100 when
        // the local store served it, 0 when it needed a source fetch), so the AVERAGE over the period is
        // the serve-rate percentage the criterion is written in. Charted but deliberately NOT alarmed:
        // SC-004's ">80%" only holds "once the local store contains 5,000+ unique RESOLVED foods", so a
        // cold store or a per-PR preview sits legitimately below it and an alarm would page on that.
        dashboard.addWidgets(
            new cloudwatch.GraphWidget({
                title: 'Local-store serve rate (%, SC-004)',
                left: [emfMetric(FOOD_METRIC.localStoreServeRate, 'Average')],
                leftYAxis: { min: 0, max: 100 },
            }),
        );

        // Curated plan R19 and U8. A live hit answered through its lineage key means USDA re-keyed a food the seed
        // pinned, so the pin is behind; a forward chain that reaches no live entry answers a ref with nothing. Neither
        // pages: the first counts searches, not foods, and the second is a seed defect the verifier owns. The lineage
        // metric is emitted only under `source`, so it is charted by SEARCH, as the rolling window is above.
        dashboard.addWidgets(
            new cloudwatch.GraphWidget({
                title: 'Live hits answered by lineage (USDA re-keyed a pinned food)',
                left: [
                    new cloudwatch.MathExpression({
                        expression: `SEARCH('{${FOOD_METRIC_NAMESPACE},Stage,source} Stage="${stage}" MetricName="${FOOD_METRIC.lineageMatch}"', 'Sum', 3600)`,
                        usingMetrics: {},
                        label: '',
                        period: Duration.hours(1),
                    }),
                ],
            }),
            new cloudwatch.GraphWidget({
                title: 'Forward chains that reached no live entry',
                left: [emfMetric(FOOD_METRIC.forwardUnresolved, 'sum')],
            }),
        );

        // ── Outputs ─────────────────────────────────────────────────────────────────────────────
        new CfnOutput(this, 'FoodServiceUrl', {
            value: this.serviceUrl,
            exportName: `${this.stackName}:FoodServiceUrl`,
        });
        new CfnOutput(this, 'FoodFetchWorkerServiceName', {
            value: this.foodFetchWorkerServiceName,
            exportName: `${this.stackName}:foodFetchWorkerServiceName`,
        });
        new CfnOutput(this, 'FoodEventBusName', {
            value: eventBus.eventBusName,
            exportName: `${this.stackName}:FoodEventBusName`,
        });
        // Exported for the deploy-time `lambda invoke` migration step (mirrors identity-webhooks).
        // Task #152 — the post-deploy smoke's two inputs, mirroring the identity service stack's
        // `IdentityClusterArn`/`IdentityServiceArn`. `prod-deploy.yml` reads them to look up the RUNNING
        // API task definition and compare its image tag to the one the run just pushed; `/health` → 200
        // cannot make that comparison, so a food deploy whose task never rolled out (or rolled back) used
        // to stay green while the OLD healthy task answered the probe.
        //
        // EXPORTED rather than merely output, deliberately: the alternative is the
        // `aws ecs list-clusters | grep food-service-${STAGE}-` heuristic the recipe leg still carries,
        // where a renamed cluster silently matches nothing — or matches another stage's. An export
        // resolved by name either exists or fails loudly. `FoodApiServiceArn` is the ALB-fronted API
        // service specifically, not the fetch worker: they share an image tag, but only the API answers
        // the origin the smoke probes.
        new CfnOutput(this, 'FoodClusterArn', {
            value: cluster.clusterArn,
            exportName: `${this.stackName}:FoodClusterArn`,
        });
        new CfnOutput(this, 'FoodApiServiceArn', {
            value: apiService.serviceArn,
            exportName: `${this.stackName}:FoodApiServiceArn`,
        });
    }
}
