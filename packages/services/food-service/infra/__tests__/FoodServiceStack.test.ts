import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

import { App, Tags, type AppProps } from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { afterAll, describe, it, expect, beforeAll } from 'vitest';

import {
    BASE_LISTENER_PRIORITY,
    EDGE_CUTOVER_SERVICES_ENV,
    EDGE_ORIGIN_HEADER_NAME,
    EPHEMERAL_SLOT_ORDER,
    edgeOriginHeaderFor,
    ephemeralBandsForSlot,
    listenerPriorityForStage,
} from '@radicle-co/infra-shared/alb';

import {
    FoodServiceStack,
    foodDatabaseNameForStage,
    foodServiceOriginForStage,
    foodSubdomainForStage,
} from '../lib/FoodServiceStack.js';
import { SCHEDULED_RULE_STAGE_TAG } from '../lib/scheduledRuleGate.js';

/** Cloud-assembly directories this file synthesized into, removed in `afterAll`. */
const synthOutputs: string[] = [];

afterAll(() => {
    for (const directory of synthOutputs) {
        rmSync(directory, { recursive: true, force: true });
    }
});

/**
 * A CDK `App` whose synth output lands somewhere this file will remove.
 *
 * ⛔ `new App()` with no `outdir` synthesizes into a `mkdtemp(cdk.out*)` under the OS temp directory and
 * NEVER removes it — one per App, ~0.9 MB once a `Template.fromStack` has synthesized into it. `outdir` is
 * an ordinary constructor prop, so the leak is ours to close. `CDK_OUTDIR` is NOT the fix: merely setting it
 * makes every App in the process auto-synth at `beforeExit`.
 *
 * @param props - Everything else the App needs; `outdir` is supplied here.
 * @returns The App.
 * @sideEffect Creates a directory under the OS temp directory and registers it for removal.
 */
function testApp(props: AppProps = {}): App {
    const outdir = mkdtempSync(join(tmpdir(), 'cdk-synth-'));

    synthOutputs.push(outdir);

    return new App({ ...props, outdir });
}

/** Food's own per-PR band, read from the allocation authority rather than restated as a literal. */
const FOOD_PER_PR_BAND = ephemeralBandsForSlot(EPHEMERAL_SLOT_ORDER.indexOf('food')).perPr;

/**
 * Every value the listener rules demand for the secret origin header (ADR-0020 / U17).
 *
 * Collected across ALL rules and conditions rather than asserted positionally, so a header condition added
 * to the wrong rule, or a second rule carrying it, is visible rather than matched by luck.
 *
 * @param template - A synthesized template.
 * @returns The condition values, in template order.
 */
function ruleHeaderConditionValues(template: Template): readonly string[] {
    return Object.values(template.findResources('AWS::ElasticLoadBalancingV2::ListenerRule')).flatMap(
        (rule) =>
            (
                rule as {
                    Properties: {
                        Conditions?: readonly {
                            HttpHeaderConfig?: { HttpHeaderName?: string; Values?: readonly string[] };
                        }[];
                    };
                }
            ).Properties.Conditions?.filter(
                (condition) => condition.HttpHeaderConfig?.HttpHeaderName === EDGE_ORIGIN_HEADER_NAME,
            ).flatMap((condition) => condition.HttpHeaderConfig?.Values ?? []) ?? [],
    );
}

/**
 * The VPC-lookup context every synth in this suite shares — `Vpc.fromLookup` resolves to this dummy
 * VPC instead of calling AWS. The lookup key ignores `stage`, so one seeded entry serves prod/pr-N too.
 */
const VPC_LOOKUP_CONTEXT = {
    'vpc-provider:account=123456789012:filter.vpc-id=vpc-12345678:region=us-east-1:returnAsymmetricSubnets=true': {
        vpcId: 'vpc-12345678',
        vpcCidrBlock: '10.0.0.0/16',
        ownerAccountId: '123456789012',
        availabilityZones: [],
        subnetGroups: [
            {
                name: 'Public',
                type: 'Public',
                subnets: [
                    {
                        subnetId: 'subnet-public-1',
                        availabilityZone: 'us-east-1a',
                        routeTableId: 'rtb-public-1',
                        cidr: '10.0.0.0/24',
                    },
                ],
            },
            {
                name: 'Private',
                type: 'Private',
                subnets: [
                    {
                        subnetId: 'subnet-private-1',
                        availabilityZone: 'us-east-1a',
                        routeTableId: 'rtb-private-1',
                        cidr: '10.0.1.0/24',
                    },
                ],
            },
        ],
    },
};

/**
 * Synthesize a food service template for a stage/baseStage pair.
 *
 * @param stage - The deploy stage.
 * @param baseStage - The platform stage it imports from.
 * @param alarmsEnabled - Whether the alarm feature flag is on.
 * @returns The synthesized template.
 */
function synthFoodTemplate(stage: string, baseStage: string, alarmsEnabled = true): Template {
    const app = testApp({ context: { ...VPC_LOOKUP_CONTEXT } });
    const stack = new FoodServiceStack(app, `Food-${stage}`, {
        env: { account: '123456789012', region: 'us-east-1' },
        stage,
        baseStage,
        domainName: 'example.com',
        imageTag: 'test',
        desiredCount: 1,
        workerDesiredCount: 1,
        vpcId: 'vpc-12345678',
        alarmsEnabled,
    });

    return Template.fromStack(stack);
}

// A THIRD copy of the metric names, after `src/observability/emfMetrics.ts` and the stack's own — the
// infra tsconfig's `rootDir` forbids importing across the src↔infra boundary (TS6059), so none of the
// three can reference another. Be clear about what this buys: asserting the synthesized template uses
// these literals proves the template matches THIS file, not that the worker emits them. The
// emitter↔alarm agreement is enforced repo-wide by
// `packages/tools/repoGuards/__tests__/serviceInfraWiringInvariants.test.ts` W3.
const FOOD_METRIC_NAMESPACE = 'Commise/Food';
const FOOD_METRIC = {
    fetchQueueDepth: 'food-fetch-queue-depth',
    retryBudgetExhausted: 'food-retry-budget-exhausted',
    tombstoneCount: 'food-tombstone-count',
    failedBacklog: 'food-failed-backlog',
    pendingAgeSeconds: 'food-fetch-pending-age-seconds',
    localStoreServeRate: 'food-local-store-serve-rate',
    sourceRollingWindowCount: 'source-rolling-window-count',
    sourceRateLimitRemaining: 'source-rate-limit-remaining',
    lineageMatch: 'food-lineage-match',
    forwardUnresolved: 'food-forward-unresolved',
    remoteSearchUnavailableRate: 'remote-search-unavailable-rate',
} as const;

// NetworkStack/DataStack/SharedAlbStack assertions live with the deployed (global) definitions in
// packages/infra/global/__tests__. This suite covers only the food service stack, which is what
// this package owns and deploys.

let serviceTemplate: Template;

const env = { account: '123456789012', region: 'us-east-1' };

beforeAll(() => {
    const app = testApp({
        context: {
            stage: 'test',
            // Pre-seed the VPC lookup so `Vpc.fromLookup` resolves to a dummy VPC during synth
            // instead of attempting an AWS call (no credentials in CI).
            'vpc-provider:account=123456789012:filter.vpc-id=vpc-12345678:region=us-east-1:returnAsymmetricSubnets=true':
                {
                    vpcId: 'vpc-12345678',
                    vpcCidrBlock: '10.0.0.0/16',
                    ownerAccountId: '123456789012',
                    availabilityZones: [],
                    subnetGroups: [
                        {
                            name: 'Public',
                            type: 'Public',
                            subnets: [
                                {
                                    subnetId: 'subnet-public-1',
                                    availabilityZone: 'us-east-1a',
                                    routeTableId: 'rtb-public-1',
                                    cidr: '10.0.0.0/24',
                                },
                            ],
                        },
                        {
                            name: 'Private',
                            type: 'Private',
                            subnets: [
                                {
                                    subnetId: 'subnet-private-1',
                                    availabilityZone: 'us-east-1a',
                                    routeTableId: 'rtb-private-1',
                                    cidr: '10.0.1.0/24',
                                },
                            ],
                        },
                    ],
                },
        },
    });

    const service = new FoodServiceStack(app, 'TestFoodService', {
        env,
        stage: 'test',
        // `baseStage` is now REQUIRED in practice for any non-prod stage: the stack defaults it to `stage`,
        // and `foodSubdomainForStage` refuses `stage === baseStage` outside prod because that names a
        // persistent non-prod instance, which the food service does not have. So this suite synthesizes the
        // real ephemeral shape — a named stage riding the shared sandbox platform, exactly like `pr-{N}`.
        baseStage: 'sandbox',
        domainName: 'example.com',
        imageTag: 'test',
        desiredCount: 1,
        workerDesiredCount: 1,
        vpcId: 'vpc-12345678',
        alarmsEnabled: true,
    });

    serviceTemplate = Template.fromStack(service);
});

describe('Shared ALB topology (no per-service ALB)', () => {
    it('does NOT create its own Application Load Balancer (uses the shared per-stage ALB)', () => {
        serviceTemplate.resourceCountIs('AWS::ElasticLoadBalancingV2::LoadBalancer', 0);
    });

    it('attaches exactly one host-based listener rule to the shared HTTPS listener', () => {
        serviceTemplate.resourceCountIs('AWS::ElasticLoadBalancingV2::ListenerRule', 1);
        serviceTemplate.hasResourceProperties('AWS::ElasticLoadBalancingV2::ListenerRule', {
            // Derived, not the literal 200: `test` is an EPHEMERAL named stage riding the sandbox platform,
            // so it draws from the named-stage band. 200 is prod's base priority, and asserting it here
            // would only have held while this suite synthesized the forbidden `stage === baseStage` shape.
            Priority: listenerPriorityForStage({ service: 'food', stage: 'test', baseStage: 'sandbox' }),
            Conditions: Match.arrayWith([
                Match.objectLike({
                    Field: 'host-header',
                    HostHeaderConfig: Match.objectLike({
                        // The DASH form — a 3-label `food.test.example.com` matches no wildcard cert.
                        Values: ['food-test.example.com'],
                    }),
                }),
            ]),
        });
    });

    it('creates exactly one target group', () => {
        serviceTemplate.resourceCountIs('AWS::ElasticLoadBalancingV2::TargetGroup', 1);
    });

    // ADR-0011: every VERSIONED endpoint moved under the canonical `/api/{version}/` prefix, but `/health`
    // deliberately did NOT — this target group's health check dials it at the ORIGIN ROOT, and so do the
    // prod/sandbox deploy smoke steps. Nothing in CDK pinned that path before, so a well-meaning "move
    // /health under /api for consistency" would have synthesized a health check against a route the service
    // no longer serves: every task would fail its check, the target group would drain to zero healthy hosts,
    // and the deploy would roll back with no test having objected. This assertion is that objection.
    it('health-checks the UNPREFIXED /health at the origin root (ADR-0011)', () => {
        serviceTemplate.hasResourceProperties('AWS::ElasticLoadBalancingV2::TargetGroup', {
            HealthCheckPath: '/health',
            Matcher: { HttpCode: '200' },
        });
    });

    it('creates the service A-record (aliased to the shared ALB)', () => {
        serviceTemplate.resourceCountIs('AWS::Route53::RecordSet', 1);
        serviceTemplate.hasResourceProperties('AWS::Route53::RecordSet', {
            Type: 'A',
            Name: 'food-test.example.com.',
        });
    });

    it('exports no FoodAlb* outputs (canonical ALB outputs live on the shared ALB stack)', () => {
        const outputs = serviceTemplate.findOutputs('*');
        const exportNames = Object.values(outputs).map((o: any) => o.Export?.Name ?? '');
        expect(exportNames.some((name: string) => name.includes('FoodAlb'))).toBe(false);
    });
});

