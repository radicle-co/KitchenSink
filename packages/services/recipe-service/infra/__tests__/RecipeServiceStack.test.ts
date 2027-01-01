import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { App, Tags, type AppProps } from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
    BASE_LISTENER_PRIORITY,
    EDGE_CUTOVER_SERVICES_ENV,
    EDGE_ORIGIN_HEADER_NAME,
    EPHEMERAL_SLOT_ORDER,
    edgeOriginHeaderFor,
    ephemeralBandsForSlot,
} from '@radicle-co/infra-shared/alb';
import { recipeDatabaseNameParameter } from '@radicle-co/infra-shared/database';
import { recipeQueueArn, recipeQueueUrl } from '@kitchensink/recipe-core/queue-names';
import {
    SOURCE_CORRECTED_METRIC,
    SOURCE_EVENT_NAMESPACE,
    SOURCE_HOLD_CLEARED_DAILY_THRESHOLD,
    SOURCE_HOLD_CLEARED_METRIC,
} from '@kitchensink/recipe-core/source-event-names';
import {
    FINGERPRINT_CHECK_FAILED_METRIC,
    PUBLIC_VERSION_NAMESPACE,
} from '@kitchensink/recipe-core/public-version/event-names';
import { METRIC_STAGE_DIMENSION } from '@kitchensink/metric-dimensions';
import { recipeDatabaseNameForStage } from '@kitchensink/recipe-core/database-name';
import { fingerprintKeyringSecretName } from '@kitchensink/recipe-core/public-version/fingerprint-keyring-name';

import { RecipeSchemaStack } from '../lib/RecipeSchemaStack.js';
import {
    recipeSubdomainForStage,
    RecipeServiceStack,
    testPrincipalContainmentEnvironment,
} from '../lib/RecipeServiceStack.js';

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

/** Recipe's own per-PR band, read from the allocation authority rather than restated as a literal. */
const RECIPE_PER_PR_BAND = ephemeralBandsForSlot(EPHEMERAL_SLOT_ORDER.indexOf('recipe')).perPr;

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

// Pre-seed the VPC lookup so `Vpc.fromLookup` resolves to a dummy VPC during synth instead of an AWS call.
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

/** The recipe SCHEMA stack — the runner alone, deployed and migrated ahead of everything that reads it. */
function synthSchemaTemplate(stage: string, baseStage: string): Template {
    const app = testApp({ context: { ...VPC_LOOKUP_CONTEXT } });
    const stack = new RecipeSchemaStack(app, `RecipeSchema-${stage}`, {
        env: { account: '123456789012', region: 'us-east-1' },
        stage,
        baseStage,
        vpcId: 'vpc-12345678',
    });

    return Template.fromStack(stack);
}

function synthTemplate(
    stage: string,
    baseStage: string,
    foodServiceUrl?: string,
    alarms: { readonly alarmsEnabled: boolean; readonly alertEmail?: string } = { alarmsEnabled: false },
): Template {
    const app = testApp({ context: { ...VPC_LOOKUP_CONTEXT } });
    const stack = new RecipeServiceStack(app, `Recipe-${stage}`, {
        env: { account: '123456789012', region: 'us-east-1' },
        stage,
        baseStage,
        domainName: 'example.com',
        imageTag: 'test',
        desiredCount: 1,
        vpcId: 'vpc-12345678',
        foodServiceUrl: foodServiceUrl ?? `https://food-${stage}.example.com`,
        ...alarms,
    });

    return Template.fromStack(stack);
}

/**
 * This stack no longer OWNS a priority resolver. It used to, and that copy is what drifted: its docstring
 * described FOOD's bands, so following the prose put `recipe-pr-{N}` on `food-pr-{N}`. Allocation now lives
 * once in `@radicle-co/infra-shared/alb`, whose suite proves disjointness exhaustively; what belongs here is the
 * wiring — that this stack claims a rule in RECIPE's band, and prod's fixed 300 has not moved.
 */
describe('the listener rule this stack claims on the shared listener', () => {
    it('keeps prod on the fixed 300 already deployed on the live listener', () => {
        expect(BASE_LISTENER_PRIORITY.recipe).toBe(300);

        synthTemplate('prod', 'prod').hasResourceProperties('AWS::ElasticLoadBalancingV2::ListenerRule', {
            Priority: 300,
        });
    });

    it('lands a per-PR preview in RECIPE`s own band, never in food`s', () => {
        const priorities = Object.values(
            synthTemplate('pr-73', 'sandbox').findResources('AWS::ElasticLoadBalancingV2::ListenerRule'),
        ).map((resource) => resource.Properties.Priority as number);
        const foodBand = ephemeralBandsForSlot(EPHEMERAL_SLOT_ORDER.indexOf('food')).perPr;

        expect(priorities).toHaveLength(1);
        expect(priorities[0]).toBe(RECIPE_PER_PR_BAND.floor + 73);
        // ⛔ MUTATION GUARD: pass `service: 'food'` in the stack and this reds — literally the historical bug.
        expect(priorities[0]).toBeGreaterThan(foodBand.ceiling);
    });
});

describe('recipeSubdomainForStage', () => {
    /**
     * Total by construction. The recipe service is deployed at exactly two kinds of stage — the one
     * persistent PRODUCTION deploy and an ephemeral per-PR preview — so there is no third form for this
     * helper to express, and it takes no `baseStage` to compare against.
     *
     * The dash form is load-bearing: the shared ALB cert covers only single-label wildcards, so a 3-label
     * host fails the TLS handshake. Deploy-stage validity is asserted in `infra/bin/app.ts`, not here.
     */
    it('prod → recipe; every other stage → recipe-{stage} (dash form, covered by *.commise.app)', () => {
        expect(recipeSubdomainForStage('prod')).toBe('recipe');
        expect(recipeSubdomainForStage('pr-73')).toBe('recipe-pr-73');
        expect(recipeSubdomainForStage('team-feature-x')).toBe('recipe-team-feature-x');
    });

    it('never emits a dot after the service label, for ANY stage', () => {
        // The one shape the scheme must never produce: a stage-qualified `recipe.{stage}` host. It is not
        // guarded against — it is unrepresentable, since the only separator this function writes is a dash.
        for (const stage of ['prod', 'sandbox', 'staging', 'pr-1', 'pr-73', 'team-x', 'a.b']) {
            expect(recipeSubdomainForStage(stage)).not.toMatch(/^recipe\./);
        }
    });
});

describe('recipe database name (ADR-0006)', () => {
    /**
     * The RULE itself now lives in `@kitchensink/recipe-core` and is unit-tested there — it had to move so
     * `RecipeWorkersStack` could consume the same authority (#119: the workers previously defaulted to the
     * SHARED database while this stack used the per-PR one). What belongs HERE is the assertion that this
     * stack's synthesized configuration is the rule's output; the cross-stack agreement is pinned by
     * `recipeDatabaseNameParity.test.ts`.
     */
    it('lands the derived per-PR database on the API task definition AND the migration runner', () => {
        const template = synthTemplate('pr-73', 'sandbox');
        const expected = recipeDatabaseNameForStage('pr-73', 'sandbox', 'kitchensink_recipes');

        expect(expected).toBe('kitchensink_recipes_pr_73');

        // ⛔ THE API READS, THE SCHEMA STACK DERIVES. This container's `DB_NAME` is no longer a synth-time
        // literal: `RecipeSchemaStack` creates the database, publishes the name it used to SSM, and this
        // stack resolves that parameter at deploy time — which is what makes agreement structural rather
        // than two derivations that happen to match. So the assertion resolves the `Ref` back to the
        // parameter path and checks it is THIS stage's, while the producer below is still checked against
        // the literal name, because it is the one place the name is actually decided.
        const json = template.toJSON() as {
            Parameters?: Record<string, { Default?: string }>;
            Resources: Record<string, { Type: string; Properties?: Record<string, unknown> }>;
        };
        const containers = Object.values(json.Resources)
            .filter((resource) => resource.Type === 'AWS::ECS::TaskDefinition')
            .flatMap(
                (resource) =>
                    (resource.Properties?.['ContainerDefinitions'] ?? []) as {
                        Environment?: { Name: string; Value: unknown }[];
                    }[],
            );
        const dbName = containers
            .flatMap((container) => container.Environment ?? [])
            .find((entry) => entry.Name === 'DB_NAME')?.Value;
        const referenced = (dbName as { Ref?: string } | undefined)?.Ref;

        expect(referenced, 'DB_NAME should resolve an SSM parameter, not a literal').toBeDefined();
        expect(json.Parameters?.[referenced ?? '']?.Default).toBe(recipeDatabaseNameParameter('pr-73'));
        // ⛔ The migration runner must target the SAME database, or a preview's schema is applied to the
        // wrong one — the failure mode ADR-0006 exists to prevent. It now lives in a DIFFERENT stack, which
        // is exactly the seam where the two names could drift, so this asserts across both templates. Both
        // resolve it through `recipeDatabaseNameForStage`, never by re-spelling it.
        synthSchemaTemplate('pr-73', 'sandbox').hasResourceProperties('AWS::Lambda::Function', {
            Environment: Match.objectLike({ Variables: Match.objectLike({ DB_NAME: expected }) }),
        });
    });
});

describe('the API container starts with Sentry loaded first (U22a step 2)', () => {
    /**
     * ⛔ THE STACK'S `command` OVERRIDES THE IMAGE'S `CMD`, AND THAT IS WHY THIS ASSERTION EXISTS ON THE
     * TEMPLATE RATHER THAN ON THE DOCKERFILE. The Dockerfile has carried
     * `CMD ["node", "--import", "./dist/src/instrument.js", "dist/src/main.js"]` since U17, under a comment
     * explaining that `@sentry/nestjs` patches modules AS THEY LOAD so anything imported before
     * `instrument.js` is never instrumented. The stack then set `command: ['node', 'dist/src/main.js']`,
     * which discarded it — so `Sentry.init` had never run in the deployed API, in prod or in any sandbox.
     * U17's `Sentry.captureException` in `ApiExceptionFilter` was a no-op the whole time, and nothing failed:
     * the template synthesized, the task started and the health check passed. An absence of telemetry looks
     * exactly like a quiet service.
     *
     * The repo-wide half of this — every service, including ones that do not exist yet — is W6 in
     * `serviceInfraWiringInvariants.test.ts`, which reads the AST and also checks the `CMD` of any service
     * whose stack sets no command at all. This case pins the SYNTHESIZED value for this stack, because that
     * is the artifact CloudFormation acts on.
     */
    it('preloads the instrument bundle in the synthesized container command', () => {
        synthTemplate('pr-73', 'sandbox').hasResourceProperties('AWS::ECS::TaskDefinition', {
            ContainerDefinitions: Match.arrayWith([
                Match.objectLike({
                    Command: ['node', '--import', './dist/src/instrument.js', 'dist/src/main.js'],
                }),
            ]),
        });
    });
});

describe('TEST_PRINCIPAL_CONTAINMENT per stage (ADR-0040, owner ruling 2026-09-13)', () => {
    /** The value the service container is given, or `undefined` when the stack does not set it. */
    function containmentOf(template: Template): unknown {
        const json = template.toJSON() as {
            Resources: Record<string, { Type: string; Properties?: Record<string, unknown> }>;
        };

        return Object.values(json.Resources)
            .filter((resource) => resource.Type === 'AWS::ECS::TaskDefinition')
            .flatMap(
                (resource) =>
                    (resource.Properties?.['ContainerDefinitions'] ?? []) as {
                        Environment?: { Name: string; Value: unknown }[];
                    }[],
            )
            .flatMap((container) => container.Environment ?? [])
            .find((entry) => entry.Name === 'TEST_PRINCIPAL_CONTAINMENT')?.Value;
    }

    it('⛔ leaves PROD unset, so the service parses the fail-closed default `enforce` — never `off`', () => {
        expect(containmentOf(synthTemplate('prod', 'prod'))).toBeUndefined();
    });

    it('turns containment OFF on the shared sandbox, where every row is non-production', () => {
        expect(containmentOf(synthTemplate('sandbox', 'sandbox'))).toBe('off');
    });

    it('turns containment OFF on a pr-{N} preview', () => {
        expect(containmentOf(synthTemplate('pr-73', 'sandbox'))).toBe('off');
    });

    it.each(['prod', 'dev', 'test', 'local', 'staging', 'pr-73-food', 'sandbox-2', 'pr-'])(
        '⛔ is an ALLOWLIST — `%s` is not switched off, so a stage named later cannot opt out by its spelling',
        (stage) => {
            expect(testPrincipalContainmentEnvironment(stage)).toEqual({});
        },
    );
});

describe('Shared ALB topology (no per-service ALB)', () => {
    let template: Template;

    beforeAll(() => {
        template = synthTemplate('pr-73', 'sandbox');
    });

    it('does NOT create its own load balancer (uses the shared per-stage ALB)', () => {
        template.resourceCountIs('AWS::ElasticLoadBalancingV2::LoadBalancer', 0);
    });

    it('attaches exactly one host-based listener rule at the per-PR priority', () => {
        template.resourceCountIs('AWS::ElasticLoadBalancingV2::ListenerRule', 1);
        template.hasResourceProperties('AWS::ElasticLoadBalancingV2::ListenerRule', {
            Priority: RECIPE_PER_PR_BAND.floor + 73,
            Conditions: Match.arrayWith([
                Match.objectLike({ Field: 'host-header', HostHeaderConfig: { Values: ['recipe-pr-73.example.com'] } }),
            ]),
        });
    });

    it('creates exactly one target group and one A-record', () => {
        template.resourceCountIs('AWS::ElasticLoadBalancingV2::TargetGroup', 1);
        template.resourceCountIs('AWS::Route53::RecordSet', 1);
    });

    // ADR-0011: every VERSIONED endpoint moved under the canonical `/api/{version}/` prefix, but `/health`
    // deliberately did NOT — this target group's health check dials it at the ORIGIN ROOT, and so do the
    // prod/sandbox deploy smoke steps. Nothing in CDK pinned that path before, so a well-meaning "move
    // /health under /api for consistency" would have synthesized a health check against a route the service
    // no longer serves: every task would fail its check, the target group would drain to zero healthy hosts,
    // and the deploy would roll back with no test having objected. This assertion is that objection.
    it('health-checks the UNPREFIXED /health at the origin root (ADR-0011)', () => {
        template.hasResourceProperties('AWS::ElasticLoadBalancingV2::TargetGroup', {
            HealthCheckPath: '/health',
            Matcher: { HttpCode: '200' },
        });
    });

    it('provisions exactly one ECS API service (recipe workers are a separate package)', () => {
        template.resourceCountIs('AWS::ECS::Service', 1);
    });

    it('runs the Fargate service in PUBLIC subnets with assignPublicIp ENABLED (ADR-0004, off the NAT)', () => {
        const services = template.findResources('AWS::ECS::Service');
        const config = Object.values(services)[0]?.Properties?.NetworkConfiguration?.AwsvpcConfiguration;
        expect(config?.AssignPublicIp).toBe('ENABLED');
        expect(config?.Subnets).toEqual(['subnet-public-1']);
    });

    it('non-prod wires the azp PATTERN + preview mode (not the exact-match list)', () => {
        const taskDefs = template.findResources('AWS::ECS::TaskDefinition');
        const envAll = Object.values(taskDefs).flatMap((t) =>
            (t.Properties?.ContainerDefinitions ?? []).flatMap((c: { Environment?: { Name: string }[] }) =>
                (c.Environment ?? []).map((e) => e.Name),
            ),
        );
        expect(envAll).toContain('CLERK_AZP_PATTERN');
        expect(envAll).toContain('CLERK_AZP_PREVIEW_MODE');
        expect(envAll).not.toContain('CLERK_AUTHORIZED_PARTIES');
        // Pattern mode rejects azp-less native (@clerk/expo) tokens unless the admission gate is on; the
        // mobile app calls the recipe service directly, so non-prod admits `client_type: 'native'`.
        expect(envAll).toContain('CLERK_ADMIT_NATIVE_CLIENT');
    });

    // ⚠️ THIS ASSERTION DID NOT EXIST, which is why nothing failed when prod lacked the gate —
    // the native gate is STAGE-INDEPENDENT since @clerk/backend 3.x (2026-09-02).
    // It used to be non-prod only, justified by "prod runs list mode, which skips the azp check on absent
    // azp" — true of 1.34, FALSE of 3.16.12, whose `assertAuthorizedPartiesClaim` throws on an absent `azp`
    // whenever a party list is configured (read from the installed source; measured against a live device
    // token). Without the flag, prod would 401 every azp-less @clerk/expo token. Admission still requires
    // the POSITIVE `client_type: 'native'` claim, never azp-absence alone, so this widens nothing else.
    it('PROD also carries the native admission gate — list mode needs it since @clerk/backend 3.x', () => {
        const template = synthTemplate('prod', 'prod');
        const envAll = Object.values(template.findResources('AWS::ECS::TaskDefinition')).flatMap((t) =>
            (
                (t as { Properties?: { ContainerDefinitions?: { Environment?: { Name: string }[] }[] } }).Properties
                    ?.ContainerDefinitions ?? []
            ).flatMap((c) => (c.Environment ?? []).map((e) => e.Name)),
        );

        expect(envAll).toContain('CLERK_AUTHORIZED_PARTIES');
        expect(envAll).toContain('CLERK_ADMIT_NATIVE_CLIENT');
    });

    it.each(['prod', 'sandbox', 'pr-91'])(
        '⛔ NEVER ships RECIPE_DEV_AUTH_USER_ID on a deployed stage (%s)',
        (stage) => {
            // The unauthenticated dev bypass is enabled by the PRESENCE of this variable. `auth.middleware.ts`
            // now also requires `NODE_ENV` to be `development`/`test`, which no deployed stage sets — but that
            // is one gate, in another package, and this stack is what decides whether the variable is shipped
            // at all. Two independent reasons the bypass cannot reach a deployed task, so neither one being
            // wrong is sufficient on its own.
            //
            // ⚠️ Deliberately checked on PROD **and** on the non-prod stages: recipe is the one service whose
            // `NODE_ENV` is not hardcoded to `production` (`stage === 'prod' ? 'production' : 'staging'`), so
            // sandbox and every `pr-{N}` are exactly where a shipped bypass variable would have been live.
            const template = synthTemplate(stage, stage === 'prod' ? 'prod' : 'sandbox');
            const envAll = Object.values(template.findResources('AWS::ECS::TaskDefinition')).flatMap((t) =>
                (
                    (t as { Properties?: { ContainerDefinitions?: { Environment?: { Name: string }[] }[] } }).Properties
                        ?.ContainerDefinitions ?? []
                ).flatMap((c) => (c.Environment ?? []).map((e) => e.Name)),
            );

            expect(envAll).not.toContain('RECIPE_DEV_AUTH_USER_ID');
        },
    );
});