describe('Food worker + service wiring', () => {
    it('provisions the API and the single fetch-worker Fargate services', () => {
        serviceTemplate.resourceCountIs('AWS::ECS::Service', 2);
    });

    it('runs BOTH Fargate services in PUBLIC subnets with assignPublicIp ENABLED (ADR-0004, off the NAT)', () => {
        const services = serviceTemplate.findResources('AWS::ECS::Service');
        const configs = Object.values(services).map(
            (resource: any) => resource.Properties.NetworkConfiguration.AwsvpcConfiguration,
        );

        expect(configs).toHaveLength(2);

        for (const config of configs) {
            expect(config.AssignPublicIp).toBe('ENABLED');
            // The seeded VPC lookup exposes exactly one public subnet (subnet-public-1).
            expect(config.Subnets).toEqual(['subnet-public-1']);
        }
    });

    it('injects USDA_API_KEY from Secrets Manager (never as plaintext container env)', () => {
        const taskDefs = serviceTemplate.findResources('AWS::ECS::TaskDefinition');
        const containers = Object.values(taskDefs).flatMap(
            (resource: any) => resource.Properties.ContainerDefinitions as any[],
        );

        // Every long-running container that needs the source credential (api, worker, change-refresh)
        // declares USDA_API_KEY in `Secret` (→ Secrets Manager ValueFrom), and NONE leaks it as plaintext
        // `Environment` — so the key never lands in the CloudFormation template (ADR-0004 secret hygiene).
        const withUsdaSecret = containers.filter((c) => (c.Secrets ?? []).some((s: any) => s.Name === 'USDA_API_KEY'));
        expect(withUsdaSecret).toHaveLength(3);

        for (const container of containers) {
            const envNames = (container.Environment ?? []).map((e: any) => e.Name);
            expect(envNames).not.toContain('USDA_API_KEY');
        }
    });

    // Every container's env names (across all task definitions in a template).
    const containerEnvSets = (template: Template): string[][] =>
        Object.values(template.findResources('AWS::ECS::TaskDefinition'))
            .flatMap((resource: any) => resource.Properties.ContainerDefinitions as any[])
            .map((container) => (container.Environment ?? []).map((entry: any) => entry.Name as string));

    it('injects FOOD_SERVICE_PRINCIPAL_JWT_KEY so the internal erasure route can verify service tokens (CR-002/U4b/R11)', () => {
        // The API container (which serves /api/v1/internal/account/erasure) carries the PUBLIC verification key.
        // Without it the FoodServiceErasureAuthService fail-closes and every service-principal erase is 401.
        const withErasureKey = containerEnvSets(synthFoodTemplate('test', 'sandbox')).filter((envNames) =>
            envNames.includes('FOOD_SERVICE_PRINCIPAL_JWT_KEY'),
        );

        expect(withErasureKey.length).toBeGreaterThanOrEqual(1);
    });

    it('⛔ injects NO RECIPE_SERVICE_URL — this service does not call recipe (ADR-0038)', () => {
        // ⚠️ THIS ASSERTION IS INVERTED, deliberately. It used to require the variable, because the
        // authored-food delete asked recipe whether any recipe referenced the food before honouring it.
        // The owner ruled that edge away — "the recipe service needs to handle when it detects that a food
        // item has been deleted; the food service should not be updating recipes" — so the delete is now a
        // local status flip and nothing here has any business knowing recipe's origin.
        //
        // ⛔ The STACK is the right place to assert it. `@kitchensink/recipe-service-client` leaving
        // food's `package.json` proves the code cannot call recipe; this proves the deployed task is not
        // even TOLD where recipe lives, which is what stops the edge being rebuilt by someone wiring a
        // fetch to an env var that happened to still be there.
        const template = synthFoodTemplate('pr-73', 'sandbox');
        const withRecipeUrl = Object.values(template.findResources('AWS::ECS::TaskDefinition'))
            .flatMap((resource: any) => resource.Properties.ContainerDefinitions as any[])
            .flatMap((container) => (container.Environment ?? []) as { Name: string; Value: unknown }[])
            .filter((entry) => entry.Name === 'RECIPE_SERVICE_URL');

        expect(withRecipeUrl).toStrictEqual([]);
    });

    it('non-prod wires Clerk auth env with the azp PATTERN + preview mode (not the exact-match list)', () => {
        // Without CLERK_JWT_KEY the FoodAuthGuard fail-closes and every /api/v1/foods/* request is 401.
        // Non-prod (sandbox / pr-{N}) runs the self-owned preview pattern in transition mode (ADR-0001).
        const withClerk = containerEnvSets(synthFoodTemplate('test', 'sandbox')).filter(
            (envNames) =>
                envNames.includes('CLERK_JWT_KEY') &&
                envNames.includes('CLERK_AZP_PATTERN') &&
                envNames.includes('CLERK_AZP_PREVIEW_MODE') &&
                // Pattern mode admits the mobile app's azp-less native tokens via this gate (non-prod only).
                envNames.includes('CLERK_ADMIT_NATIVE_CLIENT') &&
                !envNames.includes('CLERK_AUTHORIZED_PARTIES'),
        );

        expect(withClerk).toHaveLength(3);
    });

    it('prod keeps the exact-match list (CLERK_AUTHORIZED_PARTIES), never the preview pattern', () => {
        const withClerk = containerEnvSets(synthFoodTemplate('prod', 'prod')).filter(
            (envNames) =>
                envNames.includes('CLERK_JWT_KEY') &&
                envNames.includes('CLERK_AUTHORIZED_PARTIES') &&
                !envNames.includes('CLERK_AZP_PATTERN') &&
                !envNames.includes('CLERK_AZP_PREVIEW_MODE') &&
                // ⚠️ FLIPPED (2026-09-02): prod carries the native gate too — the native gate is STAGE-INDEPENDENT since @clerk/backend 3.x (2026-09-02).
                // It used to be non-prod only, justified by "prod runs list mode, which skips the azp check on absent
                // azp" — true of 1.34, FALSE of 3.16.12, whose `assertAuthorizedPartiesClaim` throws on an absent `azp`
                // whenever a party list is configured (read from the installed source; measured against a live device
                // token). Without the flag, prod would 401 every azp-less @clerk/expo token. Admission still requires
                // the POSITIVE `client_type: 'native'` claim, never azp-absence alone, so this widens nothing else.
                envNames.includes('CLERK_ADMIT_NATIVE_CLIENT'),
        );

        expect(withClerk).toHaveLength(3);
    });
});

describe('USDA API-key secret grant (regression: suffix-less GetSecretValue never matches the real ARN)', () => {
    // The USDA key is imported by NAME via `fromSecretNameV2`, and injected via
    // `ecs.Secret.fromSecretsManager`, which grants the task EXECUTION role `GetSecretValue` scoped to
    // that secret. Because the import is name-based (no complete ARN at synth), CDK MUST append the
    // `-??????` wildcard so the grant matches the secret's real ARN (`...usda-api-key-XXXXXX`, the 6
    // random chars Secrets Manager suffixes). A regression to a suffix-LESS / exact-ARN grant (e.g.
    // `fromSecretCompleteArn`, or hand-building the bare ARN) never matches the live secret: the
    // execution role gets AccessDenied on GetSecretValue, the container never launches, and every deploy
    // hangs on ECS "NotStabilized" then rolls back — the exact bug that bit identity/webhooks. These
    // assertions document that food does it RIGHT and fail loudly if the wildcard is ever dropped.
    const usdaSecretResource = {
        'Fn::Join': [
            '',
            [
                'arn:',
                { Ref: 'AWS::Partition' },
                ':secretsmanager:us-east-1:123456789012:secret:kitchensink/sandbox/food/usda-api-key-??????',
            ],
        ],
    };

    it('grants GetSecretValue on the USDA secret via a name-based ARN WITH the -?????? wildcard suffix', () => {
        serviceTemplate.hasResourceProperties('AWS::IAM::Policy', {
            PolicyDocument: {
                Statement: Match.arrayWith([
                    Match.objectLike({
                        Action: Match.arrayWith(['secretsmanager:GetSecretValue']),
                        Resource: usdaSecretResource,
                    }),
                ]),
            },
        });
    });

    it('lands that grant on the shared task EXECUTION role (the principal that pulls the secret at task start)', () => {
        serviceTemplate.hasResourceProperties('AWS::IAM::Policy', {
            Roles: Match.arrayWith([Match.objectLike({ Ref: Match.stringLikeRegexp('FoodTaskExecutionRole') })]),
            PolicyDocument: {
                Statement: Match.arrayWith([
                    Match.objectLike({
                        Action: Match.arrayWith(['secretsmanager:GetSecretValue']),
                        Resource: usdaSecretResource,
                    }),
                ]),
            },
        });
    });

    it('never grants the USDA secret on a bare/exact ARN missing the -?????? wildcard (the AccessDenied bug shape)', () => {
        const policies = serviceTemplate.findResources('AWS::IAM::Policy');
        const usdaGrants = Object.values(policies).flatMap((policy: any) =>
            ((policy.Properties?.PolicyDocument?.Statement ?? []) as Array<Record<string, unknown>>).filter(
                (statement) => {
                    const actions = ([] as string[]).concat(statement['Action'] as string | string[]);

                    return (
                        actions.includes('secretsmanager:GetSecretValue') &&
                        JSON.stringify(statement['Resource']).includes('usda-api-key')
                    );
                },
            ),
        );

        // The grant must exist (otherwise the tasks could never read the key) ...
        expect(usdaGrants.length).toBeGreaterThan(0);

        // ... and EVERY USDA GetSecretValue grant must carry the wildcard suffix — a `usda-api-key` not
        // immediately followed by `-??????` is the suffix-less regression that produces AccessDenied.
        for (const grant of usdaGrants) {
            const resource = JSON.stringify(grant['Resource']);
            expect(resource).toContain('usda-api-key-??????');
            expect(resource).not.toMatch(/usda-api-key(?!-\?{6})/);
        }
    });
});

describe('Vestigial lambdas removed (Decisions B/C/D)', () => {
    /**
     * REWRITTEN, not relaxed. This asserted `resourceCountIs('AWS::Lambda::Function', 1)`, which stopped
     * being true when the stack gained its in-deploy schema-migration trigger: `aws-cdk-lib/triggers`
     * synthesizes a shared custom-resource PROVIDER handler alongside it. That function is CDK framework
     * machinery, not a food workload, so counting it would have made the count meaningless — and simply
     * bumping the number to 2 would have thrown away what the assertion was for.
     *
     * The invariant it was really expressing is unchanged and is now stated directly: this stack authors
     * exactly ONE Lambda of its own (the migration runner), and every other function in the template is a
     * CDK custom-resource provider. A resurrected bulk-sync/stale-refresh/search-indexer fails on the first
     * assertion, not on a name match, so the check does not depend on guessing what it would be called.
     */
    it('authors NO Lambda of its own (bulk-sync / stale-refresh / search-indexer are gone, and so is the runner)', () => {
        // ⚠️ THE COUNT CHANGED FROM ONE TO ZERO, and that is the decision rather than a regression. The
        // migration runner moved to `FoodSchemaStack`, which is deployed and invoked ahead of this stack;
        // a runner here would be a SECOND runner for one schema, shipping whatever bundle this deploy
        // happened to carry rather than the one the pipeline migrated with.
        const logicalIds = Object.keys(serviceTemplate.findResources('AWS::Lambda::Function'));
        const authored = logicalIds.filter((id) => id.startsWith('Food'));

        expect(authored).toStrictEqual([]);

        for (const id of logicalIds) {
            expect(id, 'the only Lambdas here may be CDK custom-resource providers').toMatch(/CustomResourceProvider/);
        }

        expect(logicalIds.join(',')).not.toMatch(/BulkSync|StaleRefresh|SearchIndexer/);
    });

    it('keeps the FoodEventBus but drops the now-consumer-less FoodFetchCompleted rule', () => {
        serviceTemplate.resourceCountIs('AWS::Events::EventBus', 1);

        const rules = serviceTemplate.findResources('AWS::Events::Rule');
        const detailTypes = JSON.stringify(rules);

        expect(detailTypes).not.toMatch(/FoodFetchCompleted/);
    });
});

/**
 * The migration runner and the catalog seed function live in `FoodSchemaStack`; their cases are
 * `FoodSchemaStack.test.ts`. These are the service stack's own exports the prod smoke reads.
 */
describe('the service stack’s smoke exports', () => {
    /**
     * Task #152. `prod-deploy.yml`'s food smoke was a `/health` retry loop, which a task running a
     * weeks-old image satisfies perfectly — the same shape as identity's before #137. Closing it needs the
     * two inputs identity's smoke resolves from its own stack's exports: the cluster and the API service.
     *
     * These are exported (not merely output) BECAUSE the alternative is what the recipe leg still does —
     * `aws ecs list-clusters | grep recipe-service-${STAGE}-` — where a renamed cluster matches NOTHING and
     * the smoke fails for a reason unrelated to the deploy, or worse, matches a DIFFERENT stage's cluster.
     * An export resolved by name either exists or fails loudly.
     */
    it('exports the API cluster and service ARNs so the prod smoke can read the RUNNING task definition', () => {
        const outputs = serviceTemplate.findOutputs('*');
        // Matched by SUFFIX: this suite synthesizes under the construct id `TestFoodService`, so
        // `${this.stackName}` is not the real `kitchensink-food-service-{stage}` prefix. The prefix is
        // pinned by the no-diff synth parity suite instead; what matters here is the export's own name.
        const exportNames = Object.values(outputs).map((o: any) => (o.Export?.Name ?? '').split(':').pop());

        expect(exportNames).toContain('FoodClusterArn');
        expect(exportNames).toContain('FoodApiServiceArn');
    });

    it('points FoodApiServiceArn at the API service, not the fetch worker', () => {
        // The two Fargate services share an image tag, but only the API is behind the ALB host rule the
        // smoke probes — reading the worker's task definition would be checking the wrong thing.
        const outputs = serviceTemplate.findOutputs('*');
        const [apiServiceArn] = Object.values(outputs).filter((output: any) =>
            (output.Export?.Name ?? '').endsWith(':FoodApiServiceArn'),
        );

        expect(JSON.stringify(apiServiceArn)).toContain('FoodApiService');
        expect(JSON.stringify(apiServiceArn)).not.toContain('FoodFetchWorkerService');
    });
});

describe('Change-refresh Fargate scheduled task (T-001c)', () => {
    it('defines the IngestionScheduled rule firing an ECS RunTask target in a public subnet', () => {
        // NOTE: the shared `serviceTemplate` is a non-prod (test) stage, so the RunTask target runs on
        // FARGATE_SPOT (ADR-0008) — `LaunchType` is replaced by a capacity-provider strategy. The
        // per-stage launch/Spot behaviour is asserted in the 'Per-stage Fargate Spot (ADR-0008)' suite;
        // here we only pin the schedule, task count, and public-subnet placement.
        serviceTemplate.hasResourceProperties('AWS::Events::Rule', {
            ScheduleExpression: 'rate(6 hours)',
            Targets: Match.arrayWith([
                Match.objectLike({
                    EcsParameters: Match.objectLike({
                        TaskCount: 1,
                        NetworkConfiguration: {
                            AwsVpcConfiguration: Match.objectLike({
                                AssignPublicIp: 'ENABLED',
                                Subnets: ['subnet-public-1'],
                            }),
                        },
                    }),
                }),
            ]),
        });
    });

    /**
     * ⚠️ The command gained `--import ./dist/src/instrument.js` in plan U17. `@sentry/nestjs` instruments
     * modules by patching them as they LOAD, so anything imported before Sentry is never instrumented —
     * importing it first inside `main.ts` still loses everything the framework loaded on the way in. The
     * entrypoint the case is about is unchanged and is still asserted; the loader in front of it is the
     * change.
     */
    it('defines a task definition running the change-refresh entrypoint, with Sentry loaded first', () => {
        serviceTemplate.hasResourceProperties('AWS::ECS::TaskDefinition', {
            ContainerDefinitions: Match.arrayWith([
                Match.objectLike({
                    Command: ['node', '--import', './dist/src/instrument.js', 'dist/src/worker/change-refresh/main.js'],
                }),
            ]),
        });
    });
});