/**
 * The account-erasure queue hand-off (T136b / C-007).
 *
 * `accountErasureConfigSchema` makes `ACCOUNT_ERASURE_QUEUE_URL` REQUIRED — the service does not boot
 * without it, deliberately, so a stage wired without a queue fails the deploy loudly instead of degrading
 * every "erase my data" request to a silent cron-tick wait. That choice is only honoured if this stack
 * actually supplies the variable, which is what these tests pin.
 */
describe('Account-erasure queue wiring', () => {
    let template: Template;

    beforeAll(() => {
        // `pr-73` riding `sandbox`, not `sandbox/sandbox`. Two reasons: the recipe service has no persistent
        // non-prod instance (`recipeSubdomainForStage` now refuses that pair), and the base-stage assertion
        // below — that the service-principal key is read from the BASE stage — was VACUOUS while stage and
        // baseStage were the same string. This is also the only non-prod shape CI ever deploys.
        template = synthTemplate('pr-73', 'sandbox');
    });

    const apiEnvironment = (t: Template): { Name: string; Value: unknown }[] => {
        const taskDefs = t.findResources('AWS::ECS::TaskDefinition');

        return Object.values(taskDefs).flatMap((def) =>
            (def.Properties?.ContainerDefinitions ?? []).flatMap(
                (container: { Environment?: { Name: string; Value: unknown }[] }) => container.Environment ?? [],
            ),
        );
    };

    it('supplies FOOD_SERVICE_URL to the API task, with the value the deploy passed in (issue #120)', () => {
        // THE regression this pins. The prop used to be optional and set behind
        // `if (props.foodServiceUrl !== undefined)`, and nothing in `.github/` ever supplied
        // `RECIPE_FOOD_SERVICE_URL` — so the live pr-73 task definition carried ZERO `FOOD_*` variables and
        // the service fell back to `http://localhost:3002`: itself, on food's port. Every cross-service call
        // was connection-refused, and `FoodCatalogGateway` being total meant nothing ever said so. The prop is
        // now REQUIRED, so a deploy cannot synthesize a task that has not been told where food is.
        const foodEnv = apiEnvironment(template).find((entry) => entry.Name === 'FOOD_SERVICE_URL');

        expect(foodEnv).toBeDefined();
        expect(foodEnv?.Value).toBe('https://food-pr-73.example.com');
    });

    it('does NOT supply a FOOD_SERVICE_TOKEN — food is called with the caller’s own Clerk token', () => {
        // A static env bearer cannot satisfy food's Clerk verifier, so there is no service credential to
        // inject. Re-introducing one here would be a step back toward the seam #120 removed.
        expect(apiEnvironment(template).map((entry) => entry.Name)).not.toContain('FOOD_SERVICE_TOKEN');
    });

    it('supplies ACCOUNT_ERASURE_QUEUE_URL to the API task', () => {
        // Without this the container crash-loops on boot: the config schema rejects the missing key.
        expect(apiEnvironment(template).map((entry) => entry.Name)).toContain('ACCOUNT_ERASURE_QUEUE_URL');
    });

    it('injects RECIPE_SERVICE_PRINCIPAL_JWT_KEY so the internal erasure route can verify service tokens (CR-002/U4a)', () => {
        // The API container serves `POST /api/v1/internal/account/erasure`, whose ServiceErasureAuthService
        // verifies the deletion-worker's single-target EdDSA token against this PUBLIC key. U4a deferred the
        // wiring, so the route fail-closed (401) on every deployed stage — the identity fan-out's recipe leg
        // could never succeed. Mirrors food-service's identical assertion for its own leg.
        expect(apiEnvironment(template).map((entry) => entry.Name)).toContain('RECIPE_SERVICE_PRINCIPAL_JWT_KEY');
    });

    it('reads the service-principal PUBLIC key from the BASE stage (a pr-{N} preview shares the sandbox keypair)', () => {
        // The keypair is per-platform-stage, not per-preview: the identity deletion-worker holds ONE private
        // key per base stage, so a pr-{N} recipe service must verify against that same base-stage public key
        // or every preview erasure 401s. (Contrast ACCOUNT_ERASURE_QUEUE_URL above, which is per-stage.)
        const keyEnv = apiEnvironment(template).find((entry) => entry.Name === 'RECIPE_SERVICE_PRINCIPAL_JWT_KEY');
        // `valueForStringParameter` emits a `Ref` to a synthesized CFN parameter whose logical id is the SSM
        // path with the separators stripped — so assert on that flattened form. It carries the resolved stage,
        // which is what actually matters here: `sandbox` (the BASE stage), never the deploy stage `test`.
        const serialized = JSON.stringify(keyEnv?.Value);

        expect(serialized).toContain('sandboxrecipeserviceprincipaljwtpublickey');
        expect(serialized).not.toContain('testrecipeserviceprincipaljwtpublickey');
    });

    it('DERIVES the queue URL from the stage, region and account: no SSM read, no cross-stack export', () => {
        // ADR-0036's move, for the queue. The URL used to be an SSM parameter the workers stack published,
        // resolved at DEPLOY time, which made this stack's deploy wait for the workers' deploy. It is now the
        // pure `recipeQueueUrl`, so neither an SSM lookup nor an `Fn.importValue` may reappear: either one
        // re-creates the ordering edge `deployInfra.yml` no longer states. `ecosystem-smoke` is what asserts
        // the queue exists and that this value equals the derived one.
        const queueUrlEnv = apiEnvironment(template).find((entry) => entry.Name === 'ACCOUNT_ERASURE_QUEUE_URL');

        expect(queueUrlEnv?.Value).toBe(recipeQueueUrl('accountErasure', 'pr-73', 'us-east-1', '123456789012'));
        expect(JSON.stringify(queueUrlEnv?.Value)).not.toContain('Fn::ImportValue');
        expect(JSON.stringify(template.toJSON().Parameters ?? {})).not.toContain('account-erasure-queue');
    });

    it('derives the queue from THIS stage, never the base stage', () => {
        // A pr-73 service must not enqueue onto the sandbox queue. The workers stack for pr-73 points its
        // Lambdas at the pr-73 logical DB (ADR-0006), so a sandbox erasure message drained by a pr-73
        // worker would find no job row for that owner - and the worker erases unconditionally, so it would
        // delete that owner's rows out of the pr-73 database while the real sandbox job stayed queued.
        // Unlike the platform imports (VPC/ALB/RDS), which correctly ride `baseStage`, the queue is the
        // feature deploy's OWN resource.
        const prEnv = apiEnvironment(synthTemplate('pr-73', 'sandbox')).find(
            (entry) => entry.Name === 'ACCOUNT_ERASURE_QUEUE_URL',
        );

        expect(prEnv?.Value).toBe(recipeQueueUrl('accountErasure', 'pr-73', 'us-east-1', '123456789012'));
        expect(prEnv?.Value).not.toContain('-sandbox');
    });

    it('grants the API task role sqs:SendMessage on the erasure queue and nothing more', () => {
        // ARCH-IT-7: the API produces erasure work; only the worker consumes it. A task role that could
        // receive/delete could drain a right-to-erasure request without performing it.
        const policies = Object.values(template.findResources('AWS::IAM::Policy'));
        const sqsPolicy = policies.find((policy) => JSON.stringify(policy).includes('sqs:SendMessage'));
        const serialized = JSON.stringify(sqsPolicy);

        // The policy resource is the task role's single default policy (it also carries rds-db:connect and
        // S3 grants), so assert the actual SQS statement grants exactly sqs:SendMessage — not just presence.
        expect(sqsPolicy?.Properties?.PolicyDocument?.Statement).toContainEqual(
            expect.objectContaining({ Action: 'sqs:SendMessage', Effect: 'Allow' }),
        );
        expect(serialized).not.toContain('sqs:ReceiveMessage');
        expect(serialized).not.toContain('sqs:DeleteMessage');
        // ...scoped to exactly the DERIVED ARN of this stage's queue.
        expect(serialized).toContain(recipeQueueArn('accountErasure', 'pr-73', 'us-east-1', '123456789012'));
    });
});

/**
 * The VERIFICATION queue hand-off (plan U11 / ADR-0024) — the producer's other half.
 *
 * ⛔ THE FAILURE THESE PIN ALREADY HAPPENED. U11 shipped the gate's consumer complete — a Lambda, its queue
 * and DLQ, its `bedrock:InvokeModel` grant, its EMF alarms and its spend ledger — and `RecipeWorkersStack`
 * published `/kitchensink/{stage}/recipe/verification-queue-url` under the comment "cross-stack hand-off to
 * recipe-service's PRODUCER". Nothing read it. The gate was deployed, alarmed, and verified nothing, behind
 * a fully green repository.
 *
 * `ingredientVerificationConfigSchema` now makes the URL REQUIRED, so the container refuses to boot without
 * it — and that choice is only honoured if this stack supplies it, which is what these tests are for.
 */
describe('Ingredient-verification queue wiring', () => {
    let template: Template;

    beforeAll(() => {
        template = synthTemplate('pr-73', 'sandbox');
    });

    const apiEnvironment = (t: Template): { Name: string; Value: unknown }[] => {
        const taskDefs = t.findResources('AWS::ECS::TaskDefinition');

        return Object.values(taskDefs).flatMap((def) =>
            (def.Properties?.ContainerDefinitions ?? []).flatMap(
                (container: { Environment?: { Name: string; Value: unknown }[] }) => container.Environment ?? [],
            ),
        );
    };

    it('supplies INGREDIENT_VERIFICATION_QUEUE_URL to the API task', () => {
        // Without this the container crash-loops on boot: the config schema rejects the missing key.
        expect(apiEnvironment(template).map((entry) => entry.Name)).toContain('INGREDIENT_VERIFICATION_QUEUE_URL');
    });

    it('DERIVES it from this stage, region and account: no SSM read, no cross-stack export', () => {
        // A pr-73 service must not enqueue onto the sandbox queue. The pr-73 worker points at the pr-73
        // logical database (ADR-0006), and ADR-0024's spend counter lives in that database - so a message
        // crossing stages would be judged against, and BILLED against, the wrong stage's ceiling. Deriving the
        // URL (rather than reading the workers stack's parameter) also removes the deploy-order edge.
        const value = apiEnvironment(template).find(
            (entry) => entry.Name === 'INGREDIENT_VERIFICATION_QUEUE_URL',
        )?.Value;

        expect(value).toBe(recipeQueueUrl('ingredientVerification', 'pr-73', 'us-east-1', '123456789012'));
        expect(JSON.stringify(template.toJSON().Parameters ?? {})).not.toContain('verification-queue');
    });

    it('grants sqs:SendMessage scoped to the verification queue ARN, and NOTHING else on it', () => {
        // The API PRODUCES verification work; only the gate Lambda consumes it. A task role that could
        // receive would let the API drain requests without verifying them.
        //
        // ⛔ ASSERTED ON THE STATEMENT'S ACTION LIST, not on string-ABSENCE over the template. The earlier
        // version checked only that `sqs:ReceiveMessage` and `sqs:DeleteMessage` appeared nowhere — so
        // mutating `actions: ['sqs:SendMessage']` to `['sqs:*']` kept it green while handing the API receive
        // AND delete on the queue. A negative assertion cannot see a wildcard.
        const statements = Object.values(template.findResources('AWS::IAM::Policy')).flatMap(
            (policy: { Properties?: { PolicyDocument?: { Statement?: unknown[] } } }) =>
                policy.Properties?.PolicyDocument?.Statement ?? [],
        );
        const verificationStatements = statements.filter((statement) =>
            JSON.stringify(statement).includes(
                recipeQueueArn('ingredientVerification', 'pr-73', 'us-east-1', '123456789012'),
            ),
        );

        // Exactly one statement names this queue, and its action list is exactly one action.
        expect(verificationStatements).toHaveLength(1);
        expect(verificationStatements[0]).toMatchObject({ Action: 'sqs:SendMessage', Effect: 'Allow' });
    });

    it('does NOT grant the API task bedrock:InvokeModel — ADR-0024 layer 4b keeps that to ONE role', () => {
        // ⛔ The producer's whole reason for existing is that recipe-service CANNOT call Bedrock. Layer 4b is
        // the only bypass control the design has: "a permission nobody else holds cannot be bypassed; a
        // metric nobody else emits cannot notice."
        expect(JSON.stringify(template.toJSON())).not.toContain('bedrock:InvokeModel');
    });
});

/**
 * The food-service origin the ingredients vertical calls (issue #120).
 *
 * `RECIPE_FOOD_SERVICE_URL` reaches this stack through `infra/bin/app.ts` and is written straight into the
 * task definition, so a blank or relative value is a misconfiguration that would otherwise surface as
 * crash-looping tasks and a CloudFormation rollback several minutes later. A GitHub Actions expression that
 * resolves to nothing (an unset step output, a renamed step id) produces exactly that blank. Failing at
 * SYNTH instead names the variable while the deploy log is still on screen.
 */
describe('foodServiceUrl validation', () => {
    it.each([
        ['an empty string', ''],
        ['whitespace', '   '],
        ['a bare host', 'food-pr-73.example.com'],
    ])('refuses to synthesize with %s', (_label, value) => {
        expect(() => synthTemplate('pr-73', 'sandbox', value)).toThrow(/RECIPE_FOOD_SERVICE_URL/);
    });

    it('accepts an absolute https origin', () => {
        expect(() => synthTemplate('pr-73', 'sandbox', 'https://food-pr-73.example.com')).not.toThrow();
    });

    it('accepts an absolute http origin (a local/dev-style target is not this layer’s business)', () => {
        expect(() => synthTemplate('pr-73', 'sandbox', 'http://food.internal:3002')).not.toThrow();
    });
});

/**
 * ADR-0020 / plan U15 — the internal ORIGIN host this service answers on behind the CloudFront edge.
 *
 * Additive by construction: prod gains a SECOND host on its existing rule plus a matching A-record, and the
 * public name keeps serving from the ALB untouched. U17 removes the public host, per service, once the
 * distribution owns the public record.
 *
 * Pinned here because neither failure is visible in a green synth: a SECOND listener rule (instead of a
 * second condition) would have to claim a priority on a namespace shared across stacks and fail the prod
 * deploy with `Priority 'N' is currently in use` (ADR-0003); and a record naming anything other than the
 * host the rule matches yields an origin that resolves to nothing, surfacing only in U16.
 */
describe('the internal-origin host (prod only, ADR-0020 / U15)', () => {
    const internalHost = 'recipe.internal.example.com';

    it('matches BOTH the public and the internal host on the SAME rule in prod', () => {
        const template = synthTemplate('prod', 'prod');

        template.resourceCountIs('AWS::ElasticLoadBalancingV2::ListenerRule', 1);
        template.hasResourceProperties('AWS::ElasticLoadBalancingV2::ListenerRule', {
            Conditions: Match.arrayWith([
                Match.objectLike({
                    Field: 'host-header',
                    // Exact, and public FIRST: nothing has cut over, so the public name must still match.
                    HostHeaderConfig: Match.objectLike({ Values: ['recipe.example.com', internalHost] }),
                }),
            ]),
        });
    });

    it('keeps its live prod priority — an in-place condition update, never a rule replacement', () => {
        synthTemplate('prod', 'prod').hasResourceProperties('AWS::ElasticLoadBalancingV2::ListenerRule', {
            Priority: BASE_LISTENER_PRIORITY.recipe,
        });
    });

    it('publishes the internal A-record at exactly the host the rule matches', () => {
        const template = synthTemplate('prod', 'prod');

        template.resourceCountIs('AWS::Route53::RecordSet', 2);
        template.hasResourceProperties('AWS::Route53::RecordSet', { Type: 'A', Name: `${internalHost}.` });
    });

    it('aliases the internal record to the SAME shared ALB as the public one', () => {
        const records = Object.values(synthTemplate('prod', 'prod').findResources('AWS::Route53::RecordSet')) as Array<{
            Properties: { Name: string; AliasTarget?: unknown };
        }>;
        const publicRecord = records.find((r) => r.Properties.Name === 'recipe.example.com.');
        const internalRecord = records.find((r) => r.Properties.Name === `${internalHost}.`);

        expect(publicRecord?.Properties.AliasTarget).toBeDefined();
        expect(internalRecord?.Properties.AliasTarget).toEqual(publicRecord?.Properties.AliasTarget);
    });

    it('creates nothing internal outside prod — no other stage has the *.internal certificate', () => {
        for (const [stage, baseStage] of [
            ['pr-73', 'sandbox'],
            ['sandbox', 'sandbox'],
        ]) {
            const template = synthTemplate(stage as string, baseStage as string);

            template.resourceCountIs('AWS::Route53::RecordSet', 1);
            expect(JSON.stringify(template.toJSON())).not.toContain('recipe.internal.');
        }
    });
});

/**
 * ⛔ THE ACCEPTANCE CRITERION for recipe's half of the U17 DNS cutover — the SECOND service to cut over,
 * after food and before identity.
 *
 * U15 gave prod's listener rule a second host while the public name kept serving. U17 closes the old door:
 * `recipe.example.com` stops being this stack's Route 53 record (EdgeStack publishes it, aliased to the
 * distribution) and stops being a host this rule answers on. Both halves must move together — keeping the
 * record without the condition leaves the public name resolving to an ALB that 404s it (ADR-0003's default
 * action); keeping the condition without the record leaves a rule matching a name nothing resolves to.
 */