describe('Observability — dashboard, alarms, SNS (T-182/T-183)', () => {
    it('creates the per-stage food-data dashboard', () => {
        serviceTemplate.resourceCountIs('AWS::CloudWatch::Dashboard', 1);
        serviceTemplate.hasResourceProperties('AWS::CloudWatch::Dashboard', {
            DashboardName: 'test-food-data',
        });
    });

    /** The dashboard's rendered JSON body, whether CDK emitted it as a literal or as an `Fn::Join`. */
    function dashboardBody(): string {
        const dashboards = serviceTemplate.findResources('AWS::CloudWatch::Dashboard');
        const body = Object.values(dashboards)[0]?.Properties?.DashboardBody as
            string | { 'Fn::Join': [string, unknown[]] };

        if (typeof body === 'string') {
            return body;
        }

        return body['Fn::Join'][1].map((part) => (typeof part === 'string' ? part : JSON.stringify(part))).join('');
    }

    /**
     * T-199(b) — SC-004/SC-005 had no charted signal, so the local-store serve rate was provable only under
     * k6. The API emits ONE `Percent` observation per golden-record read (100 served / 0 not), so `Average`
     * over the period IS the serve-rate percentage the criterion is written in.
     *
     * Deliberately a WIDGET and not an alarm: SC-004's ">80%" only holds "once the local store contains
     * 5,000+ unique RESOLVED foods", and a per-PR preview (or a cold prod store) legitimately sits far
     * below that — an alarm would page on an expected state.
     */
    /**
     * ⛔ A DASHBOARD WIDGET MUST CHART A METRIC THE EMITTER ACTUALLY PUBLISHES.
     *
     * `Per-source rolling-60-min calls` charted `source-rolling-window-count` with NO dimensions, while
     * `recordSourceRollingWindow` publishes it under `Dimensions: [['source']]` ONLY — EMF publishes the
     * dimension sets it is given and no aggregate beside them, so the widget resolved to a series that has
     * never existed and drew an empty graph. Nobody noticed because an empty graph and a quiet system look
     * identical.
     *
     * ⚠️ `serviceInfraWiringInvariants` W3 cannot catch this: it gates ALARMS on metric NAMES, and this is
     * a WIDGET on a metric whose name was right and whose dimensions were not.
     *
     * The dimensioned set is DERIVED from the emitting source, never listed here — a copy of a list cannot
     * detect that the list is incomplete.
     */
    it('charts every dimensioned metric with its dimension, not as a bare series', () => {
        // ⚠️ Read as TEXT, never imported: `infra/tsconfig.json` sets `rootDir: infra`, which is the same
        // boundary that makes the stack keep its own copy of `FOOD_METRIC`. Importing across it does not
        // compile, and duplicating the names here would be the third copy of a list this file already
        // copies once — so both the keys and their values are derived from the emitter's own source.
        const emitterPath = resolve(fileURLToPath(import.meta.url), '../../../src/observability/emfMetrics.ts');
        const emitterSource = readFileSync(emitterPath, 'utf8');

        const emittedNames = new Map<string, string>(
            [...emitterSource.matchAll(/^\s{4}(\w+): '([a-z0-9-]+)',$/gmu)].map(
                (entry) => [entry[1], entry[2]] as [string, string],
            ),
        );

        // An emit call carrying `dimensions:` names its metric a little earlier in the same object.
        const dimensioned = new Map<string, string>();

        for (const match of emitterSource.matchAll(/FOOD_METRIC\.(\w+)[\s\S]{0,400}?dimensions:\s*\{\s*(\w+)/gu)) {
            const [, metricKey, dimension] = match;

            if (metricKey !== undefined && dimension !== undefined) {
                dimensioned.set(metricKey, dimension);
            }
        }

        // Non-vacuity: an emitter that stopped using dimensions must fail here rather than pass silently.
        expect(dimensioned.size).toBeGreaterThanOrEqual(1);

        const body = dashboardBody();

        for (const [metricKey, dimension] of dimensioned) {
            const metricName = emittedNames.get(metricKey);

            expect(metricName, `${metricKey} is not a known metric`).toBeDefined();

            // The bare form is `["Commise/Food","<name>",{...}]`; a dimensioned one interposes the
            // dimension name before the options object.
            const bare = new RegExp(`"Commise/Food","${metricName}",\\{`, 'u');

            expect(
                bare.test(body),
                `dashboard charts ${metricName} with no dimensions, but it is only emitted with "${dimension}"`,
            ).toBe(false);
        }
    });

    /**
     * U38 — the reading and the model must land on ONE widget, because the comparison IS the evidence.
     * `source-rolling-window-count` is what we MODEL in Postgres; `source-rate-limit-remaining` is what
     * USDA REPORTS. While the two move together the window is ours alone (per-key); a `remaining` that
     * falls faster than our count says the bucket is shared (per-IP). Charting them on separate widgets —
     * or emitting the reading with nothing charting it at all — leaves that question to be settled by
     * argument, which is exactly what the unit set out to stop.
     */
    it('charts the REPORTED rate limit beside the MODELLED window count, on one widget', () => {
        // The body is not parseable JSON — CDK renders unresolved tokens into it — so widgets are split
        // on their titles, which CDK emits before each widget's own `metrics` array.
        const widgets = dashboardBody().split('"title":"');
        const modelled = widgets.filter((widget) => widget.includes(FOOD_METRIC.sourceRollingWindowCount));

        // Length 1 is the non-vacuity guard in both directions: charted nowhere fails, charted twice fails.
        expect(modelled).toHaveLength(1);
        expect(modelled[0]).toContain(FOOD_METRIC.sourceRateLimitRemaining);
    });

    // Curated plan R19 and U8: a live hit answered through its lineage key says USDA re-keyed a food the seed pinned,
    // and a forward chain that reaches no live entry answers nothing. Both are counts nobody pages on, so a chart is
    // the only place an operator sees them.
    it('charts the lineage matches per source and the unresolved forward chains, as sums', () => {
        const body = dashboardBody();

        expect(body).toContain(
            `SEARCH('{${FOOD_METRIC_NAMESPACE},Stage,source} Stage=\\"test\\" MetricName=\\"${FOOD_METRIC.lineageMatch}\\"', 'Sum', 3600)`,
        );
        expect(body).toContain(`["Commise/Food","${FOOD_METRIC.forwardUnresolved}","Stage","test",{"stat":"Sum"}]`);
    });

    it('charts the local-store serve rate as an Average on a 0–100 axis (SC-004/SC-005, T-199b)', () => {
        const body = dashboardBody();

        // CDK omits `stat` when it is the widget default (Average) and renders it explicitly otherwise
        // (`{"stat":"Sum"}`, `{"stat":"p50"}` above), so a BARE metric entry is the assertion that this is
        // averaged. Summing 100/0 observations would report a nonsense multiple of the read count.
        expect(body).toContain(`["Commise/Food","${FOOD_METRIC.localStoreServeRate}","Stage","test"]`);
        expect(body).toContain('"yAxis":{"left":{"min":0,"max":100}}');
    });

    /**
     * ⛔ ADR-0062. A `Commise/Food` series is shared by every stage that publishes it, so an alarm or a chart that
     * selects no stage reads them all: prod's tombstone alarm went ALARM each morning when the preview workers
     * started. Every alarm on the namespace therefore selects `Stage=<its own stage>`, and so does every SEARCH
     * expression on the dashboard (a SEARCH over a bare `{Commise/Food,source}` schema matches every stage's series).
     */
    describe.each(['test', 'prod'])('the Stage dimension (%s)', (stage) => {
        const template = (): Template => (stage === 'test' ? serviceTemplate : synthFoodTemplate('prod', 'prod'));

        it('is selected by every alarm on the Commise/Food namespace, plain or inside a math expression', () => {
            const alarms = Object.entries(template().findResources('AWS::CloudWatch::Alarm')).filter(([, alarm]) =>
                JSON.stringify(alarm.Properties).includes(FOOD_METRIC_NAMESPACE),
            );

            // Non-vacuity: the namespace has four plain alarms and the remote search math alarm.
            expect(alarms.length).toBeGreaterThanOrEqual(5);

            for (const [id, alarm] of alarms) {
                const properties = alarm.Properties as {
                    Namespace?: string;
                    Dimensions?: readonly { Name: string; Value: string }[];
                    Metrics?: readonly {
                        MetricStat?: { Metric: { Namespace: string; Dimensions?: readonly unknown[] } };
                    }[];
                };
                const metrics =
                    properties.Metrics === undefined
                        ? [{ Namespace: properties.Namespace, Dimensions: properties.Dimensions }]
                        : properties.Metrics.flatMap((query) =>
                              query.MetricStat === undefined ? [] : [query.MetricStat.Metric],
                          );
                const food = metrics.filter((metric) => metric.Namespace === FOOD_METRIC_NAMESPACE);

                expect(food.length, `${id} reads no ${FOOD_METRIC_NAMESPACE} metric`).toBeGreaterThan(0);

                for (const metric of food) {
                    expect(metric.Dimensions, `${id} selects no Stage=${stage}`).toContainEqual({
                        Name: 'Stage',
                        Value: stage,
                    });
                }
            }
        });

        it('is selected by every dashboard widget on the namespace', () => {
            const body = (() => {
                const dashboards = template().findResources('AWS::CloudWatch::Dashboard');
                const raw = Object.values(dashboards)[0]?.Properties?.DashboardBody as
                    string | { 'Fn::Join': [string, unknown[]] };

                return typeof raw === 'string'
                    ? raw
                    : raw['Fn::Join'][1]
                          .map((part) => (typeof part === 'string' ? part : JSON.stringify(part)))
                          .join('');
            })();
            const entries = [...body.matchAll(/\["Commise\/Food","[^"]+"(?<tail>[^\]]*)\]/gu)];
            const searches = [...body.matchAll(/SEARCH\('\{Commise\/Food[^']*'/gu)];

            expect(entries.length).toBeGreaterThan(5);
            expect(searches.length).toBeGreaterThanOrEqual(2);

            for (const entry of entries) {
                expect(entry.groups?.['tail'], entry[0]).toContain(`"Stage","${stage}"`);
            }

            for (const search of searches) {
                expect(search[0]).toContain(`{Commise/Food,Stage,`);
                expect(search[0]).toContain(`Stage=\\"${stage}\\"`);
            }
        });
    });

    it('creates the alarm SNS topic', () => {
        serviceTemplate.resourceCountIs('AWS::SNS::Topic', 1);
    });

    /**
     * ⛔ THE ONE ALARM THIS SERVICE DID NOT HAVE, AND THE 14-DAY OUTAGE IT MISSED.
     *
     * `kitchensink-food-service-prod` ran `desiredCount > 0, runningCount = 0` from 2026-09-05 until
     * 2026-09-19 and nothing in this stack could say so. Every alarm above reads an EMF series the WORKER
     * publishes, under `treatMissingData: NOT_BREACHING` — so a service that never starts publishes nothing
     * and every one of them reports a confident `OK`. The five alarms were all in `OK` for the whole outage.
     *
     * ⛔ AND THE SIGNAL HAD TO BE CHOSEN, not assumed. Measured on this account's own target group:
     * `AWS/ApplicationELB HealthyHostCount` returned **zero datapoints** for every hour between 2026-09-06
     * and 2026-09-18 — not zero-valued datapoints, NO datapoints, because the ALB reports the metric only
     * while the target group is non-empty. So `TreatMissingData: breaching` is not a defensive default here,
     * it is the entire mechanism; `notBreaching` or `missing` would have produced the same silent `OK` the
     * EMF alarms did. The two obvious alternatives were rejected on measurement, not taste:
     * `ECS/ContainerInsights RunningTaskCount` does not exist (Container Insights is OFF on both prod
     * clusters — `settings: []` — and enabling it costs several times this account's entire alarm bill), and
     * ALB `HTTPCode_ELB_5XX_Count` is LoadBalancer-dimensioned on a SHARED ALB (ADR-0003), so it cannot say
     * WHICH service is down.
     *
     * ⚠️ It selects the TARGET GROUP dimensions, which are per-stage by construction. The `Commise/Food` alarms
     * above select `Stage=<stage>` for the same reason (ADR-0062); before that they read a dimensionless series that
     * every stage wrote into.
     */
    it('has a healthy-host alarm treating missing data as breaching (the detector the outage lacked)', () => {
        serviceTemplate.hasResourceProperties('AWS::CloudWatch::Alarm', {
            Namespace: 'AWS/ApplicationELB',
            MetricName: 'HealthyHostCount',
            ComparisonOperator: 'LessThanThreshold',
            Threshold: 1,
            TreatMissingData: 'breaching',
        });
    });

    /**
     * ⛔ THE HEALTHY-HOST ALARM ABOVE CANNOT SEE THIS SERVICE'S OTHER WORKLOAD, AND IT IS BROKEN RIGHT NOW.
     *
     * `FoodChangeRefresh` is not an ECS *service* — it is a task definition an EventBridge rule runs every
     * six hours. It has no ALB, no target group and no `HealthyHostCount`, so nothing above can observe it,
     * and it emits its EMF metrics only once it is RUNNING, so every `notBreaching` alarm reads a task that
     * never starts as healthy.
     *
     * Measured in production on 2026-09-19, the day the outage was "resolved": CloudFormation drift on
     * `kitchensink-food-service-prod` reports `FoodChangeRefreshLogGroup462CB492` as **DELETED** — three of
     * the four log groups were recreated by hand during recovery and this one was not — and the most recent
     * scheduled task stopped with `stopCode: TaskFailedToStart` and
     * `ResourceInitializationError … ResourceNotFoundException: The specified log group does not exist`.
     * The catalog has not refreshed since, and no alarm in this account says so.
     *
     * ⛔ SO THIS IS AN EVENT RULE, NOT A METRIC ALARM, and the choice is about what CAN be observed. A task
     * that fails to start publishes no metric of any kind; the only artefact it produces is an ECS Task
     * State Change EVENT. Matching `stopCode: TaskFailedToStart` on this cluster catches EVERY such failure
     * — scheduled task, service task, a missing secret, an unpullable image — which is the whole fault
     * CLASS the September outage belonged to, rather than one more symptom of it. It also costs no
     * CloudWatch alarm slot.
     */
    it('publishes every TaskFailedToStart on this cluster to the alarm topic', () => {
        serviceTemplate.hasResourceProperties('AWS::Events::Rule', {
            EventPattern: {
                source: ['aws.ecs'],
                'detail-type': ['ECS Task State Change'],
                detail: {
                    lastStatus: ['STOPPED'],
                    stopCode: ['TaskFailedToStart'],
                },
            },
        });
    });

    it('scopes that rule to THIS stage’s cluster — never every cluster in the account', () => {
        const rules = Object.values(serviceTemplate.findResources('AWS::Events::Rule')).filter(
            (rule) => (rule.Properties?.EventPattern as { detail?: Record<string, unknown> })?.detail?.['stopCode'],
        );

        expect(rules).toHaveLength(1);
        // ⛔ The account also hosts an unrelated production application. An unscoped pattern would page on
        // its task failures, which is both wrong and the fastest way to get this rule muted.
        expect(JSON.stringify(rules[0]?.Properties?.EventPattern)).toContain('clusterArn');
    });

    it('creates exactly the seven food alarms with the correct thresholds', () => {
        // Five since U9 added the retry-budget-exhaustion alarm, which is deliberately SEPARATE from the
        // tombstone alarm below: DSN-9 keeps `NOT_FOUND` quiet, and folding a blackholed food into that
        // count would bury it among the outcomes it does not resemble. Six since the healthy-host detector
        // above, which is the only one of them that can observe the service failing to RUN. Seven since the remote
        // search unavailable rate below, which is the only one that can observe the search CDN refusing food.
        serviceTemplate.resourceCountIs('AWS::CloudWatch::Alarm', 7);

        serviceTemplate.hasResourceProperties('AWS::CloudWatch::Alarm', {
            Namespace: FOOD_METRIC_NAMESPACE,
            MetricName: FOOD_METRIC.retryBudgetExhausted,
            Threshold: 0,
            ComparisonOperator: 'GreaterThanThreshold',
        });

        // ⛔ FAILED tombstones only, per REQ-NF-016 ("SHALL fire on FAILED tombstones only"). The alarm read
        // `food-tombstone-count`, which counts `fetch_queue` rows in `tombstone` — a population DSN-9 says is
        // NORMAL for `NOT_FOUND` ("no wired source has this food"). Tombstones persist, so one ordinary
        // NOT_FOUND left the alarm permanently lit and therefore permanently ignorable. The FAILED series is
        // the one that means a food is blackholed until an operator requeues it.
        serviceTemplate.hasResourceProperties('AWS::CloudWatch::Alarm', {
            Namespace: FOOD_METRIC_NAMESPACE,
            MetricName: FOOD_METRIC.failedBacklog,
            Threshold: 0,
            ComparisonOperator: 'GreaterThanThreshold',
        });

        // ...and no alarm watches the all-tombstone series any more. The metric itself stays: the dashboard
        // reads it, and a dashboard is not an alarm slot.
        const alarms = Object.values(serviceTemplate.findResources('AWS::CloudWatch::Alarm'));
        expect(alarms.filter((alarm) => alarm.Properties?.MetricName === FOOD_METRIC.tombstoneCount)).toEqual([]);

        // fetch_queue depth > 10,000 (FR-046).
        serviceTemplate.hasResourceProperties('AWS::CloudWatch::Alarm', {
            Namespace: FOOD_METRIC_NAMESPACE,
            MetricName: FOOD_METRIC.fetchQueueDepth,
            Threshold: 10_000,
        });

        // ⛔ Oldest-pending age: five minutes of NOT BEING DRAINED, ON TOP OF one full lease recovery.
        //
        // The threshold was a flat 300 and that stopped working when the lease became the DERIVED 250s
        // (U5/R16). A hard-killed worker's row is reverted by the reaper only after its lease lapses, and
        // it re-enters the pending set carrying its ORIGINAL `first_requested` — so a single recovered
        // crash now presents an age of ~250s before the queue has done anything wrong, leaving 50 seconds
        // between normal crash recovery and a page. Deriving the threshold keeps the alarm's meaning
        // ("demand is not being drained") instead of making it a crash detector, and keeps the two numbers
        // from drifting apart again: lengthen the lease and the threshold follows.
        //
        // ⚠️ Read as TEXT, never imported: `infra/tsconfig.json` sets `rootDir: infra`, the same boundary
        // that makes the stack keep its own `FOOD_METRIC` copy. The lease is taken from the ENV SCHEMA's default, which is the value the running container
        // actually gets, and which `src/config/__tests__/env.schema.test.ts` already holds to
        // `leaseWindow.ts`'s derivation. Re-deriving the fan-out arithmetic here would restate USDA's page
        // size and request timeout a third time; reading the one number downstream of them does not.
        const schemaSource = readFileSync(
            resolve(fileURLToPath(import.meta.url), '../../../src/config/env.schema.ts'),
            'utf8',
        );
        const leaseSeconds = Number(/FOOD_LEASE_TIMEOUT_SECONDS: z[^\n]*\.default\((\d+)\)/u.exec(schemaSource)?.[1]);

        expect(Number.isInteger(leaseSeconds)).toBe(true);
        expect(leaseSeconds).toBeGreaterThan(30);
        serviceTemplate.hasResourceProperties('AWS::CloudWatch::Alarm', {
            Namespace: FOOD_METRIC_NAMESPACE,
            MetricName: FOOD_METRIC.pendingAgeSeconds,
            Threshold: leaseSeconds + 300,
        });

        // ...and the threshold must actually clear one whole lease, which a flat 300 no longer did.
        const pendingAgeAlarms = Object.values(serviceTemplate.findResources('AWS::CloudWatch::Alarm')).filter(
            (alarm) => alarm.Properties?.MetricName === FOOD_METRIC.pendingAgeSeconds,
        );
        expect(pendingAgeAlarms).toHaveLength(1);
        expect(pendingAgeAlarms[0]?.Properties?.Threshold).toBeGreaterThan(leaseSeconds);

        // API error rate > 5% — a MathExpression over the TARGET-group 5xx (ADR-0003), no Namespace.
        serviceTemplate.hasResourceProperties('AWS::CloudWatch::Alarm', {
            Threshold: 5,
            Metrics: Match.arrayWith([Match.objectLike({ Expression: Match.stringLikeRegexp('errors / requests') })]),
        });
    });
});

/**
 * ADR-0055 point 7. A signature the search CDN refuses is CloudFront's own `403`: it never invokes the search
 * function, so that stack's error and throttle alarms stay green while every remote search food sends goes dark. Food
 * observes every search it makes (`src/sources/remote/remoteSearchEndings.ts`), so the alarm reads food's series.
 */
describe('the remote search unavailable-rate alarm', () => {
    /**
     * The one alarm on the remote search unavailable rate in a template.
     *
     * @param template - The template.
     * @returns Its properties.
     */
    function remoteSearchAlarm(template: Template): Record<string, unknown> {
        const alarms = Object.values(template.findResources('AWS::CloudWatch::Alarm')).filter((alarm) =>
            JSON.stringify(alarm.Properties?.Metrics ?? []).includes(FOOD_METRIC.remoteSearchUnavailableRate),
        );

        expect(alarms).toHaveLength(1);

        return alarms[0]?.Properties ?? {};
    }

    it('pages when more than half of a stage’s searches go dark for fifteen minutes', () => {
        expect(remoteSearchAlarm(serviceTemplate)).toMatchObject({
            Threshold: 50,
            ComparisonOperator: 'GreaterThanThreshold',
            EvaluationPeriods: 3,
            DatapointsToAlarm: 3,
            TreatMissingData: 'notBreaching',
            AlarmActions: [expect.anything()],
        });
    });

    it.each(['test', 'pr-91'])(
        'reads only its own stage’s series (%s), never the stages that share the namespace',
        (stage) => {
            const template = stage === 'test' ? serviceTemplate : synthFoodTemplate(stage, 'sandbox', true);
            const metrics = remoteSearchAlarm(template)['Metrics'] as readonly Record<string, unknown>[];
            const stats = metrics.flatMap((metric) =>
                metric['MetricStat'] === undefined ? [] : [metric['MetricStat']],
            );

            expect(stats).toEqual(
                expect.arrayContaining(
                    ['Average', 'SampleCount'].map((stat) =>
                        expect.objectContaining({
                            Stat: stat,
                            Period: 300,
                            Metric: {
                                Namespace: FOOD_METRIC_NAMESPACE,
                                MetricName: FOOD_METRIC.remoteSearchUnavailableRate,
                                Dimensions: [{ Name: 'Stage', Value: stage }],
                            },
                        }),
                    ),
                ),
            );
        },
    );

    it('does not judge a period with fewer than five searches, so one failure in a quiet period never pages', () => {
        const metrics = remoteSearchAlarm(serviceTemplate)['Metrics'] as readonly Record<string, unknown>[];
        const returned = metrics.filter((metric) => metric['ReturnData'] !== false);
        const ids = Object.fromEntries(
            metrics.flatMap((metric) => {
                const stat = (metric['MetricStat'] as { readonly Stat?: string } | undefined)?.Stat;

                return stat === undefined ? [] : [[stat, metric['Id']]];
            }),
        );

        expect(returned).toEqual([
            expect.objectContaining({
                Expression: `IF(${String(ids['SampleCount'])} >= 5, ${String(ids['Average'])}, 0)`,
            }),
        ]);
    });
});

// ── ADR-0007: per-stage Container Insights ───────────────────────────────────────────────────────
/**
 * REWRITTEN 2026-08-30. Previously asserted `enabled` for prod and for named non-prod stages; now asserts
 * `disabled` for EVERY stage.
 *
 * This is a behaviour change proving a new decision, not a weakened assertion. The 2026-08-27 amendment
 * left ~136 billable `ECS/ContainerInsights` series, and measurement on 2026-08-30 showed all of them were
 * the three prod clusters: an idle sandbox cluster published zero datapoints in 24h. The residual was
 * $40.80/month for metrics NOTHING reads — every ECS alarm and autoscaling policy uses the free `AWS/ECS`
 * namespace, the ALB alarms use `AWS/ApplicationELB`, the one dashboard references neither, and no code
 * queries `ECS/ContainerInsights`.
 *
 * Because that reason is stage-independent, `containerInsightsForStage` collapsed to the constant
 * `CONTAINER_INSIGHTS_TIER`. What these assertions still add over that constant's own suite is that the
 * value actually REACHES `ClusterSettings` on this stack's cluster — a synth-level fact a unit test on the
 * constant cannot observe, and the gap that let this stack drift before.
 */
describe('Container Insights is off on every cluster (ADR-0007, amended 2026-08-30)', () => {
    const insightsOf = (template: Template, value: string): void => {
        template.hasResourceProperties('AWS::ECS::Cluster', {
            ClusterSettings: Match.arrayWith([Match.objectLike({ Name: 'containerInsights', Value: value })]),
        });
    };

    it('disables Container Insights on the prod cluster — the $40.80/month this change reclaims', () => {
        insightsOf(synthFoodTemplate('prod', 'prod'), 'disabled');
    });

    it('disables Container Insights for an ephemeral pr-{N} cluster', () => {
        insightsOf(synthFoodTemplate('pr-7', 'sandbox'), 'disabled');
    });

    it('disables Container Insights for a named non-prod stage too, with no stage exempt', () => {
        insightsOf(synthFoodTemplate('sandbox', 'sandbox'), 'disabled');
    });
});

// ── ADR-0008: per-stage Fargate Spot ───────────────────────────────────────────────────────────
describe('Per-stage Fargate Spot (ADR-0008)', () => {
    const serviceStrategies = (template: Template): unknown[] =>
        Object.values(template.findResources('AWS::ECS::Service')).map(
            (resource: any) => resource.Properties.CapacityProviderStrategy,
        );

    // Owner ruling 2026-10-22 (ADR-0008, amended): the API a test run calls is on-demand, because a Spot interruption of
    // a single task is a minute of 503s (the pr-91 recipe API, 2026-10-22). The fetch worker stays on Spot: it is
    // idempotent and nothing waits on it.
    it('runs the non-prod (pr-7) API on on-demand FARGATE and the fetch worker on FARGATE_SPOT', () => {
        const template = synthFoodTemplate('pr-7', 'sandbox');

        const strategiesOf = (prefix: string): unknown[] =>
            Object.entries(template.findResources('AWS::ECS::Service'))
                .filter(([id]) => id.startsWith(prefix))
                .map(([, resource]) => (resource as any).Properties.CapacityProviderStrategy);

        expect(strategiesOf('FoodApiService')).toEqual([[{ CapacityProvider: 'FARGATE', Weight: 1 }]]);
        expect(strategiesOf('FoodFetchWorkerService')).toEqual([[{ CapacityProvider: 'FARGATE_SPOT', Weight: 1 }]]);
        template.hasResourceProperties('AWS::ECS::ClusterCapacityProviderAssociations', {
            CapacityProviders: Match.arrayWith(['FARGATE', 'FARGATE_SPOT']),
        });
    });

    it('runs the non-prod change-refresh RunTask on FARGATE_SPOT (no LaunchType on the rule target)', () => {
        const template = synthFoodTemplate('pr-7', 'sandbox');
        const rule = Object.values(template.findResources('AWS::Events::Rule')).find((resource: any) =>
            (resource.Properties.Targets ?? []).some((target: any) => target.EcsParameters),
        ) as any;
        const ecsParameters = rule.Properties.Targets.find((target: any) => target.EcsParameters).EcsParameters;

        expect(ecsParameters.CapacityProviderStrategy).toEqual([{ CapacityProvider: 'FARGATE_SPOT', Weight: 1 }]);
        expect(ecsParameters.LaunchType).toBeUndefined();
    });

    it('keeps prod on on-demand FARGATE — no Spot strategy, no capacity-provider association (no prod diff)', () => {
        const template = synthFoodTemplate('prod', 'prod');

        for (const strategy of serviceStrategies(template)) {
            expect(strategy).toBeUndefined();
        }

        for (const service of Object.values(template.findResources('AWS::ECS::Service'))) {
            expect((service as any).Properties.LaunchType).toBe('FARGATE');
        }

        template.resourceCountIs('AWS::ECS::ClusterCapacityProviderAssociations', 0);

        const rule = Object.values(template.findResources('AWS::Events::Rule')).find((resource: any) =>
            (resource.Properties.Targets ?? []).some((target: any) => target.EcsParameters),
        ) as any;
        const ecsParameters = rule.Properties.Targets.find((target: any) => target.EcsParameters).EcsParameters;

        expect(ecsParameters.LaunchType).toBe('FARGATE');
        expect(ecsParameters.CapacityProviderStrategy).toBeUndefined();
    });
});

// ── ADR-0006: base-stage imports + per-PR logical database ───────────────────────────────────────
describe('Base-stage platform imports (ADR-0006)', () => {
    it('for a base (prod) stage imports the prod platform and the shared kitchensink_food DB name', () => {
        const template = synthFoodTemplate('prod', 'prod');
        const json = JSON.stringify(template.toJSON());

        // Base stage rides its own platform, and the DB name is the imported FoodDatabaseName export.
        expect(json).toContain('kitchensink-data-prod:FoodDatabaseName');
        expect(json).toContain('kitchensink-network-prod:ServiceSecurityGroupId');
        expect(json).not.toContain('kitchensink_food_pr_');

        // Base food priority is unchanged — 200, the value already on the live prod listener.
        expect(BASE_LISTENER_PRIORITY.food).toBe(200);
        template.hasResourceProperties('AWS::ElasticLoadBalancingV2::ListenerRule', {
            Priority: BASE_LISTENER_PRIORITY.food,
            Conditions: Match.arrayWith([
                Match.objectLike({
                    Field: 'host-header',
                    // `arrayWith`, because prod's rule now ALSO carries the internal-origin host (U15).
                    // What this test owns is the bare `food` label; the exact pair is pinned below, in
                    // "the internal-origin host (prod only)".
                    HostHeaderConfig: Match.objectLike({ Values: Match.arrayWith(['food.example.com']) }),
                }),
            ]),
        });
    });

    it('for a per-PR stage imports the SANDBOX platform (baseStage), never a per-PR platform', () => {
        const template = synthFoodTemplate('pr-7', 'sandbox');
        const json = JSON.stringify(template.toJSON());

        expect(json).toContain('kitchensink-network-sandbox:ServiceSecurityGroupId');
        expect(json).toContain('kitchensink-data-sandbox:DatabaseResourceId');
        expect(json).toContain('kitchensink-alb-sandbox:SharedAlbHttpsListenerArn');
        expect(json).toContain('kitchensink-domain-sandbox:HostedZoneId');
        // Never references a per-PR platform stack (there is none).
        expect(json).not.toContain('kitchensink-data-pr-7');
        expect(json).not.toContain('kitchensink-network-pr-7');
    });

    it('gives a per-PR stage an isolated kitchensink_food_pr_7 logical DB (container + migration env)', () => {
        const template = synthFoodTemplate('pr-7', 'sandbox');
        const taskDefs = template.findResources('AWS::ECS::TaskDefinition');
        const containers = Object.values(taskDefs).flatMap(
            (resource: any) => resource.Properties.ContainerDefinitions as any[],
        );
        const dbNames = containers.flatMap((container) =>
            (container.Environment ?? [])
                .filter((entry: any) => entry.Name === 'DB_NAME')
                .map((entry: any) => entry.Value),
        );

        expect(dbNames.length).toBeGreaterThan(0);

        for (const value of dbNames) {
            expect(value).toBe('kitchensink_food_pr_7');
        }

        // The schema stack's two functions target the same database; `FoodSchemaStack.test.ts` asserts the
        // two templates agree.
    });

    it('allocates the per-PR stage a listener priority in the per-PR band with its own host rule', () => {
        const template = synthFoodTemplate('pr-7', 'sandbox');

        template.hasResourceProperties('AWS::ElasticLoadBalancingV2::ListenerRule', {
            Priority: FOOD_PER_PR_BAND.floor + 7,
            Conditions: Match.arrayWith([
                Match.objectLike({
                    Field: 'host-header',
                    // Dash form (single label) so the `*.commise.app` cert covers the preview host —
                    // `food.pr-7.*` (3 labels) would fail the TLS handshake (ADR-0006).
                    HostHeaderConfig: Match.objectLike({ Values: ['food-pr-7.example.com'] }),
                }),
            ]),
        });
    });
});

describe('foodServiceOriginForStage (the ONE definition the recipe deploy consumes — issue #120)', () => {
    it('composes the stage label with the apex into an https origin', () => {
        expect(foodServiceOriginForStage('prod', 'commise.app')).toBe('https://food.commise.app');
        expect(foodServiceOriginForStage('pr-73', 'commise.app')).toBe('https://food-pr-73.commise.app');
    });

    it('never emits a trailing slash (the food client strips one, but callers embed this verbatim)', () => {
        expect(foodServiceOriginForStage('pr-1', 'commise.app').endsWith('/')).toBe(false);
    });

    it('stays SINGLE-label under the apex for every non-prod stage (the wildcard-cert constraint)', () => {
        // `https://food.pr-7.commise.app` would match neither `*.commise.app` nor `*.sandbox.commise.app`
        // and would fail the TLS handshake — so recipe would be pointed at a host it can never reach.
        for (const stage of ['pr-7', 'pr-123', 'sandbox']) {
            const host = new URL(foodServiceOriginForStage(stage, 'commise.app')).hostname;

            expect(host.split('.')).toHaveLength(3);
        }
    });
});

describe('foodSubdomainForStage (ADR-0006 — cert-safe per-PR host)', () => {
    it('prod → food; every other stage → food-{stage} (dash form, covered by *.commise.app)', () => {
        expect(foodSubdomainForStage('prod')).toBe('food');
        expect(foodSubdomainForStage('pr-7')).toBe('food-pr-7');
        expect(foodSubdomainForStage('pr-123')).toBe('food-pr-123');
    });

    it('never emits a dot after the service label, for ANY stage', () => {
        // Mirrors the recipe assertion: a stage-qualified `food.{stage}` host is unrepresentable rather than
        // guarded, because the only separator this function writes is a dash. A 3-label host would also fail
        // the TLS handshake — no wildcard on the shared cert covers it.
        for (const stage of ['prod', 'sandbox', 'staging', 'pr-7', 'team-x']) {
            expect(foodSubdomainForStage(stage)).not.toMatch(/^food\./);
        }
    });
});

describe('foodDatabaseNameForStage', () => {
    it('returns the imported base name for a base (stage === baseStage) stage', () => {
        // PROD is the only reachable base stage for this service: `foodSubdomainForStage` refuses
        // `stage === baseStage` outside prod, because there is no persistent non-prod food instance. Asserting
        // `('sandbox', 'sandbox')` here would pin behaviour for a deploy shape that can no longer exist.
        expect(foodDatabaseNameForStage('prod', 'prod', '<imported-token>')).toBe('<imported-token>');
    });

    it('derives a sanitized per-PR database name from the stage', () => {
        expect(foodDatabaseNameForStage('pr-7', 'sandbox', 'x')).toBe('kitchensink_food_pr_7');
        expect(foodDatabaseNameForStage('pr-123', 'sandbox', 'x')).toBe('kitchensink_food_pr_123');
        expect(foodDatabaseNameForStage('team-feature-x', 'sandbox', 'x')).toBe('kitchensink_food_team_feature_x');
    });

    it('produces only valid lowercase pg identifiers', () => {
        expect(foodDatabaseNameForStage('PR-7', 'sandbox', 'x')).toMatch(/^kitchensink_food(_[a-z0-9_]+)?$/);
    });

    it('throws (rather than emitting an invalid name) when the stage sanitizes to an empty suffix', () => {
        // A misconfigured all-punctuation stage would otherwise yield `kitchensink_food_`, which fails
        // the migration runner's identifier pattern in a non-obvious way — fail loudly at synth instead.
        expect(() => foodDatabaseNameForStage('---', 'sandbox', 'x')).toThrow(/empty/);
    });
});

/**
 * This stack no longer OWNS a priority resolver — allocation lives once in `@radicle-co/infra-shared/alb`, whose
 * suite proves disjointness exhaustively across every reserved slot and the full PR range. What remains
 * testable HERE is the wiring: that this stack claims a rule in FOOD's band and not in another service's,
 * which is precisely the drift that fired when each service kept its own copy of the scheme.
 */
describe('the listener rule this stack claims on the shared listener', () => {
    it('lands in FOOD`s own per-PR band, strictly below the next service`s', () => {
        const template = synthFoodTemplate('pr-7', 'sandbox');
        const priorities = Object.values(template.findResources('AWS::ElasticLoadBalancingV2::ListenerRule')).map(
            (resource) => resource.Properties.Priority as number,
        );
        const recipeBand = ephemeralBandsForSlot(EPHEMERAL_SLOT_ORDER.indexOf('recipe')).perPr;

        expect(priorities).toHaveLength(1);
        expect(priorities[0]).toBe(FOOD_PER_PR_BAND.floor + 7);
        // ⛔ MUTATION GUARD: pass `service: 'recipe'` in the stack and this reds — the exact class of bug the
        // duplicated per-service resolvers produced (`Priority '10073' is currently in use`).
        expect(priorities[0]).toBeGreaterThanOrEqual(FOOD_PER_PR_BAND.floor);
        expect(priorities[0]).toBeLessThanOrEqual(FOOD_PER_PR_BAND.ceiling);
        expect(priorities[0]).toBeLessThan(recipeBand.floor);
    });
});

/**
 * ADR-0020 / plan U15 — the internal ORIGIN host this service answers on behind the CloudFront edge.
 *
 * U15 is deliberately ADDITIVE and changes nothing about how traffic reaches this service today: prod gains
 * a SECOND host on its existing rule and a matching A-record, while the public name keeps serving from the
 * ALB exactly as before. U17 is what removes the public host, one service at a time, once the distribution
 * owns the public record.
 *
 * Two failure modes are pinned here because neither is observable from a green synth:
 *
 *   - **a SECOND listener rule instead of a second condition** would need its own priority on a namespace
 *     shared across stacks (ADR-0003) and fail the prod deploy with `Priority 'N' is currently in use`; and
 *   - **a record that does not name the host the rule matches** resolves to nothing, which surfaces as a
 *     dead CloudFront origin in U16 rather than as a test failure here.
 */
describe('the internal-origin host (prod only, ADR-0020 / U15)', () => {
    const internalHost = 'food.internal.example.com';

    it('matches BOTH the public and the internal host on the SAME rule in prod', () => {
        const template = synthFoodTemplate('prod', 'prod');

        template.resourceCountIs('AWS::ElasticLoadBalancingV2::ListenerRule', 1);
        template.hasResourceProperties('AWS::ElasticLoadBalancingV2::ListenerRule', {
            Conditions: Match.arrayWith([
                Match.objectLike({
                    Field: 'host-header',
                    // Exact, and public FIRST: nothing has cut over, so the public name must still match.
                    HostHeaderConfig: Match.objectLike({ Values: ['food.example.com', internalHost] }),
                }),
            ]),
        });
    });

    it('keeps its live prod priority — an in-place condition update, never a rule replacement', () => {
        synthFoodTemplate('prod', 'prod').hasResourceProperties('AWS::ElasticLoadBalancingV2::ListenerRule', {
            Priority: BASE_LISTENER_PRIORITY.food,
        });
    });

    it('publishes the internal A-record at exactly the host the rule matches', () => {
        const template = synthFoodTemplate('prod', 'prod');

        // Two records in prod: the public name and the internal one. The trailing dot is CDK's FQDN form.
        template.resourceCountIs('AWS::Route53::RecordSet', 2);
        template.hasResourceProperties('AWS::Route53::RecordSet', {
            Type: 'A',
            Name: `${internalHost}.`,
        });
    });

    it('aliases the internal record to the SAME shared ALB as the public one', () => {
        // The internal name is a second door onto the same load balancer, not a new target. Comparing the
        // two alias targets catches an origin pointed at some other (or an unresolved) ALB import.
        const records = Object.values(
            synthFoodTemplate('prod', 'prod').findResources('AWS::Route53::RecordSet'),
        ) as Array<{ Properties: { Name: string; AliasTarget?: unknown } }>;
        const publicRecord = records.find((r) => r.Properties.Name === 'food.example.com.');
        const internalRecord = records.find((r) => r.Properties.Name === `${internalHost}.`);

        expect(publicRecord?.Properties.AliasTarget).toBeDefined();
        expect(internalRecord?.Properties.AliasTarget).toEqual(publicRecord?.Properties.AliasTarget);
    });

    it('creates nothing internal outside prod — no other stage has the *.internal certificate', () => {
        // KTD-7 scopes CloudFront to prod, and only prod's DomainStack mints `*.internal.{domain}`. A host
        // condition on any other stage would match a name that can never complete a TLS handshake.
        for (const [stage, baseStage] of [
            ['pr-7', 'sandbox'],
            ['sandbox', 'sandbox'],
        ]) {
            const template = synthFoodTemplate(stage as string, baseStage as string);

            template.resourceCountIs('AWS::Route53::RecordSet', 1);
            expect(JSON.stringify(template.toJSON())).not.toContain('.internal.');
        }
    });
});

/**
 * ⛔ THE ACCEPTANCE CRITERION for food's half of the U17 DNS cutover.
 *
 * U15 gave prod's listener rule a SECOND host (`food.internal.example.com`) while the public name kept
 * serving — a door added, with the old one still open. U17 closes the old one: `food.example.com` stops
 * being this stack's Route 53 record (EdgeStack publishes it, aliased to the distribution) and stops being
 * a host this rule answers on, so the only way in is through CloudFront.
 *
 * Both halves are asserted together in every test below, because getting one without the other is the
 * failure. Keeping the record while dropping the host condition leaves the public name resolving to an ALB
 * that answers it with ADR-0003's default 404. Dropping the record while keeping the condition leaves a
 * rule matching a name nothing resolves to — invisible until EdgeStack is also deployed, or forever if it
 * is not.
 */
describe('the U17 DNS cutover (prod only, ADR-0020)', () => {
    const internalHost = 'food.internal.example.com';
    const publicHost = 'food.example.com';

    /**
     * Synthesize prod with a given cut-over set, restoring the environment afterwards.
     *
     * @param cutOver - The `EDGE_CUTOVER_SERVICES` value, or `undefined` to leave it unset.
     * @returns The synthesized prod template.
     * @sideEffect Temporarily mutates `process.env`.
     */
    function synthProdWithCutover(cutOver: string | undefined): Template {
        const previous = process.env[EDGE_CUTOVER_SERVICES_ENV];

        if (cutOver === undefined) {
            delete process.env[EDGE_CUTOVER_SERVICES_ENV];
        } else {
            process.env[EDGE_CUTOVER_SERVICES_ENV] = cutOver;
        }

        try {
            return synthFoodTemplate('prod', 'prod');
        } finally {
            if (previous === undefined) {
                delete process.env[EDGE_CUTOVER_SERVICES_ENV];
            } else {
                process.env[EDGE_CUTOVER_SERVICES_ENV] = previous;
            }
        }
    }

    it('changes NOTHING when the cutover has not been declared — an unset variable is not a cutover', () => {
        // The default every existing deploy takes. It must be byte-identical to the U15 state: this stack
        // still owns the public record and still answers on both hosts.
        const template = synthProdWithCutover(undefined);

        template.resourceCountIs('AWS::Route53::RecordSet', 2);
        template.hasResourceProperties('AWS::Route53::RecordSet', { Type: 'A', Name: `${publicHost}.` });
        template.hasResourceProperties('AWS::ElasticLoadBalancingV2::ListenerRule', {
            Conditions: Match.arrayWith([
                Match.objectLike({ HostHeaderConfig: Match.objectLike({ Values: [publicHost, internalHost] }) }),
            ]),
        });
    });

    it('⛔ releases the public A-record once food has cut over, so EdgeStack can claim it', () => {
        // Route 53 refuses a duplicate record, so if this stack kept it the EdgeStack deploy would fail.
        // That is the LOUD failure; this assertion is what keeps it from being the silent one instead.
        const template = synthProdWithCutover('food');
        const names = Object.values(template.findResources('AWS::Route53::RecordSet')).map(
            (record) => (record as { Properties: { Name: string } }).Properties.Name,
        );

        expect(names).not.toContain(`${publicHost}.`);
        // The internal record STAYS — it is what the distribution origins at, and it is this stack's.
        expect(names).toContain(`${internalHost}.`);
        template.resourceCountIs('AWS::Route53::RecordSet', 1);
    });

    it('⛔ stops answering on the public host once food has cut over, leaving only the origin host', () => {
        // The lockdown's other half. CloudFront sends `Host: food.internal.example.com`
        // (ALL_VIEWER_EXCEPT_HOST_HEADER), so the public host on this rule serves nothing after the cutover
        // except a way around the edge for anyone who reaches the ALB directly.
        const template = synthProdWithCutover('food');

        template.resourceCountIs('AWS::ElasticLoadBalancingV2::ListenerRule', 1);
        template.hasResourceProperties('AWS::ElasticLoadBalancingV2::ListenerRule', {
            Conditions: Match.arrayWith([
                Match.objectLike({ HostHeaderConfig: Match.objectLike({ Values: [internalHost] }) }),
            ]),
        });

        // ⚠️ Asserted on the RULE, not on the template as a whole. An earlier version of this test swept
        // the whole template for the public host and failed — correctly. `food.example.com` still appears
        // in the service's published `serviceUrl`/SSM origin, and that is the POINT of the cutover rather
        // than a leftover: callers go on addressing the public name, which now resolves to CloudFront.
        // What must disappear is the ALB answering to it directly.
        const hostValues = Object.values(template.findResources('AWS::ElasticLoadBalancingV2::ListenerRule')).flatMap(
            (rule) =>
                (
                    rule as {
                        Properties: { Conditions?: readonly { HostHeaderConfig?: { Values?: string[] } }[] };
                    }
                ).Properties.Conditions?.flatMap((condition) => condition.HostHeaderConfig?.Values ?? []) ?? [],
        );

        expect(hostValues).toEqual([internalHost]);
    });

    it('keeps its OWN priority through the cutover — the rule is edited, never replaced', () => {
        // A rule that changed priority would collide with whatever holds the old one (ADR-0003), and the
        // deploy would fail with `Priority 'N' is currently in use`.
        synthProdWithCutover('food').hasResourceProperties('AWS::ElasticLoadBalancingV2::ListenerRule', {
            Priority: BASE_LISTENER_PRIORITY.food,
        });
    });

    it('is unmoved by ANOTHER service cutting over — U17 cuts one at a time', () => {
        // The sequencing guarantee. Identity going first must leave food exactly as it was, or the
        // "verify between each" step is verifying a system that already moved underneath it.
        const template = synthProdWithCutover('identity');

        template.resourceCountIs('AWS::Route53::RecordSet', 2);
        template.hasResourceProperties('AWS::Route53::RecordSet', { Type: 'A', Name: `${publicHost}.` });
        template.hasResourceProperties('AWS::ElasticLoadBalancingV2::ListenerRule', {
            Conditions: Match.arrayWith([
                Match.objectLike({ HostHeaderConfig: Match.objectLike({ Values: [publicHost, internalHost] }) }),
            ]),
        });
    });

    it('⛔ ignores the cut-over set entirely outside prod, where there is no distribution to cut over TO', () => {
        // The worst available outcome: a stray variable in a sandbox or per-PR deploy deleting the only
        // record that preview has. Non-prod must be inert no matter what the environment says.
        const previous = process.env[EDGE_CUTOVER_SERVICES_ENV];
        process.env[EDGE_CUTOVER_SERVICES_ENV] = 'food,recipe,identity';

        try {
            for (const [stage, baseStage] of [
                ['sandbox', 'sandbox'],
                ['pr-91', 'sandbox'],
            ]) {
                const template = synthFoodTemplate(stage as string, baseStage as string);

                template.resourceCountIs('AWS::Route53::RecordSet', 1);
                template.hasResourceProperties('AWS::ElasticLoadBalancingV2::ListenerRule', {
                    Conditions: Match.arrayWith([Match.objectLike({ Field: 'host-header' })]),
                });
            }
        } finally {
            if (previous === undefined) {
                delete process.env[EDGE_CUTOVER_SERVICES_ENV];
            } else {
                process.env[EDGE_CUTOVER_SERVICES_ENV] = previous;
            }
        }
    });
});

/**
 * ⛔ THE ACCEPTANCE CRITERION for the secret origin header, food's ALB side (plan U17, ADR-0020 trap 5).
 *
 * The prefix-list restriction on prod's ALB authorizes **CloudFront**, not **our** CloudFront:
 * `food.internal.example.com` is published in the PUBLIC zone, so anyone may point their own distribution at
 * it and reach this target group with the edge verifier out of the path. The header is the actual boundary.
 *
 * Three properties are pinned because each fails in a way a green synth cannot show:
 *
 *   - **an additional condition on the EXISTING rule, never a second rule** — priority is one namespace
 *     shared across independently-deployed stacks, so a second rule must claim one and the deploy dies with
 *     `Priority 'N' is currently in use` (ADR-0003);
 *   - **prod only** — sandbox and every per-PR preview have no distribution to send the header, and a rule
 *     demanding it there matches nothing and answers ADR-0003's default 404 to the entire preview; and
 *   - **≤ 5 conditions** — ALB's per-rule limit, which a third or fourth condition would silently approach.
 */
describe('the secret origin header condition (prod only, ADR-0020 / U17)', () => {
    it('⛔ requires the header on the SAME rule as the host condition, never a second rule', () => {
        const header = edgeOriginHeaderFor('prod');
        const template = synthFoodTemplate('prod', 'prod');

        expect(header).toBeDefined();
        template.resourceCountIs('AWS::ElasticLoadBalancingV2::ListenerRule', 1);
        template.hasResourceProperties('AWS::ElasticLoadBalancingV2::ListenerRule', {
            Conditions: Match.arrayWith([
                Match.objectLike({
                    Field: 'http-header',
                    HttpHeaderConfig: Match.objectLike({ HttpHeaderName: header!.headerName }),
                }),
            ]),
        });
    });

    it('⛔ matches a dynamic REFERENCE, never a literal — this repository is public', () => {
        const values = ruleHeaderConditionValues(synthFoodTemplate('prod', 'prod'));

        expect(values).toHaveLength(1);
        expect(values[0]).toMatch(/^\{\{resolve:secretsmanager:/u);
    });

    it('⛔ adds NO header condition on any other stage — nothing there sends it', () => {
        for (const [stage, baseStage] of [
            ['sandbox', 'sandbox'],
            ['pr-91', 'sandbox'],
            ['test', 'sandbox'],
        ]) {
            const template = synthFoodTemplate(stage as string, baseStage as string);

            expect(ruleHeaderConditionValues(template), `stage ${stage}`).toEqual([]);
            expect(JSON.stringify(template.toJSON()), `stage ${stage}`).not.toContain(EDGE_ORIGIN_HEADER_NAME);
        }
    });

    it('keeps its live prod priority — an in-place condition update, never a rule replacement', () => {
        synthFoodTemplate('prod', 'prod').hasResourceProperties('AWS::ElasticLoadBalancingV2::ListenerRule', {
            Priority: BASE_LISTENER_PRIORITY.food,
        });
    });

    it('stays within ALB’s five-condition ceiling', () => {
        const rules = Object.values(
            synthFoodTemplate('prod', 'prod').findResources('AWS::ElasticLoadBalancingV2::ListenerRule'),
        ) as Array<{ Properties: { Conditions?: readonly unknown[] } }>;

        for (const rule of rules) {
            expect(rule.Properties.Conditions ?? []).toHaveLength(2);
            expect((rule.Properties.Conditions ?? []).length).toBeLessThanOrEqual(5);
        }
    });

    it('survives the cutover — the header is the boundary AFTER the public host is dropped', () => {
        // The cutover removes the public host from the rule, leaving the origin host as the only match. If
        // the header condition went with it, the origin would be reachable by anyone who resolves the name.
        const previous = process.env[EDGE_CUTOVER_SERVICES_ENV];
        process.env[EDGE_CUTOVER_SERVICES_ENV] = 'food';

        try {
            expect(ruleHeaderConditionValues(synthFoodTemplate('prod', 'prod'))).toHaveLength(1);
        } finally {
            if (previous === undefined) {
                delete process.env[EDGE_CUTOVER_SERVICES_ENV];
            } else {
                process.env[EDGE_CUTOVER_SERVICES_ENV] = previous;
            }
        }
    });
});

/**
 * The message substrate's per-stage OWNERSHIP split (R1, plan U5).
 *
 * ⛔ The split is mechanical, not stylistic, and getting it backwards fails in two different silent ways.
 * A per-PR table added to the GLOBAL app would never be created at all — `bin/app.ts` tags that app
 * with its persistent TIER and sandbox-deploy never runs it with `stage=pr-{N}` — and if it somehow were, it
 * would carry the one tag ADR-0005's teardown uses to decide what NOT to delete, leaking a table per closed
 * pull request forever. A base-stage table created HERE would be a second table competing for the name the
 * global stack already owns.
 */
describe('the message substrate this stack owns (plan U5)', () => {
    it('creates its OWN table for a per-PR stage, so teardown reclaims it with the preview', () => {
        const template = synthFoodTemplate('pr-7', 'sandbox');

        template.resourceCountIs('AWS::DynamoDB::Table', 1);
        template.hasResourceProperties('AWS::DynamoDB::Table', {
            TableName: 'kitchensink-messages-pr-7',
            KeySchema: [
                { AttributeName: 'PK', KeyType: 'HASH' },
                { AttributeName: 'SK', KeyType: 'RANGE' },
            ],
            TimeToLiveSpecification: { AttributeName: 'ttl', Enabled: true },
            StreamSpecification: { StreamViewType: 'KEYS_ONLY' },
            BillingMode: 'PAY_PER_REQUEST',
        });
    });

    it('creates NO table for a base stage — the global MessageSubstrateStack owns that one', () => {
        synthFoodTemplate('prod', 'prod').resourceCountIs('AWS::DynamoDB::Table', 0);
    });

    it('resolves a base stage`s table from SSM, never a CFN import and never a hardcoded name', () => {
        // ⛔ SSM, not `Fn.importValue`: a per-PR substrate export IS deleted on PR close, and PR-close
        // deletes a PR's stacks in NO fixed order — so an importing stack holds the export hostage and
        // deadlocks the teardown, unattended, in CI (the ADR-0002 export-in-use failure that
        // RecipeServiceStack:230 already documents).
        const json = JSON.stringify(synthFoodTemplate('prod', 'prod').toJSON());

        expect(json).toContain('/kitchensink/prod/messaging/table-name');
        expect(json).not.toContain('kitchensink-messaging-prod:MessageTableName');
    });

    it('grants the worker PutItem and NOTHING else on the table', () => {
        // The producer half never reads what it wrote. A Query/Scan grant would be a permission with no
        // caller — and the surface an attacker inherits if the worker is compromised.
        const template = synthFoodTemplate('pr-7', 'sandbox');
        const policies = Object.values(template.findResources('AWS::IAM::Policy')) as Array<{
            Properties: { PolicyDocument: { Statement: Array<{ Sid?: string; Action?: unknown }> } };
        }>;
        const statements = policies
            .flatMap((p) => p.Properties.PolicyDocument.Statement)
            .filter((s) => s.Sid === 'FoodWorkerPublishesMessages');

        expect(statements).toHaveLength(1);
        expect(statements[0]?.Action).toEqual('dynamodb:PutItem');
    });
});

/**
 * The schema-before-traffic gate (ADR-0021 / the prod deploy-ordering hazard).
 *
 * ## What breaks without it
 *
 * `cdk deploy` returns only once the ECS service has STABILISED, so a pipeline that deploys and then
 * invokes the migration runner has already put the new image in front of live traffic for the whole
 * stabilisation window. Food's read path now joins `food_nutrient_view` (migration `0006`), so that window
 * is `relation "food_nutrient_view" does not exist` — a 500 on every nutrition read, and since prod is
 * fronted by CloudFront, a 500 that gets CACHED.
 *
 * ## Why the fix is IN the stack and not in the workflow
 *
 * The obvious repair — move the pipeline's migrate step above its `cdk deploy` — is WORSE than the hazard,
 * and silently so. `esbuild.mjs` copies `src/db/migrations/*.sql` into `dist-lambda/migrations/` at BUILD
 * time and that bundle ships WITH `cdk deploy`, so invoking first invokes the PREVIOUS deploy's Lambda with
 * the PREVIOUS migration set: exit 0, "nothing pending", nothing applied, and the new tasks still meet a
 * missing relation. The only place that can run the NEW migrations before the NEW tasks serve is inside the
 * deploy, between the Lambda's code update and the ECS service's rollout — which is what
 * `aws-cdk-lib/triggers` expresses and what these assertions pin.
 *
 * ## What each assertion is load-bearing for
 *
 * The trigger is tied to the function the PIPELINE invokes (the `FoodMigrationFunctionName` output), not to
 * "some Lambda": a second runner drifting from the one CI calls is exactly the class of defect
 * `serviceInfraWiringInvariants.test.ts` exists for. The ECS dependency is asserted over EVERY
 * `AWS::ECS::Service` the stack synthesizes rather than a named one, so a third Fargate service added later
 * is covered without anyone remembering this file. And the trigger's socket timeout is compared against the
 * runner's OWN timeout rather than a literal, because the default is two minutes and the runner is allowed
 * five — a full migration that outlives the socket fails a deploy that had already applied the schema.
 */
describe('the schema deploys and migrates AHEAD of the services, in its own stack', () => {
    /**
     * ⛔ WHAT REPLACED WHAT, so nobody restores the old shape by reflex.
     *
     * ADR-0022 put the schema apply inside THIS deploy, as an `aws-cdk-lib/triggers` Trigger every Fargate
     * service and DB-touching Lambda took a `DependsOn` on. It answered a real problem — `cdk deploy`
     * returns only once ECS has stabilised, so "deploy, then migrate" served the new image against the old
     * schema for the whole window, and for food that window is `relation food_nutrient_view does not exist`
     * on every nutrition read, cached by CloudFront in prod.
     *
     * It also made the schema a hostage of the application's release, and — because this runner CREATES a
     * per-PR logical database — made database creation a hostage of it too. The runner now owns
     * `kitchensink-food-schema-{stage}`, deployed and invoked by its own pipeline step ahead of this one.
     * Ordering did not weaken; it moved from a construct graph that cannot cross a stack boundary to a
     * pipeline position plus the manifest expectation the invoke carries.
     */
    it('⛔ the SERVICE stack carries no migration trigger and no runner export', () => {
        // A trigger left here would re-apply the schema from whatever bundle THIS stack happened to ship,
        // which is no longer the bundle the pipeline migrated with.
        const outputs = serviceTemplate.findOutputs('*') as Record<string, unknown>;

        expect(Object.keys(serviceTemplate.findResources('Custom::Trigger'))).toStrictEqual([]);
        expect(Object.keys(outputs).filter((name) => name.endsWith('MigrationFunctionName'))).toStrictEqual([]);
    });

    it('⛔ a per-PR service stack carries none either — that is where the DB is CREATED, not just migrated', () => {
        const template = synthFoodTemplate('pr-7', 'sandbox');

        expect(Object.keys(template.findResources('Custom::Trigger'))).toStrictEqual([]);
    });
});

// ── Rolling-deploy safety at desiredCount 1 ──────────────────────────────────────────────────────
/**
 * ADDED 2026-08-27 alongside the API task count dropping from 2 to 1.
 *
 * ECS derives the number of tasks it must keep running during a rolling deploy as
 * `floor(desiredCount * minimumHealthyPercent / 100)`. At two tasks and 50% that is 1 — one task always
 * serves. At ONE task and 50% it is **zero**, which permits ECS to stop the only task before its
 * replacement is running: the cost saving would have silently bought deploy downtime.
 *
 * 100 with `maximumPercent: 200` is start-new-then-stop-old, which is what the two-task service effectively
 * had. The worker is deliberately left at 0 — it is a queue drainer with no inbound traffic and FR-022's
 * single-drainer invariant actively wants the old task gone before the new one starts.
 */
describe('API rolling deploys keep a task serving (desiredCount 1)', () => {
    it('requires 100% healthy during a deploy, so ECS cannot stop the only task first', () => {
        const services = Object.values(synthFoodTemplate('prod', 'prod').findResources('AWS::ECS::Service'));
        const api = services.find((service: any) => JSON.stringify(service).includes('FoodApiTaskDefinition')) as any;

        expect(api.Properties.DeploymentConfiguration.MinimumHealthyPercent).toBe(100);
        expect(api.Properties.DeploymentConfiguration.MaximumPercent).toBe(200);
    });

    it('is not vacuous — the drainer worker deliberately keeps 0 (FR-022 single-drainer)', () => {
        const services = Object.values(synthFoodTemplate('prod', 'prod').findResources('AWS::ECS::Service'));
        const worker = services.find((service: any) =>
            JSON.stringify(service).includes('FoodWorkerTaskDefinition'),
        ) as any;

        expect(worker.Properties.DeploymentConfiguration.MinimumHealthyPercent).toBe(0);
    });
});

describe('⛔ the alarm feature flag (default OFF)', () => {
    it('creates NO alarm when the flag is off', () => {
        // Six alarms per open pull request: a retry-budget exhaustion detector, a tombstone counter, an
        // API 5xx error-rate expression, a queue-depth backpressure threshold, a pending-age freshness
        // threshold and a healthy-host detector — every one of them watching a catalog nobody is populating.
        //
        // ⚠️ The healthy-host alarm is gated with the rest ON PURPOSE, and the consequence is stated rather
        // than discovered: its `TreatMissingData: breaching` cannot distinguish "the service failed to
        // start" from "the service was deliberately scaled to zero", and ADR-0007's nightly sandbox shutdown
        // zeroes `desiredCount` from 00:00 to 09:00 ET. A stage that turns this flag on while the scheduler
        // is switching it off will page every night. Prod is not scheduled, so prod is not affected.
        synthFoodTemplate('pr-91', 'sandbox', false).resourceCountIs('AWS::CloudWatch::Alarm', 0);
    });

    it('creates all seven food alarms when the flag is on', () => {
        synthFoodTemplate('pr-91', 'sandbox', true).resourceCountIs('AWS::CloudWatch::Alarm', 7);
    });

    it('keeps the alarm topic AND the dashboard in both states', () => {
        // ⚠️ The dashboard is deliberately NOT gated by this change. The instruction was alarms, the
        // dashboard is a different line item ($3/month above the first three, not a free-tier alarm slot),
        // and it reads the same EMF metrics whether or not anything is alarming on them. It is called out
        // here rather than left silent so the next reader knows it was decided, not missed.
        for (const flag of [false, true]) {
            const template = synthFoodTemplate('pr-91', 'sandbox', flag);

            template.resourceCountIs('AWS::SNS::Topic', 1);
            template.resourceCountIs('AWS::CloudWatch::Dashboard', 1);
        }
    });
});

/**
 * ⛔ THE LOG DRAINS ARE CONDITIONAL, AND BOTH POSTURES ARE THE ASSERTION (ADR-0042).
 *
 * The forwarder's ARN used to arrive as `Fn.importValue`, which deadlocked these stacks against the one that
 * publishes the export — `WebhooksStack` imports the global app's `HandleSyncTopicArn`, and ADR-0035 deploys
 * each schema stack ahead of everything that reads its database, the webhooks stack included.
 * `kitchensink-identity-schema-sandbox` died in `UPDATE_ROLLBACK_IN_PROGRESS` on "No export named …
 * LogForwarderArn found". The ARN is now a CI-resolved input and the filters are skipped when it is absent.
 *
 * ⚠️ THE SOURCE TEXT CANNOT PROVE THIS. Wrapping a filter in an `if` leaves `new
 * logs.SubscriptionFilter(` exactly where it was, so `logDrainRegister.test.ts`'s repo-wide count answers the
 * same number either way — it asserts the SHAPE and the workflow wiring, and this asserts the BEHAVIOUR,
 * here because these stacks' `aws-cdk-lib` resolves only from this package's own install.
 *
 * ⚠️ The absent case is a SUPPORTED state, not a failure: a fresh account has no forwarder to point at.
 * Asserted so that "no filters" stays a deliberate posture rather than somewhere a later edit arrives.
 */
describe('the log drains are attached only when CI resolved a forwarder ARN', () => {
    const ARN = 'arn:aws:lambda:us-east-1:123456789012:function:kitchensink-log-forwarder-sandbox';

    it.each([
        ['known', 3, ARN],
        ['absent', 0, undefined],
    ])('⛔ FoodServiceStack: a %s ARN yields %i subscription filter(s)', (_posture, expected, arn) => {
        const template = Template.fromStack(
            new FoodServiceStack(testApp({ context: { ...VPC_LOOKUP_CONTEXT } }), 'FoodServiceStackDrain', {
                env: { account: '123456789012', region: 'us-east-1' },
                stage: 'sandbox',
                baseStage: 'sandbox',
                vpcId: 'vpc-12345678',
                domainName: 'example.com',
                imageTag: 'test',
                desiredCount: 1,
                workerDesiredCount: 1,
                alarmsEnabled: true,
                ...(arn === undefined ? {} : { logForwarderArn: arn }),
            }),
        );

        template.resourceCountIs('AWS::Logs::SubscriptionFilter', expected);
    });
});

/**
 * The auth shedder's trusted hop count (security review F8). `FoodAuthGuard` keys its per-source shed bucket on the
 * `X-Forwarded-For` entry this many from the right, so the value must match the proxies that actually append to it:
 * the ALB alone on a stage with no edge, CloudFront and the ALB on the stage whose listener rule demands the edge's
 * secret header. Too few and every caller shares a proxy's address. Too many and the key is an entry the client wrote.
 */
describe('FoodServiceStack — the trusted proxy hop count the auth shedder counts', () => {
    /** One synthesized container: its name and its plain environment. */
    interface SynthesizedContainer {
        readonly Name?: string;
        readonly Environment?: readonly { readonly Name: string; readonly Value: unknown }[];
    }

    /** The `FOOD_TRUSTED_PROXY_HOPS` value of every container in the template, keyed by container name. */
    function hopsByContainer(template: Template): ReadonlyMap<string, unknown> {
        const containers = Object.values(template.findResources('AWS::ECS::TaskDefinition')).flatMap(
            (resource): SynthesizedContainer[] => {
                const definitions: SynthesizedContainer[] = resource['Properties'].ContainerDefinitions;

                return definitions;
            },
        );

        return new Map(
            containers.flatMap((container) =>
                (container.Environment ?? [])
                    .filter((entry) => entry.Name === 'FOOD_TRUSTED_PROXY_HOPS')
                    .map((entry) => [container.Name ?? '', entry.Value] as const),
            ),
        );
    }

    it.each([
        ['prod', 'prod', '2'],
        ['sandbox', 'sandbox', '1'],
        ['pr-7', 'sandbox', '1'],
    ])('stage %s (base %s) runs the API with %s trusted hops', (stage, baseStage, hops) => {
        expect(hopsByContainer(synthFoodTemplate(stage, baseStage))).toEqual(new Map([['FoodApiContainer', hops]]));
    });

    // The worker and the refresh task serve no request and run no auth guard, so the value means nothing there.
    it('sets it on the API container only', () => {
        expect([...hopsByContainer(synthFoodTemplate('prod', 'prod')).keys()]).toEqual(['FoodApiContainer']);
    });
});

/**
 * ADR-0053 §6: one per-source override, `FOOD_SOURCE_LIMIT_OVERRIDES`, replaced the two source-agnostic variables.
 * The load-test context moved with it, and a deploy still passing the OLD context keys must fail at synth rather than
 * deploy a stage that silently runs at the declared limits the operator meant to lower.
 */
describe('FoodServiceStack — the per-source limit override (ADR-0053 §6)', () => {
    /** Synthesize with extra context. */
    function synthWithContext(context: Record<string, string>): Template {
        const app = testApp({ context: { ...VPC_LOOKUP_CONTEXT, ...context } });

        return Template.fromStack(
            new FoodServiceStack(app, 'Food-pr-7', {
                env: { account: '123456789012', region: 'us-east-1' },
                stage: 'pr-7',
                baseStage: 'sandbox',
                domainName: 'example.com',
                imageTag: 'test',
                desiredCount: 1,
                workerDesiredCount: 1,
                vpcId: 'vpc-12345678',
                alarmsEnabled: false,
            }),
        );
    }

    /** Each container's value for the setting, by container name. */
    function overridesByContainer(template: Template): Map<string, unknown> {
        const containers = Object.values(template.findResources('AWS::ECS::TaskDefinition')).flatMap(
            (resource): { Name?: string; Environment?: { Name: string; Value: unknown }[] }[] =>
                resource['Properties'].ContainerDefinitions,
        );

        return new Map(
            containers.flatMap((container) =>
                (container.Environment ?? [])
                    .filter((entry) => entry.Name === 'FOOD_SOURCE_LIMIT_OVERRIDES')
                    .map((entry) => [container.Name ?? '', entry.Value] as const),
            ),
        );
    }

    it('passes the override to every container that calls a source, verbatim', () => {
        const value = '{"usda":{"requests":15,"windowSeconds":60}}';
        const byContainer = overridesByContainer(synthWithContext({ foodSourceLimitOverrides: value }));

        expect(byContainer.size).toBeGreaterThanOrEqual(3);
        expect(new Set(byContainer.values())).toEqual(new Set([value]));
    });

    it('sets nothing on a normal deploy, so every source runs at its declared limit', () => {
        expect(overridesByContainer(synthWithContext({})).size).toBe(0);
    });

    it.each(['foodSourceRateLimitPerHour', 'foodSourceWindowSeconds'])(
        'refuses the retired %s context key at synth',
        (key) => {
            expect(() => synthWithContext({ [key]: '15' })).toThrow(/foodSourceLimitOverrides/u);
        },
    );
});

describe('the remote search service: the copy at food’s own stage, the key of its base stage (ADR-0055 points 3, 7 and 10)', () => {
    /** A container definition, as the template renders it. */
    interface RenderedContainer {
        readonly Name?: string;
        readonly Environment?: readonly { readonly Name: string; readonly Value: unknown }[];
        readonly Secrets?: readonly { readonly Name: string; readonly ValueFrom: unknown }[];
    }

    /**
     * Every container in a template, by name.
     *
     * @param template - The template.
     * @returns The containers.
     */
    function containersByName(template: Template): ReadonlyMap<string, RenderedContainer> {
        return new Map(
            Object.values(template.findResources('AWS::ECS::TaskDefinition'))
                .flatMap(
                    (resource) =>
                        (resource as { Properties: { ContainerDefinitions: RenderedContainer[] } }).Properties
                            .ContainerDefinitions,
                )
                .map((container) => [container.Name ?? '', container] as const),
        );
    }

    /**
     * The SSM parameter name a template value is resolved from at deploy.
     *
     * @param template - The template.
     * @param value - A rendered value: a `Ref` to a deploy-time parameter.
     * @returns The parameter's SSM name.
     */
    function ssmNameOf(template: Template, value: unknown): unknown {
        const parameters =
            (template.toJSON() as { Parameters?: Record<string, { Default?: unknown }> }).Parameters ?? {};
        const id = Object.keys(parameters).find(
            (candidate) => JSON.stringify(value) === JSON.stringify({ Ref: candidate }),
        );

        return id === undefined ? undefined : parameters[id]?.Default;
    }

    const REMOTE_SEARCH_VARIABLES = [
        'FOOD_REMOTE_REFERENCE_KEY',
        'REMOTE_SEARCH_KEY_PAIR_ID',
        'REMOTE_SEARCH_ORIGIN',
        'REMOTE_SEARCH_SIGNING_KEY',
    ];

    it.each([
        ['pr-91', 'sandbox'],
        ['prod', 'prod'],
    ] as const)(
        'at %s asks the search copy at its OWN stage, and signs with the %s key every copy there trusts',
        (stage, baseStage) => {
            const template = synthFoodTemplate(stage, baseStage);
            const api = containersByName(template).get('FoodApiContainer');
            const environment = new Map((api?.Environment ?? []).map((entry) => [entry.Name, entry.Value]));
            const secrets = new Map((api?.Secrets ?? []).map((entry) => [entry.Name, entry.ValueFrom]));

            expect(ssmNameOf(template, environment.get('REMOTE_SEARCH_ORIGIN'))).toBe(
                `/kitchensink/${stage}/remote-search/origin`,
            );
            expect(ssmNameOf(template, environment.get('REMOTE_SEARCH_KEY_PAIR_ID'))).toBe(
                `/kitchensink/${baseStage}/remote-search/key-pair-id`,
            );
            expect(ssmNameOf(template, secrets.get('REMOTE_SEARCH_SIGNING_KEY'))).toBe(
                `/kitchensink/${baseStage}/remote-search/signing-key-secret-arn`,
            );
        },
    );

    it.each([
        ['pr-91', 'sandbox'],
        ['prod', 'prod'],
    ] as const)('gives the API at %s the public-reader key set of %s, and no other container', (stage, baseStage) => {
        const template = synthFoodTemplate(stage, baseStage);
        const holders = [...containersByName(template)].flatMap(([name, container]) =>
            (container.Environment ?? [])
                .filter((entry) => entry.Name === 'FOOD_PUBLIC_READER_JWKS')
                .map((entry) => [name, ssmNameOf(template, entry.Value)]),
        );

        expect(holders).toStrictEqual([['FoodApiContainer', `/kitchensink/${baseStage}/public-reader/jwks`]]);
    });

    it('gives all four settings to the API container, and none to the worker or the change refresh', () => {
        const containers = containersByName(synthFoodTemplate('pr-91', 'sandbox'));
        const namesIn = (container: RenderedContainer | undefined): readonly string[] =>
            [...(container?.Environment ?? []), ...(container?.Secrets ?? [])]
                .map((entry) => entry.Name)
                .filter((name) => REMOTE_SEARCH_VARIABLES.includes(name));

        expect([...namesIn(containers.get('FoodApiContainer'))].sort()).toEqual(REMOTE_SEARCH_VARIABLES);
        expect(namesIn(containers.get('FoodWorkerContainer'))).toEqual([]);
        expect(namesIn(containers.get('FoodChangeRefreshContainer'))).toEqual([]);
    });

    it('injects the two keys as ECS secrets, never as plaintext environment', () => {
        const api = containersByName(synthFoodTemplate('pr-91', 'sandbox')).get('FoodApiContainer');

        expect((api?.Secrets ?? []).map((entry) => entry.Name)).toEqual(
            expect.arrayContaining(['REMOTE_SEARCH_SIGNING_KEY', 'FOOD_REMOTE_REFERENCE_KEY']),
        );

        for (const container of containersByName(synthFoodTemplate('pr-91', 'sandbox')).values()) {
            const plaintext = (container.Environment ?? []).map((entry) => entry.Name);

            expect(plaintext).not.toContain('REMOTE_SEARCH_SIGNING_KEY');
            expect(plaintext).not.toContain('FOOD_REMOTE_REFERENCE_KEY');
        }
    });

    it('generates its own reference key per stage: 32 random bytes as unpadded base64url, named by nobody', () => {
        const template = synthFoodTemplate('pr-91', 'sandbox');
        const api = containersByName(template).get('FoodApiContainer');
        const referenceKey = (api?.Secrets ?? []).find((entry) => entry.Name === 'FOOD_REMOTE_REFERENCE_KEY');
        const secrets = Object.entries(template.findResources('AWS::SecretsManager::Secret'));

        expect(secrets).toHaveLength(1);

        const [[secretId, secret] = ['', {}]] = secrets;
        const properties = (secret as { Properties: Record<string, unknown> }).Properties;

        expect(referenceKey?.ValueFrom).toEqual({ Ref: secretId });
        expect(properties).not.toHaveProperty('Name');
        expect(properties).not.toHaveProperty('SecretString');
        expect(properties['GenerateSecretString']).toEqual({
            ExcludeCharacters: '!"#$%&\'()*+,./:;<=>?@[\\]^`{|}~',
            IncludeSpace: false,
            PasswordLength: 43,
            RequireEachIncludedType: false,
        });
    });

    it('lets the task EXECUTION role read the two keys, and the task role neither', () => {
        const template = synthFoodTemplate('pr-91', 'sandbox');
        const policies = Object.values(template.findResources('AWS::IAM::Policy')) as {
            Properties: { Roles: unknown; PolicyDocument: { Statement: { Action: unknown; Resource: unknown }[] } };
        }[];
        const statementsOf = (roleIdPrefix: string): { Action: unknown; Resource: unknown }[] =>
            policies
                .filter((policy) => JSON.stringify(policy.Properties.Roles).includes(`"${roleIdPrefix}`))
                .flatMap((policy) => policy.Properties.PolicyDocument.Statement);
        const secretReads = (roleIdPrefix: string): string =>
            JSON.stringify(
                statementsOf(roleIdPrefix).filter((statement) =>
                    JSON.stringify(statement.Action).includes('secretsmanager:GetSecretValue'),
                ),
            );
        const referenceKeyId = Object.keys(template.findResources('AWS::SecretsManager::Secret'))[0] ?? '';
        const parameters =
            (template.toJSON() as { Parameters?: Record<string, { Default?: unknown }> }).Parameters ?? {};
        const signingKeyParameter =
            Object.keys(parameters).find(
                (id) => parameters[id]?.Default === '/kitchensink/sandbox/remote-search/signing-key-secret-arn',
            ) ?? '';

        expect(signingKeyParameter).not.toBe('');
        expect(secretReads('FoodTaskExecutionRole')).toContain(`"Ref":"${referenceKeyId}"`);
        expect(secretReads('FoodTaskExecutionRole')).toContain(`"Ref":"${signingKeyParameter}"`);
        expect(JSON.stringify(statementsOf('FoodApiTaskRole'))).not.toContain('secretsmanager:');
    });
});

/**
 * ADR-0060: a non-prod scheduled rule runs only while its stage is up. It synthesizes DISABLED and tagged with its
 * stage, and the sandbox scheduler's `sync` is the only thing that switches it on. An EVENT-PATTERN rule (the task
 * start-failure alarm feed) is untouched, and prod is untouched. Rules are discovered from the template, never listed.
 */
describe('FoodServiceStack — scheduled rules follow the sandbox (ADR-0060)', () => {
    function rules(template: Template): { scheduled: Record<string, unknown>[]; pattern: Record<string, unknown>[] } {
        const all = Object.values(template.findResources('AWS::Events::Rule')).map(
            (resource) => resource['Properties'] as Record<string, unknown>,
        );

        return {
            scheduled: all.filter((rule) => rule['ScheduleExpression'] !== undefined),
            pattern: all.filter((rule) => rule['ScheduleExpression'] === undefined),
        };
    }

    it.each(['sandbox', 'pr-7'])(
        'at %s every scheduled rule is DISABLED and tagged; event-pattern rules are not',
        (stage) => {
            const { scheduled, pattern } = rules(synthFoodTemplate(stage, 'sandbox'));

            expect(scheduled.length).toBeGreaterThan(0);

            for (const rule of scheduled) {
                expect(rule['State']).toBe('DISABLED');
                expect(rule['Tags']).toContainEqual({ Key: SCHEDULED_RULE_STAGE_TAG, Value: stage });
            }

            expect(pattern.length).toBeGreaterThan(0);

            for (const rule of pattern) {
                expect(rule['State']).not.toBe('DISABLED');
                expect(JSON.stringify(rule['Tags'] ?? [])).not.toContain(SCHEDULED_RULE_STAGE_TAG);
            }
        },
    );

    it('⛔ at prod every scheduled rule keeps running and carries no stage tag', () => {
        const { scheduled } = rules(synthFoodTemplate('prod', 'prod'));

        expect(scheduled.length).toBeGreaterThan(0);

        for (const rule of scheduled) {
            expect(rule['State']).toBe('ENABLED');
            expect(JSON.stringify(rule['Tags'] ?? [])).not.toContain(SCHEDULED_RULE_STAGE_TAG);
        }
    });
});

/**
 * ADR-0061: the midnight reclaim deletes this stack each night and Sandbox Up rebuilds it. The API, worker and
 * change-refresh groups used to keep the CDK default `RETAIN`, so each night left three groups behind. A preview's
 * groups are deleted with its stack; production's are kept.
 */
describe('the log groups are disposable outside production (ADR-0061)', () => {
    const policiesFor = (stage: string, baseStage: string): readonly unknown[] => {
        const groups = Object.values(synthFoodTemplate(stage, baseStage).findResources('AWS::Logs::LogGroup'));

        expect(groups).toHaveLength(3);

        return groups.flatMap((group) => [group['DeletionPolicy'], group['UpdateReplacePolicy']]);
    };

    it('deletes all three groups with a pr-N stack', () => {
        expect(new Set(policiesFor('pr-1', 'sandbox'))).toEqual(new Set(['Delete']));
    });

    it('⛔ keeps all three groups in production', () => {
        expect(new Set(policiesFor('prod', 'prod'))).toEqual(new Set(['Retain']));
    });
});

/**
 * ADR-0061: the reclaim role may delete an ECS service only if it is tagged `Environment=pr-*`
 * (`ecs:DeleteService` is irreversible), so every service this stack builds must carry the App-level tag that
 * `bin/app.ts` adds. A service that lost it would stop being reclaimable, and the nightly delete would fail with
 * AccessDenied; a cluster that lost it would stop being found by the planner at all.
 */
describe('every ECS service and cluster carries the per-PR Environment tag (ADR-0061)', () => {
    function taggedResources(type: string): readonly (readonly { Key: string; Value: unknown }[] | undefined)[] {
        const app = testApp({ context: { ...VPC_LOOKUP_CONTEXT } });
        const stack = new FoodServiceStack(app, 'Food-pr-1', {
            env: { account: '123456789012', region: 'us-east-1' },
            stage: 'pr-1',
            baseStage: 'sandbox',
            domainName: 'example.com',
            imageTag: 'test',
            desiredCount: 1,
            workerDesiredCount: 1,
            vpcId: 'vpc-12345678',
            alarmsEnabled: true,
        });

        // Exactly what `bin/app.ts` does for a `pr-` stage.
        Tags.of(app).add('Environment', 'pr-1-sandbox');

        const resources = Object.values(Template.fromStack(stack).findResources(type));

        expect(resources.length, `the stack declares no ${type}`).toBeGreaterThan(0);

        return resources.map((resource) => resource['Properties']?.['Tags']);
    }

    it.each(['AWS::ECS::Service', 'AWS::ECS::Cluster'])('%s', (type) => {
        for (const tags of taggedResources(type)) {
            expect(tags).toContainEqual({ Key: 'Environment', Value: 'pr-1-sandbox' });
        }
    });
});

/**
 * ADR-0061: the midnight reclaim deletes every `pr-N` stack and Sandbox Up rebuilds it, so a preview must be fully
 * disposable. Two things break that and neither shows in a unit test of the resource itself: a resource that survives
 * the delete (`DeletionPolicy: Retain`, or a snapshot) fails the rebuild with `AlreadyExists` when it is named and leaks
 * when it is not; and a custom resource runs Lambda code on delete that can wedge the stack, which the reclaim cannot
 * unwedge. Neither is true of any per-PR stack today, and this holds it so.
 *
 * @param template - A synthesized stack.
 * @returns One line per offending resource. Pure over the template.
 */
function undisposableResources(template: Template): readonly string[] {
    const resources = template.toJSON()['Resources'] as Record<string, { Type: string; DeletionPolicy?: string }>;

    return Object.entries(resources).flatMap(([id, resource]) => [
        ...(['Retain', 'RetainExceptOnCreate', 'Snapshot'].includes(resource.DeletionPolicy ?? '')
            ? [`${id}: DeletionPolicy ${resource.DeletionPolicy ?? ''}`]
            : []),
        ...(resource.Type.startsWith('Custom::') || resource.Type === 'AWS::CloudFormation::CustomResource'
            ? [`${id}: ${resource.Type}`]
            : []),
    ]);
}

describe('every resource is deleted with its stack at pr-1 (ADR-0061)', () => {
    it.each<[string, () => Template]>([['FoodServiceStack', () => synthFoodTemplate('pr-1', 'sandbox')]])(
        '%s at pr-1: no retained resource and no custom resource',
        (_stack, synth) => {
            const template = synth();

            // Not vacuous: a stack with no resources would pass.
            expect(Object.keys(template.toJSON()['Resources'] as object).length).toBeGreaterThan(3);
            expect(undisposableResources(template)).toEqual([]);
        },
    );

    it('is not vacuous: the SAME stack at prod keeps its log groups, and the check sees it', () => {
        expect(undisposableResources(synthFoodTemplate('prod', 'prod')).join(' ')).toContain('DeletionPolicy Retain');
    });
});

/**
 * ADR-0062: this stack's alarm topic delivers to the stage's alarm relay, and each alarm's OK goes where its ALARM goes.
 *
 * ⛔ The relay is IMPORTED by name (`kitchensink-alarm-relay-{prod|sandbox}:AlarmRelayFunctionArn`), one per BASE stage,
 * so a `pr-{N}` preview alarms through the sandbox relay. The import is asserted against the synthesized template
 * because nothing fails at deploy if it is wrong until the export is missing; and the invoke permission is asserted to be
 * scoped to THIS topic, because one with no `SourceArn` lets any topic in the account invoke the relay.
 */
describe('the alarm relay (ADR-0062)', () => {
    const relayImport = (base: string): unknown => ({
        'Fn::ImportValue': `kitchensink-alarm-relay-${base}:AlarmRelayFunctionArn`,
    });

    it.each([
        ['prod', 'prod'],
        ['pr-91', 'sandbox'],
    ])('subscribes the %s relay to the alarm topic, with a permission scoped to that topic', (stage, base) => {
        const template = synthFoodTemplate(stage, stage === 'prod' ? 'prod' : 'sandbox', true);
        const topics = Object.keys(template.findResources('AWS::SNS::Topic'));

        expect(topics).toHaveLength(1);
        template.hasResourceProperties('AWS::SNS::Subscription', {
            Protocol: 'lambda',
            Endpoint: relayImport(base),
            TopicArn: { Ref: topics[0] },
        });
        template.hasResourceProperties('AWS::Lambda::Permission', {
            Action: 'lambda:InvokeFunction',
            FunctionName: relayImport(base),
            Principal: 'sns.amazonaws.com',
            SourceArn: { Ref: topics[0] },
        });
    });

    it('sends every alarm’s OK where its ALARM goes', () => {
        const alarms = Object.values(synthFoodTemplate('prod', 'prod', true).findResources('AWS::CloudWatch::Alarm'));

        expect(alarms.length).toBeGreaterThan(0);

        for (const alarm of alarms) {
            expect(alarm.Properties.AlarmActions, String(alarm.Properties.AlarmName)).toBeDefined();
            expect(alarm.Properties.OKActions, String(alarm.Properties.AlarmName)).toEqual(
                alarm.Properties.AlarmActions,
            );
        }
    });

    it('delivers nothing to the relay when the stage’s alarms are off', () => {
        const template = synthFoodTemplate('prod', 'prod', false);

        expect(template.findResources('AWS::SNS::Subscription', { Properties: { Protocol: 'lambda' } })).toEqual({});
        expect(
            template.findResources('AWS::Lambda::Permission', { Properties: { Principal: 'sns.amazonaws.com' } }),
        ).toEqual({});
    });
});