describe('the U17 DNS cutover (prod only, ADR-0020)', () => {
    const internalHost = 'recipe.internal.example.com';
    const publicHost = 'recipe.example.com';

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
            return synthTemplate('prod', 'prod');
        } finally {
            if (previous === undefined) {
                delete process.env[EDGE_CUTOVER_SERVICES_ENV];
            } else {
                process.env[EDGE_CUTOVER_SERVICES_ENV] = previous;
            }
        }
    }

    /**
     * Every host this template's listener rules answer on.
     *
     * @param template - The synthesized template.
     * @returns The flattened host-header values.
     */
    function ruleHosts(template: Template): readonly string[] {
        return Object.values(template.findResources('AWS::ElasticLoadBalancingV2::ListenerRule')).flatMap(
            (rule) =>
                (
                    rule as {
                        Properties: { Conditions?: readonly { HostHeaderConfig?: { Values?: string[] } }[] };
                    }
                ).Properties.Conditions?.flatMap((condition) => condition.HostHeaderConfig?.Values ?? []) ?? [],
        );
    }

    it('changes NOTHING when the cutover has not been declared — an unset variable is not a cutover', () => {
        const template = synthProdWithCutover(undefined);

        template.resourceCountIs('AWS::Route53::RecordSet', 2);
        template.hasResourceProperties('AWS::Route53::RecordSet', { Type: 'A', Name: `${publicHost}.` });
        expect(ruleHosts(template)).toEqual([publicHost, internalHost]);
    });

    it('⛔ releases the public A-record once recipe has cut over, so EdgeStack can claim it', () => {
        const template = synthProdWithCutover('recipe');
        const names = Object.values(template.findResources('AWS::Route53::RecordSet')).map(
            (record) => (record as { Properties: { Name: string } }).Properties.Name,
        );

        expect(names).not.toContain(`${publicHost}.`);
        // The internal record STAYS — it is what the distribution origins at, and it is this stack's.
        expect(names).toContain(`${internalHost}.`);
        template.resourceCountIs('AWS::Route53::RecordSet', 1);
    });

    it('⛔ stops answering on the public host once recipe has cut over, leaving only the origin host', () => {
        // Asserted on the RULE, not the whole template: `recipe.example.com` legitimately survives as this
        // service's own published origin, which is the point of the cutover — callers keep addressing the
        // public name, which now resolves to CloudFront. What must go is the ALB answering it directly.
        expect(ruleHosts(synthProdWithCutover('recipe'))).toEqual([internalHost]);
    });

    it('keeps its OWN priority through the cutover — the rule is edited, never replaced', () => {
        // A rule that changed priority would collide with whatever holds the old one (ADR-0003).
        synthProdWithCutover('recipe').hasResourceProperties('AWS::ElasticLoadBalancingV2::ListenerRule', {
            Priority: BASE_LISTENER_PRIORITY.recipe,
        });
    });

    it('is unmoved by food cutting over FIRST — U17 cuts one at a time', () => {
        // The sequencing guarantee: food going first must leave recipe exactly as it was, or the
        // "verify between each" step is verifying a system that already moved underneath it.
        const template = synthProdWithCutover('food');

        template.resourceCountIs('AWS::Route53::RecordSet', 2);
        expect(ruleHosts(template)).toEqual([publicHost, internalHost]);
    });

    it('⛔ ignores the cut-over set entirely outside prod, where there is no distribution to cut over TO', () => {
        // The worst available outcome: a stray variable in a sandbox or per-PR deploy deleting the only
        // record that preview has.
        const previous = process.env[EDGE_CUTOVER_SERVICES_ENV];
        process.env[EDGE_CUTOVER_SERVICES_ENV] = 'food,recipe,identity';

        try {
            for (const [stage, baseStage] of [
                ['sandbox', 'sandbox'],
                ['pr-91', 'sandbox'],
            ]) {
                const template = synthTemplate(stage as string, baseStage as string);

                template.resourceCountIs('AWS::Route53::RecordSet', 1);
                expect(ruleHosts(template)).toEqual([`recipe-${stage}.example.com`]);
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
 * ⛔ THE ACCEPTANCE CRITERION for the secret origin header, recipe's ALB side (plan U17, ADR-0020 trap 5).
 *
 * The prefix-list restriction on prod's ALB authorizes **CloudFront**, not **our** CloudFront:
 * `recipe.internal.example.com` is published in the PUBLIC zone, so anyone may point their own distribution
 * at it and reach this target group with the edge verifier out of the path. The header is the boundary.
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
        const template = synthTemplate('prod', 'prod');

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
        const values = ruleHeaderConditionValues(synthTemplate('prod', 'prod'));

        expect(values).toHaveLength(1);
        expect(values[0]).toMatch(/^\{\{resolve:secretsmanager:/u);
    });

    it('⛔ adds NO header condition on any other stage — nothing there sends it', () => {
        for (const [stage, baseStage] of [
            ['sandbox', 'sandbox'],
            ['pr-91', 'sandbox'],
            ['test', 'sandbox'],
        ]) {
            const template = synthTemplate(stage as string, baseStage as string);

            expect(ruleHeaderConditionValues(template), `stage ${stage}`).toEqual([]);
            expect(JSON.stringify(template.toJSON()), `stage ${stage}`).not.toContain(EDGE_ORIGIN_HEADER_NAME);
        }
    });

    it('keeps its live prod priority — an in-place condition update, never a rule replacement', () => {
        synthTemplate('prod', 'prod').hasResourceProperties('AWS::ElasticLoadBalancingV2::ListenerRule', {
            Priority: BASE_LISTENER_PRIORITY.recipe,
        });
    });

    it('stays within ALB\u2019s five-condition ceiling', () => {
        const rules = Object.values(
            synthTemplate('prod', 'prod').findResources('AWS::ElasticLoadBalancingV2::ListenerRule'),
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
        process.env[EDGE_CUTOVER_SERVICES_ENV] = 'recipe';

        try {
            expect(ruleHeaderConditionValues(synthTemplate('prod', 'prod'))).toHaveLength(1);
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
 * The schema-before-traffic gate (the prod deploy-ordering hazard) — the recipe half.
 *
 * The mechanism and the reasoning are identical to food's (see
 * `packages/services/food-service/infra/__tests__/FoodServiceStack.test.ts`): `cdk deploy` returns only once
 * ECS has stabilised, so deploy-then-migrate serves the new image against the old schema for the whole
 * stabilisation window, and the obvious repair (migrate first, in the pipeline) invokes the PREVIOUS
 * deploy's bundle and applies nothing. Only a trigger inside the deploy can order the two.
 *
 * ⚠️ RECIPE IS THE SERVICE WHERE THIS CHANGES THE POLICY, so record it here rather than in a report nobody
 * will find. Migration `0019_drop_duplicated_nutrition.sql` is CONTRACTING — it drops seven columns — and
 * its own header states "Production deploys CODE BEFORE MIGRATING", which was true and was the right order
 * for it: dropping a column the running code still reads is an outage, and deploy-first meant the readers
 * were gone before the drop. That is no longer the order. From here the invariant is EXPAND-FIRST: every
 * migration must be safe to apply while the PREVIOUS release is still serving, so a contracting migration
 * ships in a LATER release than the code that stopped reading the column — never in the same one. That is
 * the standard expand/contract discipline, and it is strictly safer than the order it replaces, because a
 * rolling ECS deployment runs old and new tasks CONCURRENTLY: same-release contraction was only ever safe
 * by virtue of `cdk deploy` having already drained the old tasks, which is a property of the pipeline, not
 * of the change.
 */
describe('the schema deploys and migrates AHEAD of the service, in its own stack', () => {
    /**
     * ⛔ WHAT REPLACED WHAT, so nobody restores the old shape by reflex.
     *
     * ADR-0022 put the schema apply inside THIS deploy, as an `aws-cdk-lib/triggers` Trigger every Fargate
     * service took a `DependsOn` on. For recipe it cost TWO runners for ONE database: this one, and a second
     * copy of the same bundle in `RecipeWorkersStack` — a different CDK app, deployed first — because
     * `DependsOn` cannot leave a stack. Neither barrier could reach the other stack's consumers.
     *
     * `kitchensink-recipe-schema-{stage}` now holds the one runner, deployed and invoked by its own pipeline
     * step ahead of BOTH apps. That is strictly more coverage than two in-stack barriers gave.
     */
    it('the schema stack ships exactly one Lambda — the runner — and publishes its name', () => {
        const template = synthSchemaTemplate('test', 'test');
        const outputs = template.findOutputs('*') as Record<string, { Value?: { Ref?: string }; Export?: unknown }>;
        const doors = Object.keys(outputs).filter((key) => /^[A-Za-z]+MigrationFunctionName$/.test(key));

        expect(doors).toStrictEqual(['RecipeMigrationFunctionName']);
        // ⚠️ An OUTPUT, not an EXPORT: `runMigrations.sh run` reads `describe-stacks --query
        // 'Stacks[0].Outputs'`, and an export would let something `Fn.importValue` it and block the deletion
        // of a stack a per-PR teardown must always be able to delete.
        expect(outputs['RecipeMigrationFunctionName']?.Export).toBeUndefined();
        expect(Object.keys(template.findResources('AWS::Lambda::Function'))).toStrictEqual([
            outputs['RecipeMigrationFunctionName']?.Value?.Ref,
        ]);
    });

    it('⛔ the schema stack holds NOTHING that reads the schema', () => {
        // The stack's entire invariant. Anything here would be updated by the same `cdk deploy` that ships
        // the runner — i.e. BEFORE the migration it depends on.
        const template = synthSchemaTemplate('test', 'test');

        expect(Object.keys(template.findResources('AWS::ECS::Service'))).toStrictEqual([]);
        expect(Object.keys(template.findResources('AWS::ECS::TaskDefinition'))).toStrictEqual([]);
    });

    it('gives the runner the whole apply loop to finish in', () => {
        // The loop holds a session advisory lock for its duration; a runner killed mid-apply by the Lambda
        // timeout leaves the deploy with no diagnostic about which migration was in flight.
        const template = synthSchemaTemplate('test', 'test');
        const [runner] = Object.values(template.findResources('AWS::Lambda::Function')) as Array<{
            Properties: { Timeout: number };
        }>;

        expect(runner?.Properties.Timeout).toBeGreaterThanOrEqual(300);
    });

    it('⛔ SHIPS AN ASSET OR A THROWING PLACEHOLDER — never one that resolves', () => {
        // The quietest failure available, and this repo has shipped it once already: a placeholder that
        // RESOLVES is a SUCCESSFUL invocation, so the migrate step goes green and the schema was never
        // touched. Written as a disjunction rather than gated on the bundle's presence, because whether
        // `dist-lambda/` exists depends on whether the machine happened to have run `bundle:lambda` — CI
        // has not, a developer's machine usually has, and a test that only means something in one of those
        // two states is the "invisible if you built before" class this repo has been bitten by.
        const [runner] = Object.values(
            synthSchemaTemplate('test', 'test').findResources('AWS::Lambda::Function'),
        ) as Array<{
            Properties: { Code?: { ZipFile?: string; S3Bucket?: unknown } };
        }>;
        const code = runner?.Properties.Code;

        expect(code, 'the runner must ship some code').toBeDefined();

        if (code?.ZipFile === undefined) {
            expect(code?.S3Bucket, 'a bundled runner ships an S3 asset').toBeDefined();
        } else {
            expect(code.ZipFile, 'an unbuilt bundle must synthesize a THROWING placeholder').toContain(
                'throw new Error',
            );
        }
    });

    it('⛔ the SERVICE stack carries no migration trigger and no runner output', () => {
        const template = synthTemplate('test', 'test');
        const outputs = template.findOutputs('*') as Record<string, unknown>;

        expect(Object.keys(template.findResources('Custom::Trigger'))).toStrictEqual([]);
        expect(Object.keys(outputs).filter((name) => /MigrationFunctionName$/.test(name))).toStrictEqual([]);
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
/**
 * ADR-0008, amended 2026-10-22 (owner ruling): a preview's API runs ONE on-demand task. On Fargate Spot, an
 * interruption left the `pr-91` recipe API with no healthy target for 68 s (2026-10-22 07:47:35 to 07:48:43 UTC), and
 * every request in that window got 503: a test run's seed reset and a flow failed on it. Prod is unchanged.
 */
describe('a preview API runs on on-demand Fargate (ADR-0008, amended 2026-10-22)', () => {
    /** The capacity-provider strategy of every `RecipeApiService`: one entry per service, so the list also pins the count. */
    const apiStrategies = (template: Template): unknown[] =>
        Object.entries(template.findResources('AWS::ECS::Service'))
            .filter(([id]) => id.startsWith('RecipeApiService'))
            .map(
                ([, resource]) =>
                    (resource as { Properties: { CapacityProviderStrategy?: unknown } }).Properties
                        .CapacityProviderStrategy,
            );

    it('runs a pr-{N} preview API on the on-demand FARGATE capacity provider, not Spot', () => {
        expect(apiStrategies(synthTemplate('pr-7', 'sandbox'))).toEqual([[{ CapacityProvider: 'FARGATE', Weight: 1 }]]);
    });

    it('leaves prod on its on-demand launch type with no strategy (no prod diff)', () => {
        expect(apiStrategies(synthTemplate('prod', 'prod'))).toEqual([undefined]);
    });
});

describe('Container Insights is off on every cluster (ADR-0007, amended 2026-08-30)', () => {
    const insightsOf = (template: Template, value: string): void => {
        template.hasResourceProperties('AWS::ECS::Cluster', {
            ClusterSettings: Match.arrayWith([Match.objectLike({ Name: 'containerInsights', Value: value })]),
        });
    };

    it('disables Container Insights on the prod cluster — the $40.80/month this change reclaims', () => {
        insightsOf(synthTemplate('prod', 'prod'), 'disabled');
    });

    it('disables Container Insights for an ephemeral pr-{N} cluster', () => {
        insightsOf(synthTemplate('pr-7', 'sandbox'), 'disabled');
    });

    it('disables Container Insights for a named non-prod stage too, with no stage exempt', () => {
        insightsOf(synthTemplate('sandbox', 'sandbox'), 'disabled');
    });
});

/**
 * The PARSE-JOB queue hand-off (plan U9) — the producer's other half, the verification block's sibling.
 *
 * Same failure class: U8 shipped the parse consumer complete (queue, DLQ, Lambda, CRF grant) with nothing
 * producing. `parseJobConfigSchema` makes `RECIPE_PARSE_QUEUE_URL` REQUIRED, so the container refuses to
 * boot without it — honoured only if this stack supplies it.
 */
describe('Parse-job queue wiring', () => {
    let template: Template;

    beforeAll(() => {
        template = synthTemplate('pr-73', 'sandbox');
    });

    const apiEnvironment = (t: Template): { Name: string; Value: unknown }[] => {
        const taskDefs = t.findResources('AWS::ECS::TaskDefinition');

        return Object.values(taskDefs).flatMap((def) =>
            (def.Properties?.ContainerDefinitions ?? []).flatMap(
                (container: { Environment?: { Name: string; Value: unknown }[] }) => container.Environment ?? [],
            ),
        );
    };

    it('supplies RECIPE_PARSE_QUEUE_URL to the API task', () => {
        expect(apiEnvironment(template).map((entry) => entry.Name)).toContain('RECIPE_PARSE_QUEUE_URL');
    });

    it('DERIVES it at THIS stage: no SSM read, no cross-stack export, never the base stage', () => {
        const value = apiEnvironment(template).find((entry) => entry.Name === 'RECIPE_PARSE_QUEUE_URL')?.Value;

        expect(value).toBe(recipeQueueUrl('parse', 'pr-73', 'us-east-1', '123456789012'));
        expect(JSON.stringify(template.toJSON().Parameters ?? {})).not.toContain('parse-queue');
    });

    it('grants sqs:SendMessage scoped to the parse queue ARN, and NOTHING else on it', () => {
        // Positive assertion on the statement's action list, for the wildcard reason the verification
        // block documents: a negative check cannot see `sqs:*`.
        const statements = Object.values(template.findResources('AWS::IAM::Policy')).flatMap(
            (policy: { Properties?: { PolicyDocument?: { Statement?: unknown[] } } }) =>
                policy.Properties?.PolicyDocument?.Statement ?? [],
        );
        const parseStatements = statements.filter((statement) =>
            JSON.stringify(statement).includes(recipeQueueArn('parse', 'pr-73', 'us-east-1', '123456789012')),
        );

        expect(parseStatements).toHaveLength(1);
        expect(parseStatements[0]).toMatchObject({ Action: 'sqs:SendMessage', Effect: 'Allow' });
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
        ['known', 1, ARN],
        ['absent', 0, undefined],
    ])('⛔ RecipeSchemaStack: a %s ARN yields %i subscription filter(s)', (_posture, expected, arn) => {
        const template = Template.fromStack(
            new RecipeSchemaStack(testApp({ context: { ...VPC_LOOKUP_CONTEXT } }), 'RecipeSchemaStackDrain', {
                env: { account: '123456789012', region: 'us-east-1' },
                stage: 'sandbox',
                baseStage: 'sandbox',
                vpcId: 'vpc-12345678',
                ...(arn === undefined ? {} : { logForwarderArn: arn }),
            }),
        );

        template.resourceCountIs('AWS::Logs::SubscriptionFilter', expected);
    });

    it.each([
        ['known', 1, ARN],
        ['absent', 0, undefined],
    ])('⛔ RecipeServiceStack: a %s ARN yields %i subscription filter(s)', (_posture, expected, arn) => {
        const template = Template.fromStack(
            new RecipeServiceStack(testApp({ context: { ...VPC_LOOKUP_CONTEXT } }), 'RecipeServiceStackDrain', {
                env: { account: '123456789012', region: 'us-east-1' },
                alarmsEnabled: false,
                stage: 'sandbox',
                baseStage: 'sandbox',
                vpcId: 'vpc-12345678',
                domainName: 'example.com',
                imageTag: 'test',
                desiredCount: 1,
                foodServiceUrl: 'https://food-sandbox.example.com',
                ...(arn === undefined ? {} : { logForwarderArn: arn }),
            }),
        );

        template.resourceCountIs('AWS::Logs::SubscriptionFilter', expected);
    });
});

/**
 * ADR-0061: the midnight reclaim deletes this stack each night and Sandbox Up rebuilds it. The API group used to keep
 * the CDK default `RETAIN`, so each night left one behind. A preview's group is deleted with its stack; production's
 * is kept.
 */
describe('the log group is disposable outside production (ADR-0061)', () => {
    const policiesFor = (stage: string, baseStage: string): readonly unknown[] => {
        const groups = Object.values(synthTemplate(stage, baseStage).findResources('AWS::Logs::LogGroup'));

        expect(groups).toHaveLength(1);

        return groups.flatMap((group) => [group['DeletionPolicy'], group['UpdateReplacePolicy']]);
    };

    it('deletes the group with a pr-N stack', () => {
        expect(new Set(policiesFor('pr-1', 'sandbox'))).toEqual(new Set(['Delete']));
    });

    it('⛔ keeps the group in production', () => {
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
        const stack = new RecipeServiceStack(app, 'Recipe-pr-1', {
            env: { account: '123456789012', region: 'us-east-1' },
            stage: 'pr-1',
            baseStage: 'sandbox',
            domainName: 'example.com',
            imageTag: 'test',
            desiredCount: 1,
            vpcId: 'vpc-12345678',
            foodServiceUrl: 'https://food-pr-1.example.com',
            alarmsEnabled: false,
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
    it.each<[string, () => Template]>([
        ['RecipeServiceStack', () => synthTemplate('pr-1', 'sandbox')],
        ['RecipeSchemaStack', () => synthSchemaTemplate('pr-1', 'sandbox')],
    ])('%s at pr-1: no retained resource and no custom resource', (_stack, synth) => {
        const template = synth();

        // Not vacuous: a stack with no resources would pass.
        expect(Object.keys(template.toJSON()['Resources'] as object).length).toBeGreaterThan(3);
        expect(undisposableResources(template)).toEqual([]);
    });
});

/**
 * ADR-0064 - photos are read from the base stage's media CDN, and a delete or an erasure purges its edge.
 *
 * Both values come from SSM at DEPLOY time (the global app publishes them under `/kitchensink/{baseStage}/media/`),
 * never from a template string: the previous `https://recipe-cdn.{domain}` placeholder named a host that never
 * existed, and the distribution id was an optional prop no workflow ever set, so the invalidation port never ran.
 * Neither is a CloudFormation import: an export would lock the distribution against replacement.
 */
describe('media CDN wiring (ADR-0064)', () => {
    const apiEnvironment = (template: Template): Record<string, unknown> => {
        const definitions = Object.values(template.findResources('AWS::ECS::TaskDefinition'));
        const environment = definitions.flatMap((definition) =>
            (
                (definition.Properties?.['ContainerDefinitions'] ?? []) as {
                    Environment?: { Name: string; Value: unknown }[];
                }[]
            ).flatMap((container) => container.Environment ?? []),
        );

        return Object.fromEntries(environment.map((entry) => [entry.Name, entry.Value]));
    };

    const ssmPathOf = (template: Template, token: unknown): string | undefined => {
        const ref = (token as { Ref?: string } | undefined)?.Ref;
        const parameters = (template.toJSON().Parameters ?? {}) as Record<string, { Default?: string }>;

        return ref === undefined ? undefined : parameters[ref]?.Default;
    };

    it.each([
        ['prod', 'prod', 'prod'],
        ['pr-73', 'sandbox', 'sandbox'],
    ])('%s reads the CDN url and distribution id from the %s media SSM tree', (stage, baseStage, tree) => {
        const template = synthTemplate(stage, baseStage);
        const environment = apiEnvironment(template);

        expect(ssmPathOf(template, environment['MEDIA_CDN_URL'])).toBe(`/kitchensink/${tree}/media/cdn-url`);
        expect(ssmPathOf(template, environment['MEDIA_DISTRIBUTION_ID'])).toBe(
            `/kitchensink/${tree}/media/distribution-id`,
        );
    });

    it('never carries the retired CLOUDFRONT_URL placeholder', () => {
        expect(apiEnvironment(synthTemplate('prod', 'prod'))).not.toHaveProperty('CLOUDFRONT_URL');
        expect(JSON.stringify(synthTemplate('prod', 'prod').toJSON())).not.toContain('recipe-cdn.');
    });

    it('ALWAYS grants cloudfront:CreateInvalidation on the media distribution only, never a wildcard', () => {
        const template = synthTemplate('prod', 'prod');
        const statements = Object.values(template.findResources('AWS::IAM::Policy')).flatMap(
            (policy) => (policy.Properties?.['PolicyDocument']?.Statement ?? []) as Array<Record<string, unknown>>,
        );
        const invalidation = statements.filter((statement) =>
            ([] as string[]).concat(statement['Action'] as string | string[]).includes('cloudfront:CreateInvalidation'),
        );

        expect(invalidation).toHaveLength(1);
        expect(JSON.stringify(invalidation[0]?.['Resource'])).toContain('distribution/');
        expect(JSON.stringify(invalidation[0]?.['Resource'])).not.toBe('"*"');
        expect(JSON.stringify(invalidation[0]?.['Resource'])).toContain('SsmParameterValue');
    });
});

/**
 * The source-correction volume alarm (ADR-0100, plan everyAnswerSourceLock KTD-11, qse Q-10): an alarm directly on the EMF metric `source.corrected`, no metric filter. A staff
 * correction is rare and manual, so more than 10 in a day is a leaked grant or a runaway script.
 */
describe('the source-correction volume alarm (ADR-0100)', () => {
    const ENABLED = { alarmsEnabled: true, alertEmail: 'ops@example.com' } as const;

    it('watches Commise/RecipeSource source.corrected on the Stage dimension: Sum over 86400 s, above 10, missing data not breaching', () => {
        const template = synthTemplate('prod', 'prod', undefined, ENABLED);
        const matching = template.findResources('AWS::CloudWatch::Alarm', {
            Properties: {
                Namespace: SOURCE_EVENT_NAMESPACE,
                MetricName: SOURCE_CORRECTED_METRIC,
                Dimensions: [{ Name: METRIC_STAGE_DIMENSION, Value: 'prod' }],
                AlarmDescription: Match.stringLikeRegexp('^More than 10 staff source corrections'),
                Statistic: 'Sum',
                Period: 86400,
                EvaluationPeriods: 1,
                Threshold: 10,
                ComparisonOperator: 'GreaterThanThreshold',
                TreatMissingData: 'notBreaching',
            },
        });

        expect(Object.keys(matching)).toHaveLength(1);
    });

    it('notifies the stack`s own alarm topic, which lets CloudWatch publish to it and has an email subscription', () => {
        const template = synthTemplate('prod', 'prod', undefined, ENABLED);
        const topics = Object.keys(template.findResources('AWS::SNS::Topic'));
        const notifying = template.findResources('AWS::CloudWatch::Alarm', {
            Properties: { AlarmActions: [{ Ref: topics[0] }] },
        });
        const policies = template.findResources('AWS::SNS::TopicPolicy', {
            Properties: {
                PolicyDocument: {
                    Statement: Match.arrayWith([
                        Match.objectLike({ Sid: 'AllowCloudWatchAlarmPublish', Action: 'sns:Publish' }),
                    ]),
                },
            },
        });
        const subscriptions = template.findResources('AWS::SNS::Subscription', {
            Properties: { Protocol: 'email', Endpoint: 'ops@example.com' },
        });

        // The correction alarm, the hold-clear alarm (ADR-0106) and the fingerprint check alarm share the one topic.
        expect(Object.keys(template.findResources('AWS::CloudWatch::Alarm'))).toHaveLength(3);
        expect(topics).toHaveLength(1);
        expect(Object.keys(notifying)).toHaveLength(3);
        expect(Object.keys(policies)).toHaveLength(1);
        expect(Object.keys(subscriptions)).toHaveLength(1);
    });

    it('is keyed to the deploy stage, so a preview watches its own series', () => {
        const template = synthTemplate('pr-73', 'sandbox', undefined, ENABLED);
        const matching = template.findResources('AWS::CloudWatch::Alarm', {
            Properties: { Dimensions: [{ Name: METRIC_STAGE_DIMENSION, Value: 'pr-73' }] },
        });

        expect(Object.keys(matching)).toHaveLength(3);
    });

    it('creates NO alarm while the stage switch is off, and the topic stays (a topic nothing publishes to costs nothing)', () => {
        const template = synthTemplate('prod', 'prod');

        expect(Object.keys(template.findResources('AWS::CloudWatch::Alarm'))).toHaveLength(0);
        expect(Object.keys(template.findResources('AWS::SNS::Topic'))).toHaveLength(1);
    });
});

/**
 * The hold-clear volume alarm (ADR-0106): an alarm directly on the EMF metric `source.holdCleared`, whose value is the number of
 * holds a clear released. A clear is rare and manual, so more than the threshold in a day is a leaked grant or a runaway script.
 */
describe('the hold-clear volume alarm (ADR-0106)', () => {
    const ENABLED = { alarmsEnabled: true, alertEmail: 'ops@example.com' } as const;

    it('uses the owner-approved threshold of 10 holds in a day, pinned here and not read back from the constant', () => {
        expect(SOURCE_HOLD_CLEARED_DAILY_THRESHOLD).toBe(10);
    });

    it('watches Commise/RecipeSource source.holdCleared on the Stage dimension: Sum over 86400 s, above the threshold, missing data not breaching', () => {
        const template = synthTemplate('prod', 'prod', undefined, ENABLED);
        const matching = template.findResources('AWS::CloudWatch::Alarm', {
            Properties: {
                AlarmName: 'kitchensink-recipe-source-hold-cleared-prod',
                Namespace: SOURCE_EVENT_NAMESPACE,
                MetricName: SOURCE_HOLD_CLEARED_METRIC,
                Dimensions: [{ Name: METRIC_STAGE_DIMENSION, Value: 'prod' }],
                Statistic: 'Sum',
                Period: 86400,
                EvaluationPeriods: 1,
                Threshold: 10,
                ComparisonOperator: 'GreaterThanThreshold',
                TreatMissingData: 'notBreaching',
            },
        });

        expect(Object.keys(matching)).toHaveLength(1);
    });

    it('notifies the same alarm topic as the correction alarm, which the relay already subscribes to', () => {
        const template = synthTemplate('prod', 'prod', undefined, ENABLED);
        const topics = Object.keys(template.findResources('AWS::SNS::Topic'));
        const notifying = template.findResources('AWS::CloudWatch::Alarm', {
            Properties: { MetricName: SOURCE_HOLD_CLEARED_METRIC, AlarmActions: [{ Ref: topics[0] }] },
        });

        expect(Object.keys(notifying)).toHaveLength(1);
    });

    it('creates no hold-clear alarm while the stage switch is off', () => {
        const template = synthTemplate('prod', 'prod');
        const matching = template.findResources('AWS::CloudWatch::Alarm', {
            Properties: { MetricName: SOURCE_HOLD_CLEARED_METRIC },
        });

        expect(Object.keys(matching)).toHaveLength(0);
    });
});

describe('the alarm on a failed fingerprint check', () => {
    const ENABLED = { alarmsEnabled: true, alertEmail: 'ops@example.com' } as const;

    it('fires at one failure in a day, on the Stage dimension, into the service alarm topic', () => {
        const template = synthTemplate('prod', 'prod', undefined, ENABLED);
        const topics = Object.keys(template.findResources('AWS::SNS::Topic'));
        const matching = template.findResources('AWS::CloudWatch::Alarm', {
            Properties: {
                AlarmName: 'kitchensink-recipe-fingerprint-check-failed-prod',
                Namespace: PUBLIC_VERSION_NAMESPACE,
                MetricName: FINGERPRINT_CHECK_FAILED_METRIC,
                Dimensions: [{ Name: METRIC_STAGE_DIMENSION, Value: 'prod' }],
                Statistic: 'Sum',
                Period: 86400,
                EvaluationPeriods: 1,
                Threshold: 1,
                ComparisonOperator: 'GreaterThanOrEqualToThreshold',
                TreatMissingData: 'notBreaching',
                AlarmActions: [{ Ref: topics[0] }],
            },
        });

        expect(Object.keys(matching)).toHaveLength(1);
    });

    it('is not created while the stage switch is off', () => {
        const template = synthTemplate('pr-12', 'sandbox');
        const matching = template.findResources('AWS::CloudWatch::Alarm', {
            Properties: { MetricName: FINGERPRINT_CHECK_FAILED_METRIC },
        });

        expect(Object.keys(matching)).toHaveLength(0);
    });
});

describe('the public-reader signing key (003A)', () => {
    const conditionKey = 'secretsmanager:ResourceTag/kitchensink:base-stage';

    type Statement = { Action?: string | string[]; Resource?: unknown; Condition?: object };

    interface Policy {
        readonly Properties: {
            readonly Roles: { Ref?: string }[];
            readonly PolicyDocument: { Statement: Statement[] };
        };
    }

    /** The logical id and statements of each inline policy attached to the role whose logical id has this prefix. */
    function policiesOf(template: Template, rolePrefix: string): readonly [string, Statement[]][] {
        return Object.entries(template.findResources('AWS::IAM::Policy') as Record<string, Policy>)
            .filter(([, policy]) => policy.Properties.Roles.some((role) => role.Ref?.startsWith(rolePrefix)))
            .map(([id, policy]) => [id, policy.Properties.PolicyDocument.Statement]);
    }

    const secretStatements = (template: Template, rolePrefix: string): readonly Statement[] =>
        policiesOf(template, rolePrefix)
            .flatMap(([, statements]) => statements)
            .filter((statement) => [statement.Action].flat().some((action) => action?.startsWith('secretsmanager:')));

    it.each([
        ['prod', 'prod'],
        ['pr-73', 'sandbox'],
    ])('gives the %s container the signing secret of the %s base stage', (stage, baseStage) => {
        const template = synthTemplate(stage, baseStage);
        const parameters = template.findParameters('*', {
            Default: `/kitchensink/${baseStage}/public-reader/signing-key-secret-arn`,
        });
        const [parameterId] = Object.keys(parameters);

        template.hasResourceProperties('AWS::ECS::TaskDefinition', {
            ContainerDefinitions: [
                Match.objectLike({
                    Secrets: [{ Name: 'RECIPE_PUBLIC_READER_SIGNING_KEY', ValueFrom: { Ref: parameterId } }],
                }),
            ],
        });
    });

    it.each([
        ['prod', 'prod'],
        ['pr-73', 'sandbox'],
    ])('lets the %s execution role read the key by its tag, at the %s stage only', (stage, baseStage) => {
        const template = synthTemplate(stage, baseStage);
        const [pointerId] = Object.keys(
            template.findParameters('*', { Default: `/kitchensink/${baseStage}/public-reader/signing-key-secret-arn` }),
        );
        // Two statements: CDK's own one for the pointer's ARN, and this grant.
        expect(secretStatements(template, 'RecipeTaskExecutionRole')).toStrictEqual([
            {
                Action: 'secretsmanager:GetSecretValue',
                Effect: 'Allow',
                Resource: 'arn:aws:secretsmanager:us-east-1:123456789012:secret:*',
                Condition: {
                    StringEquals: {
                        'secretsmanager:ResourceTag/kitchensink:key': 'public-reader-signing',
                        [conditionKey]: baseStage,
                    },
                },
            },
            {
                Action: ['secretsmanager:GetSecretValue', 'secretsmanager:DescribeSecret'],
                Effect: 'Allow',
                Resource: { Ref: pointerId },
            },
        ]);
        // The API itself reads only the fingerprint keyring, never this key.
        expect(
            secretStatements(template, 'RecipeApiTaskRole').filter(
                (statement) => !JSON.stringify(statement).includes('fingerprint-keyring'),
            ),
        ).toStrictEqual([]);
    });

    it('starts the service only after the execution role may read the key', () => {
        const template = synthTemplate('prod', 'prod');
        const [executionPolicy] = policiesOf(template, 'RecipeTaskExecutionRole').map(([id]) => id);
        const services = Object.values(
            template.findResources('AWS::ECS::Service') as Record<string, { readonly DependsOn: string[] }>,
        );

        expect(executionPolicy).toBeDefined();
        expect(services.flatMap((service) => service.DependsOn)).toContain(executionPolicy);
    });
});

describe('the read of the fingerprint keyring (FR-050a)', () => {
    it.each([
        ['prod', 'prod'],
        ['pr-73', 'sandbox'],
    ])('lets the %s API read the %s keyring and no other, by name', (stage, baseStage) => {
        const name = fingerprintKeyringSecretName(baseStage);
        const template = synthTemplate(stage, baseStage);
        const statements = Object.values(template.findResources('AWS::IAM::Policy'))
            .flatMap(
                (policy: { Properties?: { PolicyDocument?: { Statement?: unknown[] } } }) =>
                    policy.Properties?.PolicyDocument?.Statement ?? [],
            )
            .filter((statement) => JSON.stringify(statement).includes('fingerprint-keyring'));

        expect(statements).toEqual([
            {
                Action: ['secretsmanager:GetSecretValue', 'secretsmanager:DescribeSecret'],
                Effect: 'Allow',
                Resource: {
                    'Fn::Join': [
                        '',
                        [
                            'arn:',
                            { Ref: 'AWS::Partition' },
                            `:secretsmanager:us-east-1:123456789012:secret:${name}-??????`,
                        ],
                    ],
                },
            },
        ]);
        expect(() => {
            template.hasResourceProperties('AWS::ECS::TaskDefinition', {
                ContainerDefinitions: [
                    Match.objectLike({
                        Environment: Match.arrayWith([{ Name: 'FINGERPRINT_KEYRING_SECRET', Value: name }]),
                    }),
                ],
            });
        }).not.toThrow();
    });

    it('makes no keyring of its own', () => {
        expect(
            Object.keys(synthSchemaTemplate('pr-73', 'sandbox').findResources('AWS::SecretsManager::Secret')),
        ).toEqual([]);
        expect(Object.keys(synthTemplate('prod', 'prod').findResources('AWS::SecretsManager::Secret'))).toEqual([]);
    });
});

describe('the API role on the version archive', () => {
    it('may list the bucket, so an address with no object answers as absent and not as refused', () => {
        const policies = Object.values(synthTemplate('prod', 'prod').findResources('AWS::IAM::Policy')) as Array<{
            Properties: { Roles?: unknown; PolicyDocument: { Statement: Array<Record<string, unknown>> } };
        }>;
        const statements = policies
            .filter((policy) => JSON.stringify(policy.Properties.Roles).includes('RecipeApiTaskRole'))
            .flatMap((policy) => policy.Properties.PolicyDocument.Statement);
        const onTheBucket = statements
            .filter((statement) => JSON.stringify(statement['Resource']).includes('ArchiveBucketName'))
            .flatMap((statement) => ([] as string[]).concat(statement['Action'] as string | string[]));

        expect(statements.length).toBeGreaterThan(0);
        expect(onTheBucket).toContain('s3:List*');
    });
});
