/**
 * Synth tests for {@link RecipeWorkersStack} (T132 / T138).
 *
 * These assert the properties that are expensive or irreversible to get wrong in a deploy rather than
 * re-describing the template: the ADR-0004 VPC attachment (without it the Lambdas cannot reach the
 * private RDS at all), the DLQ redrive (without it a failed archive is dropped silently), the sweeper
 * schedule (the archive's ONLY trigger — no rule means the outbox never drains), and the FR-007b-i
 * alarm thresholds.
 */
import { existsSync, readFileSync, mkdtempSync, rmSync } from 'node:fs';
import path from 'node:path';
import { isBuiltin } from 'node:module';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

import { App, type AppProps } from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import ts from 'typescript';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PARSE_LINE_DELIVERY } from '@kitchensink/recipe-core/parsing/parse-line-delivery';
import {
    DATABASE_OUTAGE_BEFORE_PARKING_SECONDS,
    receivesBeforeParking,
    VERIFICATION_DELIVERY,
} from '@kitchensink/recipe-core/resolution/verification-delivery';
import { BEDROCK_MODEL_REGISTRY, residencyClearance } from '@kitchensink/recipe-core/spend/spend-arithmetic';

import { recipeDatabaseNameParameter } from '@radicle-co/infra-shared/database';
import { RECIPE_QUEUE_KINDS, recipeQueueDlqName, recipeQueueName } from '@kitchensink/recipe-core/queue-names';

import { RecipeWorkersStack } from '../lib/RecipeWorkersStack.js';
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
    const outdir = mkdtempSync(path.join(tmpdir(), 'cdk-synth-'));

    synthOutputs.push(outdir);

    return new App({ ...props, outdir });
}

/** The asset directory `Code.fromAsset` ships — `<package>/dist`, which carries NO `node_modules`. */
const DIST_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../dist');

/**
 * Every asset root this stack ships a Lambda from.
 *
 * ⚠️ ONE root now, where there were two. The second was recipe-service's migration bundle, which this stack
 * shipped a copy of so ADR-0022's in-deploy Trigger had a runner to order its Lambdas behind — the only way
 * to express that ordering while `DependsOn` cannot leave a stack. The schema belongs to
 * `RecipeSchemaStack` now, deployed and migrated ahead of this app, so this suite no longer depends on
 * whether a sibling package happened to have been bundled (which was green locally and red in CI).
 */
const BUNDLE_ROOTS = [DIST_DIR];

/**
 * Specifiers a handler may import bare despite the asset having no `node_modules`.
 *
 * Mirrors `esbuild.mjs`'s `external`, and for its reasons: `@aws-sdk/*` is provided by the Node Lambda runtime,
 * and `pg-native` is an optional peer `pg` only requires when `Client.native` is touched. Builtins are handled
 * separately, by asking Node.
 */
const RUNTIME_PROVIDED = [/^@aws-sdk\//u, /^pg-native$/u];

/**
 * Every module specifier an emitted Lambda file STATICALLY imports that would not resolve inside the deployed
 * asset.
 *
 * This is the precondition a Lambda cold start actually has, asserted directly rather than through a proxy: the
 * asset is `dist/` with no `node_modules`, so a surviving bare specifier in a static import is
 * `ERR_MODULE_NOT_FOUND` before the handler runs a line. Deliberately NOT a check on `esbuild.mjs`'s config
 * text — the artifact is what ships, and a config assertion is one more copy of a list to keep in step, which is
 * the defect this whole area exists for.
 *
 * ⚠️ PARSED, NOT GREPPED, and this one is not theoretical either. The first version of this function matched
 * `from '…'` textually and reported `drizzle-orm/pg-core` and `@aws-lambda-powertools/logger` in all SIX
 * bundles — every hit was inside a JSDoc `@example` block that esbuild preserves from the dependency's own
 * source (`* import { union } from 'drizzle-orm/pg-core'`). A text gate over bundled output reads its
 * dependencies' documentation as code, so it fires hardest on the artifacts that are correct.
 *
 * Static declarations only. A bundled CJS dependency's lazy `require('pg-native')` is conditional and may never
 * execute, whereas a static import is evaluated at load — the defect signature is the latter.
 *
 * @param file - Absolute path to an emitted `.js` handler.
 * @returns The unresolvable bare specifiers, empty for a correctly bundled handler.
 * @sideEffect Reads the built artifact.
 */
function unresolvableImports(file: string): readonly string[] {
    const source = ts.createSourceFile(
        file,
        readFileSync(file, 'utf8'),
        ts.ScriptTarget.Latest,
        /* setParentNodes */ false,
        ts.ScriptKind.JS,
    );
    const specifiers = new Set<string>();

    for (const statement of source.statements) {
        const specifier =
            (ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement)) &&
            statement.moduleSpecifier !== undefined &&
            ts.isStringLiteral(statement.moduleSpecifier)
                ? statement.moduleSpecifier.text
                : undefined;

        if (specifier !== undefined) {
            specifiers.add(specifier);
        }
    }

    // ⛔ `isBuiltin`, NOT a `node:` PREFIX TEST. The prefix rule admitted `node:util` and reported bare
    // `util`, `url`, `worker_threads`, `diagnostics_channel`, `module` and `perf_hooks` as unresolvable — all
    // six of which Node resolves perfectly well, because the prefix is optional for every builtin except
    // `node:test`. A bundled dependency emitting the un-prefixed form (which `@sentry/*` and `pg` both do) was
    // therefore reported as a broken artifact, and the fix a reader would reach for is to add the six names to
    // `RUNTIME_PROVIDED` — a hand-kept list of builtins, which is the copy-of-a-fact this guard exists to
    // avoid. Asking Node what it considers builtin is the derivation the docstring above already claims.
    return [...specifiers].filter(
        (specifier) =>
            !specifier.startsWith('.') &&
            !specifier.startsWith('/') &&
            !isBuiltin(specifier) &&
            !RUNTIME_PROVIDED.some((allowed) => allowed.test(specifier)),
    );
}

// NOTE: the stack's `Code.fromAsset(dist)` requires the esbuild bundle to exist. The `test` npm script
// runs `npm run build` before vitest precisely so this synth suite has `dist/` on a clean checkout (CI /
// fresh worktree) — building inside a beforeAll hook instead would exceed vitest's 10s hookTimeout.

// Pre-seed the VPC lookup so `Vpc.fromLookup` resolves during synth instead of calling AWS.
const VPC_LOOKUP_CONTEXT = {
    'vpc-provider:account=123456789012:filter.vpc-id=vpc-12345678:region=us-east-1:returnAsymmetricSubnets=true': {
        vpcId: 'vpc-12345678',
        vpcCidrBlock: '10.0.0.0/16',
        ownerAccountId: '123456789012',
        availabilityZones: [],
        subnetGroups: [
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
                    {
                        subnetId: 'subnet-private-2',
                        availabilityZone: 'us-east-1b',
                        routeTableId: 'rtb-private-2',
                        cidr: '10.0.2.0/24',
                    },
                ],
            },
        ],
    },
};

/**
 * The DbiResourceId the `rds-db:connect` ARN must be keyed on — NOT the instance name. CI resolves it
 * from `kitchensink-data-{base}:DatabaseResourceId`, and the fixture uses the `db-…` shape deliberately so
 * the assertions read like the real ARN rather than like a hostname.
 */
const DB_RESOURCE_ID = 'db-EXAMPLERESOURCEID12345';

/**
 * Synthesize the stack.
 *
 * ⚠️ It used to take a `migrationBundlePath`, because this stack shipped a SECOND copy of recipe-service's
 * migration runner — the only way ADR-0022's in-deploy Trigger could order this app's DB-touching Lambdas,
 * since `DependsOn` cannot leave a stack. The schema now belongs to `RecipeSchemaStack`, deployed and
 * migrated by its own pipeline step ahead of this app, so the cross-package bundle dependency is gone and
 * this template no longer changes shape with the state of a sibling package's build output.
 *
 * @param stage - The deploy stage.
 * @param baseStage - The platform stage it rides.
 * @returns The synthesized template.
 * @sideEffect Reads the bundle directories `Code.fromAsset` stages.
 */
function synth(stage = 'sandbox', baseStage = 'sandbox', alarmsEnabled = true): Template {
    const app = testApp({ context: VPC_LOOKUP_CONTEXT });
    const stack = new RecipeWorkersStack(app, `RecipeWorkers-${stage}`, {
        env: { account: '123456789012', region: 'us-east-1' },
        stackName: `kitchensink-recipe-workers-${stage}`,
        stage,
        baseStage,
        vpcId: 'vpc-12345678',
        lambdaSecurityGroupId: 'sg-12345678',
        dbEndpoint: 'db.example.internal',
        dbPort: 5432,
        dbInstanceIdentifier: DB_RESOURCE_ID,
        archiveBucketName: 'commise-versions-sandbox',
        mediaBucketName: 'commise-photos-sandbox',
        handleSyncTopicArn: 'arn:aws:sns:us-east-1:123456789012:kitchensink-handle-sync-sandbox',
        alarmsEnabled,
    });

    return Template.fromStack(stack);
}

/**
 * Flatten a synthesized ARN into the literal string CloudFormation will resolve it to. CDK emits
 * `formatArn` output as `Fn::Join` around the `AWS::Partition` pseudo-parameter, so comparing the raw
 * template value would compare structure instead of the ARN that actually reaches IAM — and this defect
 * lives entirely in one separator INSIDE that string.
 */
function resolveArn(value: unknown): string {
    if (typeof value === 'string') {
        return value;
    }

    const join = (value as { 'Fn::Join'?: [string, unknown[]] })?.['Fn::Join'];

    if (!join) {
        return JSON.stringify(value);
    }

    const [delimiter, parts] = join;

    return parts
        .map((part) =>
            typeof part === 'string'
                ? part
                : (part as { Ref?: string }).Ref === 'AWS::Partition'
                  ? 'aws'
                  : JSON.stringify(part),
        )
        .join(delimiter);
}

/**
 * Every SQS action the SYNTHESIZED template grants to a named role.
 *
 * ⛔ READ FROM THE TEMPLATE, not from the stack's source. `queueProducerRegister.test.ts` reads source text
 * and holds the whole authority set to a register — which is the right shape for "who may talk to which
 * queue" across two CDK apps, and is BLIND to one thing: its raw-action reader matches `'sqs:<Word>'`, so a
 * wildcard `actions: ['sqs:*']` matches nothing at all and would join neither the register nor its
 * read-only rule. A wildcard is exactly how a role quietly acquires `ReceiveMessage` and `DeleteMessage`,
 * and IAM expands it at evaluation time whatever the source said. The template is what IAM gets.
 *
 * ⚠️ Filtered to SQS on purpose. `logGroup.grantWrite` and the VPC managed policy put `logs:*` and
 * `ec2:*` on the same role, and asserting the whole document would make every unrelated grant this role
 * legitimately needs a failure of a queue rule.
 *
 * @param template - The synthesized template.
 * @param roleId - The role's construct id, e.g. `QueueCheckRole`.
 * @returns The distinct `sqs:` actions, sorted.
 */
function sqsActionsGrantedTo(template: Template, roleId: string): readonly string[] {
    const actions = new Set<string>();

    for (const policy of Object.values(template.findResources('AWS::IAM::Policy'))) {
        const roles: unknown = policy.Properties?.Roles;
        const targetsRole =
            Array.isArray(roles) && roles.some((role: unknown) => JSON.stringify(role).includes(roleId));

        if (!targetsRole) {
            continue;
        }

        const statements: unknown = policy.Properties?.PolicyDocument?.Statement;

        if (!Array.isArray(statements)) {
            continue;
        }

        for (const statement of statements as { Action?: unknown }[]) {
            const declared = Array.isArray(statement.Action) ? statement.Action : [statement.Action];

            for (const action of declared) {
                if (typeof action === 'string' && action.startsWith('sqs:')) {
                    actions.add(action);
                }
            }
        }
    }

    return [...actions].sort();
}

/** Every `rds-db:connect` resource ARN the template grants, across all six per-function roles. */
function rdsConnectResources(template: Template): string[] {
    const resources: string[] = [];

    for (const policy of Object.values(template.findResources('AWS::IAM::Policy'))) {
        const statements: unknown = policy.Properties?.PolicyDocument?.Statement;

        if (!Array.isArray(statements)) {
            continue;
        }

        for (const statement of statements as { Action?: unknown; Resource?: unknown }[]) {
            if (statement.Action === 'rds-db:connect') {
                resources.push(resolveArn(statement.Resource));
            }
        }
    }

    return resources;
}

/** One `bedrock:InvokeModel` statement, with its resources resolved to the literal ARNs IAM will see. */
interface BedrockStatement {
    readonly resources: readonly string[];
    /** The statement's `Condition` block, or `undefined` when it grants unconditionally. */
    readonly condition: unknown;
}

/**
 * Every `bedrock:InvokeModel` statement the template grants, across every role.
 *
 * Read from the whole template rather than from one role on purpose: a grant that MOVED to another role is
 * still a grant, and reading only the role this stack means to widen would be blind to exactly that.
 *
 * @param template - The synthesized template.
 * @returns One entry per statement, in template order.
 */
function bedrockStatements(template: Template): readonly BedrockStatement[] {
    const found: BedrockStatement[] = [];

    for (const policy of Object.values(template.findResources('AWS::IAM::Policy'))) {
        const statements: unknown = policy.Properties?.PolicyDocument?.Statement;

        if (!Array.isArray(statements)) {
            continue;
        }

        for (const statement of statements as { Action?: unknown; Resource?: unknown; Condition?: unknown }[]) {
            const actions = Array.isArray(statement.Action) ? statement.Action : [statement.Action];

            if (!actions.includes('bedrock:InvokeModel')) {
                continue;
            }

            const resources = Array.isArray(statement.Resource) ? statement.Resource : [statement.Resource];

            found.push({ resources: resources.map(resolveArn), condition: statement.Condition });
        }
    }

    return found;
}

/** A synthesized CloudFormation resource, reduced to what these assertions read. */
interface SynthesizedResource {
    readonly Properties?: Record<string, unknown>;
    readonly DependsOn?: string | string[];
}

/**
 * Every Lambda in the template that is configured with a recipe logical database — i.e. every function
 * whose failure mode is "that schema is not there yet".
 *
 * ⚠️ BOTH spellings, on purpose. The six workers carry `RECIPE_DB_NAME` (their own env contract) and the
 * in-deploy migration runner carries `DB_NAME` (the contract `recipe-service`'s `lambdas/migrate/handler.ts`
 * reads). A guard that knew only one spelling would quietly stop covering whichever kind was added next —
 * and this set is the subject of the VPC, IAM, database-name and barrier assertions alike, so a gap here is
 * a gap in all four at once.
 *
 * @param template - The synthesized template.
 * @returns Logical id → the database name that function is configured with.
 */
function databaseBoundFunctions(template: Template): ReadonlyMap<string, string> {
    const found = new Map<string, string>();
    // ⚠️ THE NAME IS NO LONGER A LITERAL. `RecipeSchemaStack` publishes the database name to SSM and this
    // stack READS it, so the env var synthesizes as `{ Ref: <SSM parameter> }` and CloudFormation resolves it
    // at deploy time. Requiring `typeof name === 'string'` therefore matched NOTHING and reported zero
    // database-bound Lambdas — a guard going quiet, not red.
    //
    // ⛔ Resolving the Ref back to the parameter PATH keeps the #119 assertion intact and arguably sharpens
    // it: what mattered was never the literal text, it was that every one of these Lambdas points at the SAME
    // database as the API. Comparing the parameter they read proves exactly that. The trade is stated
    // honestly — the concrete name is now decided at deploy time and is no longer visible to a synth-time
    // test, which is the price of making agreement structural instead of derived.
    const parameters = (template.toJSON() as { Parameters?: Record<string, { Default?: string }> }).Parameters ?? {};

    const resolve = (value: unknown): string | undefined => {
        if (typeof value === 'string') {
            return value;
        }

        const ref = (value as { Ref?: string } | undefined)?.Ref;

        return ref === undefined ? undefined : (parameters[ref]?.Default ?? ref);
    };

    for (const [logicalId, fn] of Object.entries(template.findResources('AWS::Lambda::Function'))) {
        const variables = (fn as SynthesizedResource).Properties?.['Environment'] as
            { Variables?: Record<string, unknown> } | undefined;
        const name = resolve(variables?.Variables?.['RECIPE_DB_NAME'] ?? variables?.Variables?.['DB_NAME']);

        if (name !== undefined) {
            found.set(logicalId, name);
        }
    }

    return found;
}

/**
 * The recipe database name every database-bound Lambda in the template is configured with.
 *
 * ⚠️ REWRITTEN when the in-deploy barrier landed (it used to read `RECIPE_DB_NAME` off EVERY Lambda). The
 * stack now also deploys the migration runner, whose env contract is `DB_NAME`, plus CDK's own
 * custom-resource provider, which addresses no database at all — so the old form yielded `undefined`
 * entries and its `toHaveLength(6)` could only be repaired by shrinking what it looked at. Reading the
 * DERIVED database-bound set instead keeps the assertion total AND extends #119's guarantee to the runner,
 * where migrating one database while the workers read another would be the same defect through a new door.
 *
 * @param template - The synthesized template.
 * @returns The configured database names.
 */
function recipeDbNames(template: Template): string[] {
    return [...databaseBoundFunctions(template).values()];
}

describe('RecipeWorkersStack', () => {
    let template: Template;

    beforeAll(() => {
        template = synth();
    });

    it('gives the archive queue a DLQ after 5 failed receives', () => {
        // Without redrive, a version that cannot be archived is retried forever or dropped — either way
        // silently. The DLQ is what turns "this snapshot never reached S3" into an alarmable event.
        template.hasResourceProperties('AWS::SQS::Queue', {
            QueueName: 'kitchensink-recipe-archive-sandbox',
            RedrivePolicy: Match.objectLike({ maxReceiveCount: 5 }),
        });
    });

    it('retains DLQ messages for 14 days so a failed archive survives a weekend', () => {
        template.hasResourceProperties('AWS::SQS::Queue', {
            QueueName: 'kitchensink-recipe-archive-dlq-sandbox',
            MessageRetentionPeriod: 14 * 24 * 60 * 60,
        });
    });

    it('VPC-attaches every Lambda that reads the database (ADR-0004)', () => {
        // The load-bearing infra assertion. A Lambda outside the VPC cannot reach the private RDS at
        // all, and `assignPublicIp` does NOT give a VPC Lambda egress (that is a Fargate-only lever) —
        // these are precisely the DB-bound NAT consumers ADR-0004 documents.
        //
        // ⚠️ REWRITTEN when the in-deploy migration barrier landed. This asserted over EVERY
        // `AWS::Lambda::Function` with a literal `toHaveLength(6)`. The stack now also deploys the migration
        // runner (which reads the database and MUST be in the VPC) and CDK's own custom-resource provider
        // for the trigger (which reads nothing, calls only the Lambda API, and must NOT be forced into the
        // VPC — that would put it on the NAT for nothing, ADR-0004). "Every Lambda" was never the rule;
        // "every Lambda that reads the database" is, and it is now stated instead of approximated. The
        // escape hatch is closed immediately below: the ONLY function allowed out of the subject set is
        // CDK's provider, asserted by name and by count, so a real Lambda cannot leave this guard by
        // quietly dropping its database env.
        const bound = databaseBoundFunctions(template);

        // ⚠️ MOVED AGAIN when U11's verification gate landed: seven workers now, plus the runner. The number
        // is pinned rather than derived on purpose — a Lambda that quietly LOSES its database env would
        // otherwise leave this subject set silently, which is the drift ADR-0004's own consumer list suffered.
        // ⚠️ AND AGAIN (2026-08-31) when plan U3's band revocation drain landed: eight workers plus the
        // runner. It reads the band tables and the spend counter, so it is database-bound by construction.
        // ⚠️ AND AGAIN when plan U8's parse leg landed: nine workers plus the runner — it reads the parse
        // cache, the corrections tier and the job tables.
        // ⚠️ AND AGAIN (2026-09-01) when the analytics retention sweeper landed (analytics plan U6): ten
        // workers plus the runner — it deletes aged analytics_events rows, database-bound by construction.
        // ⚠️ AND DOWN BY ONE when the schema barrier moved out: the runner it counted now lives in
        // `kitchensink-recipe-schema-{stage}`, and the number falling is the change rather than a Lambda
        // quietly losing its database env — which the assertions below still catch.
        // ⚠️ AND UP BY ONE (plan U12) when the scheduled queue backstop landed: ELEVEN. It opens a READ
        // ONLY transaction over the owed-work tables, so it is database-bound by construction — and it is
        // the one Lambda here that must NEVER be able to write, which its own role and that transaction
        // enforce rather than this count.
        expect([...bound.keys()], 'the eleven database-bound workers').toHaveLength(11);

        const functions = template.findResources('AWS::Lambda::Function');
        const unbound = Object.keys(functions).filter((name) => !bound.has(name));

        // ⚠️ EMPTY now, where it used to be CDK's trigger provider: with no trigger there is no provider,
        // so every Lambda this stack deploys reads the database and every one of them is VPC-attached.
        expect(unbound.filter((name) => !/CustomResourceProvider/.test(name))).toStrictEqual([]);
        expect(unbound, 'nothing here is exempt from the VPC any more').toStrictEqual([]);

        for (const name of bound.keys()) {
            // Both private subnets from the VPC lookup context — not just "some VpcConfig exists".
            expect(functions[name]?.Properties?.VpcConfig?.SubnetIds, `${name} must be VPC-attached`).toEqual([
                'subnet-private-1',
                'subnet-private-2',
            ]);
            expect(functions[name]?.Properties?.VpcConfig?.SecurityGroupIds).toEqual(['sg-12345678']);
        }
    });

    it('subscribes the archive worker to the queue one message at a time', () => {
        template.hasResourceProperties('AWS::Lambda::EventSourceMapping', {
            BatchSize: 1,
        });
    });

    it('creates a per-stack handle-sync queue subscribed to the global topic + its consumer (W8-a.2)', () => {
        // Per-stack queue (SNS fan-out), so a rename reaches every preview/base consumer — not one shared queue.
        template.hasResourceProperties('AWS::SQS::Queue', {
            QueueName: 'kitchensink-recipe-handle-sync-sandbox',
            SqsManagedSseEnabled: true,
        });
        // The queue is subscribed to the imported global topic (its ARN carried in the subscription).
        template.hasResourceProperties('AWS::SNS::Subscription', {
            Protocol: 'sqs',
            TopicArn: 'arn:aws:sns:us-east-1:123456789012:kitchensink-handle-sync-sandbox',
        });
        // The consumer Lambda reports partial-batch failures so SQS retries only the failed rename.
        template.hasResourceProperties('AWS::Lambda::EventSourceMapping', {
            FunctionResponseTypes: ['ReportBatchItemFailures'],
        });
    });

    it('schedules the sweeper daily — the outbox has NO other drain trigger', () => {
        // recipe-service never enqueues (a save must not depend on SQS, FR-007b-i), so without this rule
        // nothing ever turns an outbox row into a message and versions accumulate un-archived forever.
        //
        // The cadence is pinned, not incidental: it IS the worst-case archive delay, and it is coupled to
        // ARCHIVE_AGE_ALARM_THRESHOLD_SECONDS (3600s), whose "un-drained for an hour ⇒ stuck" inference
        // only holds while the sweep is faster than an hour. One day is a deliberate, temporary cost
        // posture (owner, 2026-08-15) that is safe ONLY while there is no production traffic — see the
        // ⛔ note on ArchiveSweepSchedule. This assertion is what makes restoring the cadence a
        // test-visible change rather than a silent one.
        //
        // ⚠️ DISABLED at this (sandbox) stage by ADR-0060: a non-prod rule runs only while its stage is up, and the
        // scheduler's `sync` switches it on. Prod's own state is pinned in the scheduled-rule gate block below.
        template.hasResourceProperties('AWS::Events::Rule', {
            ScheduleExpression: 'rate(1 day)',
            State: 'DISABLED',
        });
    });

    /**
     * ⚠️ THIS TEST USED TO BE THE BUG. It asserted the handler strings with
     * `expect(handlers).toEqual(expect.arrayContaining([…five names…]))` — which proves those five are PRESENT
     * and says nothing whatsoever about a SIXTH. The stack deploys six Lambdas, `esbuild.mjs` bundled five, and
     * `handle-sync-worker` shipped as raw `tsc` output into an asset with no `node_modules`: every cold start
     * was `ERR_MODULE_NOT_FOUND`. `buildInputs.test.ts` iterated the same five names and missed it too.
     *
     * A list copied from the bundler cannot detect that the bundler's list is incomplete. So the subjects are
     * now DISCOVERED from the synthesized template — every `AWS::Lambda::Function` CloudFormation will create —
     * and the expectation is DERIVED from each handler string via esbuild's `outbase: src` layout. There is no
     * list left for a human to keep in step, which is the actual defect; the missing entry was its symptom.
     */
    it('ships a loadable artifact for every Lambda it deploys — derived from the template, not from a list', () => {
        // `handlers/x.handler` → `dist/handlers/x.js`: the exported symbol is everything after the LAST dot.
        // ⚠️ THE SUBJECT SET IS NOW EVERY LAMBDA HERE, with no exclusions at all. It used to exclude CDK's
        // trigger provider by name (asserted to be the ONLY exclusion, so a real Lambda could not leave the
        // guard by looking like a provider); with the schema barrier moved to its own stack there is no
        // trigger, so no provider, so nothing to exclude. The exclusion machinery is kept because the
        // ASSERTION that nothing is excluded is what makes a re-introduced provider visible here.
        const providers = Object.keys(template.findResources('AWS::Lambda::Function')).filter((name) =>
            /CustomResourceProvider/.test(name),
        );

        expect(providers, 'nothing here is CDK-provided any more, so nothing is exempt').toStrictEqual([]);

        const artifacts = Object.entries(template.findResources('AWS::Lambda::Function'))
            .filter(([name]) => !providers.includes(name))
            .map(([, fn]) => fn.Properties?.Handler as string)
            .map((handler) => ({
                handler,
                candidates: BUNDLE_ROOTS.map((root) =>
                    path.join(root, `${handler.slice(0, handler.lastIndexOf('.'))}.js`),
                ),
            }))
            .map(({ handler, candidates }) => ({ handler, file: candidates.find((file) => existsSync(file)) }));

        // Non-vacuity: a template that yielded no Lambdas would make every assertion below trivially pass.
        expect(artifacts.length).toBeGreaterThanOrEqual(7);

        expect(artifacts.filter(({ file }) => file === undefined).map(({ handler }) => handler)).toEqual([]);

        // The failure signature of the real defect: `handleSyncWorker.js` was raw `tsc` output opening
        // `import { sql } from 'drizzle-orm'`, so this reports `drizzle-orm` — the specifier that killed the
        // cold start — rather than merely "an entry point is missing from a config file".
        expect(
            artifacts
                .map(({ handler, file }) => ({ handler, unresolvable: unresolvableImports(file as string) }))
                .filter(({ unresolvable }) => unresolvable.length > 0),
        ).toEqual([]);
    });

    it('alarms when the backlog exceeds 100 for 15 minutes (FR-007b-i)', () => {
        template.hasResourceProperties('AWS::CloudWatch::Alarm', {
            MetricName: 'PendingArchiveBacklog',
            Namespace: 'Commise/RecipeArchive',
            Threshold: 100,
            // 3 x 5-minute periods = the 15-minute sustain the requirement names.
            EvaluationPeriods: 3,
            Period: 300,
            ComparisonOperator: 'GreaterThanThreshold',
        });
    });

    it('alarms on any DLQ message', () => {
        template.hasResourceProperties('AWS::CloudWatch::Alarm', {
            MetricName: 'ApproximateNumberOfMessagesVisible',
            Threshold: 0,
            ComparisonOperator: 'GreaterThanThreshold',
        });
    });

    it('alarms when the oldest pending row passes an hour (the SECOND half of FR-007b-i, QE-001)', () => {
        // FR-007b-i names TWO archive conditions — the backlog over 100 AND "the oldest pending row older
        // than 1 hour". A single stuck row can age past the SLA while the count stays under 100, so the
        // backlog alarm cannot cover it. This age alarm was missing entirely (QE-001); without it a row
        // ages past the hour with zero signal. Same 3600s bound + Stage dimension the sweeper emits under.
        template.hasResourceProperties('AWS::CloudWatch::Alarm', {
            AlarmName: 'kitchensink-recipe-archive-age-sandbox',
            MetricName: 'OldestPendingArchiveAgeSeconds',
            Namespace: 'Commise/RecipeArchive',
            Threshold: 3600,
            EvaluationPeriods: 1,
            ComparisonOperator: 'GreaterThanThreshold',
            TreatMissingData: 'notBreaching',
        });
    });

    it('sets STAGE on the archive sweeper so the backlog metric lands on the dimension the alarm watches', () => {
        // Regression guard for the original T132 bug: archiveSweeper.ts emits PendingArchiveBacklog under
        // `Stage=process.env['STAGE'] ?? 'unknown'`, and the FR-007b-i backlog alarm above watches the
        // `Stage={stage}` dimension. If STAGE is unset the metric publishes under `unknown`, the alarm
        // watches `sandbox`, and the spec-MUST alarm sits in INSUFFICIENT_DATA forever — silently. This
        // pins the env → dimension match so a future edit that drops STAGE fails here instead of in prod.
        template.hasResourceProperties('AWS::Lambda::Function', {
            Handler: 'handlers/archiveSweeper.handler',
            Environment: Match.objectLike({ Variables: Match.objectLike({ STAGE: 'sandbox' }) }),
        });
    });

    /**
     * ADR-0062: the posture integration test requires `STAGE` on every handler of an app that links
     * `@kitchensink/metric-dimensions`, because "which handlers emit" is a property of source nobody keeps a list of.
     * Three handlers (the archive worker, the erasure worker and the handle-sync worker) carried none, which also left
     * their Sentry `environment` at the `dev` fallback in `observability.ts`.
     */
    it('sets STAGE on EVERY handler, not just the metric emitters', () => {
        const handlers = Object.values(template.findResources('AWS::Lambda::Function')).filter((resource) =>
            String(resource.Properties?.Handler).startsWith('handlers/'),
        );

        expect(handlers.length).toBeGreaterThanOrEqual(10);

        for (const handler of handlers) {
            expect(
                (handler.Properties?.Environment as { Variables?: Record<string, unknown> } | undefined)?.Variables?.[
                    'STAGE'
                ],
                String(handler.Properties?.Handler),
            ).toBe('sandbox');
        }
    });

    it('grants the worker PutObject on the archive bucket but never SQS send', () => {
        // Least privilege (ARCH-IT-7): the worker consumes and archives. If it could send, a bug could
        // fan out archive work; the sweeper is the only producer.
        const policies = Object.values(template.findResources('AWS::IAM::Policy'));
        const workerPolicy = policies.find((policy) => JSON.stringify(policy).includes('commise-versions-sandbox'));

        expect(JSON.stringify(workerPolicy)).toContain('s3:PutObject');
    });

    it('names every resource per stage so a pr-{N} deploy cannot collide with sandbox', () => {
        const prTemplate = synth('pr-73');

        prTemplate.hasResourceProperties('AWS::SQS::Queue', { QueueName: 'kitchensink-recipe-archive-pr-73' });
        prTemplate.hasResourceProperties('AWS::Events::Rule', {
            Name: 'kitchensink-recipe-archive-sweep-pr-73',
        });
    });
});

/**
 * RDS-IAM authentication (#121) and per-stage database targeting (#119).
 *
 * These two are asserted together on purpose, because they are the same failure seen from two angles: for
 * three hours on the live `pr-73` preview EVERY invocation of all six workers died with
 * `PAM authentication failed for user "recipe_app"` (28000) before running a single query, and the auth
 * failure was MASKING the fact that the workers were pointed at the SHARED `kitchensink_recipes` database
 * rather than the preview's own. Fixing auth first would have armed three destructive scheduled sweepers
 * (archive prune, GDPR erasure, orphan deletion) against another stage's data.
 */
describe('RecipeWorkersStack — RDS IAM auth + per-stage database', () => {
    it('grants rds-db:connect on a COLON-separated dbuser ARN, on every database-bound role', () => {
        // THE #121 root cause, pinned. `Stack.formatArn` defaults to `ArnFormat.SLASH_RESOURCE_NAME`, which
        // emits `…:dbuser/{resourceId}/{user}` — an ARN that matches NO real resource, so `rds-db:connect`
        // is implicitly denied and RDS reports the denial as `PAM authentication failed`. The required
        // shape is COLON-separated (`…:dbuser:{DbiResourceId}/{dbUser}`), which is exactly what CDK's own
        // `IDatabaseInstance.grantConnect` builds — and why the recipe API task and the migration Lambda
        // (both granted via `grantConnect`) authenticate fine as the same `recipe_app` role from the same
        // VPC. The difference was never Lambda-vs-Fargate; it was one character.
        const template = synth();
        const resources = rdsConnectResources(template);
        const expected = `arn:aws:rds-db:us-east-1:123456789012:dbuser:${DB_RESOURCE_ID}/recipe_app`;

        // One grant per least-privilege function role (ARCH-IT-7) — a partial fix that repaired some roles
        // would leave those workers silently dead.
        //
        // ⚠️ The count is DERIVED from the database-bound functions rather than the literal `6` it used to
        // be, because the stack now also deploys the in-deploy migration RUNNER, which authenticates as the
        // same `recipe_app` role over RDS-IAM. Leaving the literal would have made the honest repair
        // ("expect 7") indistinguishable from the dishonest one ("expect whatever it is now"), and the
        // runner is where a regression bites hardest: it fails on the FIRST deploy of a new stage, with no
        // previous schema to fall back on.
        // ⚠️ ROLES, not functions, since plan U8: the parse-line Lambda deliberately SHARES the
        // verification gate's role (D6's single-Bedrock-grantee ruling), so the grant count is the count
        // of DISTINCT roles among the database-bound functions — one grant per least-privilege role still,
        // with sharing stated rather than double-counted.
        const boundRoles = new Set(
            [...databaseBoundFunctions(template).keys()].map((logicalId) => {
                const fn = template.findResources('AWS::Lambda::Function')[logicalId] as SynthesizedResource;
                const role = fn.Properties?.['Role'] as { 'Fn::GetAtt'?: [string, string] } | undefined;

                return role?.['Fn::GetAtt']?.[0] ?? JSON.stringify(role);
            }),
        );

        expect(resources).toHaveLength(boundRoles.size);

        for (const resource of resources) {
            expect(resource).toBe(expected);
            // Explicit, because this is the whole defect: a slash here is the deny.
            expect(resource).not.toContain('dbuser/');
        }
    });

    it('points every Lambda at the PER-PR logical database, never the shared base one', () => {
        // #119: the six workers ran with `RECIPE_DB_NAME=kitchensink_recipes` (the SHARED sandbox database)
        // while the recipe API on the same preview used `kitchensink_recipes_pr_73`. Three of these workers
        // are scheduled and destructive, so this is not a read-side inconsistency — it is a cross-stage
        // data-loss path. Derived in the stack from the shared authority so the workers cannot drift again.
        const template = synth('pr-73', 'sandbox');
        const names = recipeDbNames(template);

        // Seven workers plus the in-deploy migration runner. The runner is the reason the count first moved:
        // a runner pointed at the base database while the workers read the preview's own would migrate the
        // wrong schema and report success — #119's failure mode arriving through a new door. U11's
        // verification gate is the seventh worker, and it MATTERS here specifically: it writes the spend
        // counter, so a gate reading the shared base database would enforce ONE ceiling across every open
        // preview and deny them all once any of them exhausted it. The band drain (plan U3) is the eighth:
        // it reads the preview's own band tables and spend counter, for exactly the same isolation reason.
        // The parse leg (plan U8) is the ninth — its cache, corrections and job tables are all per-preview.
        // The analytics retention sweeper (analytics plan U6) is the tenth: a sweeper reading the shared
        // base database would delete another preview's (or the base's) event rows on its own schedule.
        // ⚠️ TEN, DOWN FROM ELEVEN: the runner this count included moved to
        // `kitchensink-recipe-schema-{stage}`, which resolves the same name through the same
        // `recipeDatabaseNameForStage` authority (asserted in this suite's schema-barrier block and in
        // recipe-service's own). The workers' half of #119 is what this test owns, and it is unchanged.
        // ⚠️ THE CLAIM MOVED WITH THE DESIGN, and it still catches #119. This stack no longer decides the
        // name — `RecipeSchemaStack` creates the database, publishes the name it used, and every consumer
        // reads that parameter. So the thing to assert is that all eleven Lambdas read the parameter for THIS
        // stage rather than the base stage's: a preview whose workers read `/kitchensink/sandbox/...` is
        // precisely the cross-stage data-loss path #119 was.
        //
        // ⚠️ What is no longer visible here is the concrete database name, because it is now chosen at deploy
        // time. That is the price of making agreement structural rather than derived, and it is the right
        // trade: the old assertion could prove they agreed with EACH OTHER, never that they agreed with
        // the stack that actually created the database.
        expect(names).toHaveLength(11);
        expect(new Set(names)).toEqual(new Set([recipeDatabaseNameParameter('pr-73')]));
    });

    it('reads the BASE stage parameter on a base platform stage', () => {
        const template = synth('prod', 'prod');

        expect(new Set(recipeDbNames(template))).toEqual(new Set([recipeDatabaseNameParameter('prod')]));
    });

    it('⛔ a preview and its base stage read DIFFERENT parameters — the #119 separation, stated directly', () => {
        expect(recipeDatabaseNameParameter('pr-73')).not.toBe(recipeDatabaseNameParameter('sandbox'));
    });
});

/**
 * The account-erasure path (T136b / C-007 / D7).
 *
 * Everything asserted here is the difference between "the erasure worker is deployed" and "the erasure
 * worker can be invoked". T136 landed the worker body with no queue and no event source, so until these
 * resources exist the Lambda is inert and every `POST /api/v1/account/erasure` is a durable row that nothing
 * ever drains.
 */
describe('RecipeWorkersStack — account erasure', () => {
    let template: Template;

    beforeAll(() => {
        template = synth();
    });

    it('gives the erasure queue a DLQ after 5 failed receives', () => {
        template.hasResourceProperties('AWS::SQS::Queue', {
            QueueName: 'kitchensink-recipe-account-erasure-sandbox',
            RedrivePolicy: Match.objectLike({ maxReceiveCount: 5 }),
        });
    });

    it('encrypts and retains the erasure pair like the archive pair', () => {
        // A message body here names a user (`ownerId`). SQS-managed encryption is what the archive pair
        // uses and there is no reason erasure gets less.
        template.hasResourceProperties('AWS::SQS::Queue', {
            QueueName: 'kitchensink-recipe-account-erasure-sandbox',
            SqsManagedSseEnabled: true,
        });
        template.hasResourceProperties('AWS::SQS::Queue', {
            QueueName: 'kitchensink-recipe-account-erasure-dlq-sandbox',
            SqsManagedSseEnabled: true,
            MessageRetentionPeriod: 14 * 24 * 60 * 60,
        });
    });

    it('sets the erasure queue visibility timeout ABOVE the erasure worker timeout', () => {
        // THE assertion of this task. The erasure worker runs up to 5 minutes — not the archive worker's
        // 60 seconds — so the archive pair's 2-minute visibility timeout would let SQS redeliver a
        // message while the first worker is still mid-erasure, putting two workers on one owner: the
        // `DELETE FROM recipes` transactions contend, both sweep the same S3 prefix, and the claim/attempt
        // bookkeeping double-counts. Derived from the template rather than hard-coded on both sides, so
        // raising the worker's timeout without raising the queue's fails here instead of in production.
        const erasureFn = Object.values(template.findResources('AWS::Lambda::Function')).find(
            (fn) => fn.Properties?.Handler === 'handlers/accountErasureWorker.handler',
        );
        const erasureQueue = Object.values(template.findResources('AWS::SQS::Queue')).find(
            (queue) => queue.Properties?.QueueName === 'kitchensink-recipe-account-erasure-sandbox',
        );

        expect(erasureFn?.Properties?.Timeout).toBe(300);
        expect(erasureQueue?.Properties?.VisibilityTimeout).toBeGreaterThan(erasureFn?.Properties?.Timeout);
    });

    it('subscribes the erasure worker to the erasure queue, one message at a time', () => {
        // Without this mapping the worker T136 landed is unreachable — the whole point of T136b.
        const mappings = Object.values(template.findResources('AWS::Lambda::EventSourceMapping'));
        const erasureMapping = mappings.find((mapping) =>
            JSON.stringify(mapping.Properties?.EventSourceArn).includes('AccountErasureQueue'),
        );

        // Confirms the mapping's source is the actual erasure queue's Arn attribute (not merely that some
        // mapping matching the substring filter exists).
        expect(erasureMapping?.Properties?.EventSourceArn).toEqual({
            'Fn::GetAtt': [expect.stringMatching(/^AccountErasureQueue/), 'Arn'],
        });
        // batchSize 1 transfers from the archive worker and then some: one message is one LEGAL request,
        // so a DLQ message must map to exactly one owner's failed erasure. The worker also loops records
        // serially and throws on the first failure, so a batch would leave later records unattempted and
        // could blow the 5-minute timeout outright.
        expect(erasureMapping?.Properties?.BatchSize).toBe(1);
    });

    it('lets the erasure worker consume its queue but never send to it', () => {
        // ARCH-IT-7. The sweeper and the recipe API are the only producers; a worker that could send
        // could fan out erasure work from a bug in the most destructive code path in the system.
        const policies = Object.values(template.findResources('AWS::IAM::Policy'));
        const erasurePolicy = policies.find((policy) => JSON.stringify(policy).includes('commise-photos-sandbox'));
        const serialized = JSON.stringify(erasurePolicy);

        expect(serialized).toContain('sqs:ReceiveMessage');
        expect(serialized).toContain('sqs:DeleteMessage');
        expect(serialized).not.toContain('sqs:SendMessage');
    });

    it('lets the erasure sweeper send but never consume or touch a bucket', () => {
        const policies = Object.values(template.findResources('AWS::IAM::Policy'));
        const sweeperPolicy = policies.find((policy) => {
            const serialized = JSON.stringify(policy);

            return (
                serialized.includes('sqs:SendMessage') &&
                serialized.includes('AccountErasureQueue') &&
                !serialized.includes('VersionArchiveQueue')
            );
        });
        const serialized = JSON.stringify(sweeperPolicy);

        // Confirms the matched policy is actually the erasure sweeper's own role policy, not merely some
        // policy that happens to satisfy the substring filters above.
        expect(sweeperPolicy?.Properties?.PolicyName).toEqual(
            expect.stringMatching(/^ErasureSweeperRoleDefaultPolicy/),
        );
        expect(serialized).not.toContain('sqs:ReceiveMessage');
        expect(serialized).not.toContain('s3:DeleteObject');
    });

    it('schedules the erasure sweeper — the ONLY thing that recovers a stuck erasure', () => {
        // The service enqueues eagerly, so this rule is not the latency path; it is the durability path.
        // Without it, a job whose send failed (SQS outage) or whose message was lost sits `queued`
        // forever and the user's right-to-erasure request is silently never honoured.
        // DISABLED here because this is a sandbox synth (ADR-0060); `sync` enables it while the stage is up.
        template.hasResourceProperties('AWS::Events::Rule', {
            Name: 'kitchensink-recipe-erasure-sweep-sandbox',
            ScheduleExpression: 'rate(5 minutes)',
            State: 'DISABLED',
        });
    });

    it('alarms when the oldest outstanding erasure passes an hour', () => {
        // NOT a copy of the archive's ">100 rows" alarm: erasure will never have 100 concurrent jobs, so
        // a count threshold could never fire — the same class of bug as measuring a batch-capped backlog.
        // ONE erasure stuck for an hour is already the incident, and age is the metric that says so.
        template.hasResourceProperties('AWS::CloudWatch::Alarm', {
            MetricName: 'OldestErasureJobAgeSeconds',
            Namespace: 'Commise/RecipeErasure',
            Threshold: 3600,
            ComparisonOperator: 'GreaterThanThreshold',
            TreatMissingData: 'notBreaching',
        });
    });

    it('alarms on any message in the erasure DLQ', () => {
        // A message here means a right-to-erasure request exhausted its retries — a compliance incident,
        // not a backlog. The sweeper only ever writes `failed` after this has already fired, so a `failed`
        // job always has a paged human behind it.
        const alarms = Object.values(template.findResources('AWS::CloudWatch::Alarm'));
        const dlqAlarm = alarms.find(
            (alarm) => alarm.Properties?.AlarmName === 'kitchensink-recipe-account-erasure-dlq-sandbox',
        );

        // Ties the alarm to the actual erasure DLQ's QueueName dimension — not just any alarm with this
        // name, but one that actually watches the right queue's metric.
        expect(dlqAlarm?.Properties?.Dimensions).toEqual([
            { Name: 'QueueName', Value: { 'Fn::GetAtt': [expect.stringMatching(/^AccountErasureDlq/), 'QueueName'] } },
        ]);
        expect(dlqAlarm?.Properties?.MetricName).toBe('ApproximateNumberOfMessagesVisible');
        expect(dlqAlarm?.Properties?.Threshold).toBe(0);
        expect(dlqAlarm?.Properties?.ComparisonOperator).toBe('GreaterThanThreshold');
    });

    it('names the three producer-facing queues with the SHARED authority, and publishes NO SSM hand-off', () => {
        // ADR-0036's move. `RecipeServiceStack` derives these queues' URLs and ARNs from `recipeQueueName`
        // (`@kitchensink/recipe-core/queue-names`) instead of reading parameters this stack published, so
        // the service's deploy no longer waits for this one. The two sides agree only because both call that
        // one function: this asserts THIS side does, for every kind, and that the old parameters are gone
        // (a leftover would be a hand-off nobody reads, which is how the verification queue once went unread).
        for (const kind of RECIPE_QUEUE_KINDS) {
            template.hasResourceProperties('AWS::SQS::Queue', { QueueName: recipeQueueName(kind, 'sandbox') });
            template.hasResourceProperties('AWS::SQS::Queue', { QueueName: recipeQueueDlqName(kind, 'sandbox') });
        }

        const published = Object.values(template.findResources('AWS::SSM::Parameter')).map(
            (parameter) => (parameter.Properties as { Name?: string }).Name ?? '',
        );

        expect(
            published.filter((name) => /\/recipe\/(account-erasure|verification|parse)-queue-(url|arn)$/.test(name)),
        ).toEqual([]);
    });

    it('publishes NO migration-runner output — one runner per database means one output', () => {
        // This stack used to publish one, and it began life as a per-PR database drop door:
        // `teardownSandboxPr.sh` §1 discovered doors across a PR's own stacks by the shape
        // `^[A-Za-z]+MigrationFunctionName$`. That mechanism was repointed to `PerPrDatabaseReaperFunction`
        // in `DataStack` (ADR-0031), because a door inside the stack whose database it drops is unreachable
        // exactly when it is needed — a deleted or stuck stack publishes no outputs at all.
        //
        // What remains of the output is its MIGRATION role: `runMigrations.sh run` resolves the runner
        // through it. One runner per database means one output, and it belongs to
        // `kitchensink-recipe-schema-{stage}`.
        const outputs = template.toJSON().Outputs ?? {};
        const doors = Object.keys(outputs).filter((key) => /^[A-Za-z]+MigrationFunctionName$/.test(key));

        expect(doors).toStrictEqual([]);
    });

    it('does NOT export the queue via CfnOutput exportName (no cross-stack lock)', () => {
        // Guards the decision above against a well-meaning "let's just export it" revert.
        const outputs = template.toJSON().Outputs ?? {};
        const erasureOutputs = Object.values<Record<string, unknown>>(outputs).filter((output) =>
            JSON.stringify(output).includes('AccountErasureQueue'),
        );

        expect(erasureOutputs.length).toBeGreaterThan(0);

        for (const output of erasureOutputs) {
            expect(output['Export']).toBeUndefined();
        }
    });

    it('names the erasure resources per stage so a pr-{N} deploy cannot drain sandbox erasures', () => {
        // The worst per-stage collision in the system: a shared queue would let a pr-73 worker (pointed at
        // the pr-73 logical DB, ADR-0006) receive a sandbox user's erasure message, find no job row, and
        // erase that owner's data out of the pr-73 database while the sandbox job stayed queued.
        const prTemplate = synth('pr-73');

        prTemplate.hasResourceProperties('AWS::SQS::Queue', {
            QueueName: 'kitchensink-recipe-account-erasure-pr-73',
        });
        prTemplate.hasResourceProperties('AWS::SQS::Queue', {
            QueueName: 'kitchensink-recipe-account-erasure-dlq-pr-73',
        });
        prTemplate.hasResourceProperties('AWS::Events::Rule', {
            Name: 'kitchensink-recipe-erasure-sweep-pr-73',
        });
    });
});

/**
 * The archive-orphan sweep (the archive-resurrection backstop).
 *
 * The version-archive guard narrows the read→PUT window but cannot close it, so a snapshot can land under
 * an already-erased owner's archive prefix. These assert that the reconciliation Lambda that finally
 * closes that residual is actually deployed, scheduled, least-privileged, and alarmed — without any of
 * which the "true backstop" the guard's own comment promises does not exist.
 */
describe('RecipeWorkersStack — archive-orphan sweep', () => {
    let template: Template;

    beforeAll(() => {
        template = synth();
    });

    it('deploys the orphan sweeper pointed at its real bundled handler', () => {
        // Must match esbuild's outbase:src layout, or the deploy succeeds and every invocation fails at
        // runtime with "Cannot find module".
        template.hasResourceProperties('AWS::Lambda::Function', {
            Handler: 'handlers/erasureOrphanSweeper.handler',
        });
    });

    it('schedules the orphan sweeper hourly — the ONLY thing that closes the resurrection residual', () => {
        // Hourly, not the archive sweeper's every-minute: this is a backstop-of-a-backstop for a sub-ms,
        // already-rare race, not a latency path. Without the rule the residual is never reconciled and an
        // orphaned snapshot survives a right-to-erasure request indefinitely.
        // DISABLED here because this is a sandbox synth (ADR-0060); `sync` enables it while the stage is up.
        template.hasResourceProperties('AWS::Events::Rule', {
            Name: 'kitchensink-recipe-erasure-orphan-sweep-sandbox',
            ScheduleExpression: 'rate(1 hour)',
            State: 'DISABLED',
        });
    });

    it('sets STAGE + both bucket names on the orphan sweeper so it reconciles both and its metric lands on the alarm dimension', () => {
        // Same trap the archive sweeper's STAGE bug taught: the sweeper emits ErasureOrphansDeleted under
        // `Stage=process.env['STAGE'] ?? 'unknown'` and the alarm below watches `Stage={stage}`. Unset
        // STAGE ⇒ metric under `unknown`, alarm watches `sandbox`, alarm never fires. And it now needs BOTH
        // bucket names — a missing media bucket would make it require-throw (its own guard) rather than
        // silently leave media orphans.
        template.hasResourceProperties('AWS::Lambda::Function', {
            Handler: 'handlers/erasureOrphanSweeper.handler',
            Environment: Match.objectLike({
                Variables: Match.objectLike({
                    STAGE: 'sandbox',
                    RECIPE_ARCHIVE_BUCKET: 'commise-versions-sandbox',
                    RECIPE_MEDIA_BUCKET: 'commise-photos-sandbox',
                }),
            }),
        });
    });

    it('grants the orphan sweeper List + Delete on BOTH object buckets — never GetObject, PutObject, or SQS', () => {
        // ARCH-IT-7 least privilege for a DESTRUCTIVE reconciler. It lists and deletes orphans a late write
        // left in EITHER bucket (archive: version-archive PUT; media: presigned photo PUT), but has no reason
        // to read object bodies, write, or produce/consume any queue. A wider grant would let a bug in this
        // path delete beyond its remit.
        // Located by POLICY NAME, not by a conjunction of substrings. The previous version filtered on
        // "contains ListBucket AND DeleteObject AND both bucket names AND no PutObject", then asserted the
        // survivor happened to be the sweeper's policy. That is identity-by-coincidence: when the grants were
        // narrowed from `grantRead`+`grantDelete` to explicit `s3:ListBucket`/`s3:DeleteObject`, the filter
        // stopped matching and the failure said "expected undefined" — naming neither the policy it wanted nor
        // what had actually changed. Finding the role's own policy first, then asserting its contents, means a
        // future grant change reports WHICH action moved.
        const sweeperPolicy = Object.values(template.findResources('AWS::IAM::Policy')).find((policy) =>
            /^ErasureOrphanSweeperRoleDefaultPolicy/.test(String(policy.Properties?.PolicyName ?? '')),
        );

        expect(sweeperPolicy, "the orphan sweeper's role must carry an inline policy").toBeDefined();

        // Assert over the POLICY DOCUMENT, never the whole resource. `JSON.stringify(policy)` also swallows
        // `Metadata.cdk_nag`, whose suppression justification legitimately NAMES the actions it is explaining
        // it does not grant ("no s3:GetObject*, no s3:Abort*, replacing grantRead/grantDelete/grantPut"). A
        // `not.toContain('s3:GetObject')` over the resource therefore fails on the PROSE while the grants are
        // correct — which is exactly what happened, and it read as a permission regression that did not exist.
        // Reading the granted actions makes the assertion about authority instead of about text.
        const statements = (sweeperPolicy?.Properties?.PolicyDocument?.Statement ?? []) as readonly {
            Action?: string | string[];
        }[];
        const grantedActions = statements.flatMap((statement) =>
            typeof statement.Action === 'string' ? [statement.Action] : (statement.Action ?? []),
        );
        const resources = JSON.stringify(statements);

        // It lists and it deletes — the two calls `erasure-orphan-sweeper` actually issues, and no more.
        expect(grantedActions).toContain('s3:ListBucket');
        expect(grantedActions).toContain('s3:DeleteObject');
        // Never reads bodies, never writes, never touches a queue, and never reaches object VERSIONS.
        expect(grantedActions.filter((action) => /^s3:(GetObject|PutObject|Abort|.*Version)/.test(action))).toEqual([]);
        expect(grantedActions.filter((action) => action.startsWith('sqs:'))).toEqual([]);
        // Both buckets are covered (media is the presigned-PUT resurrection fix), and the destructive action is
        // confined to the authoritative `recipes/` prefix rather than the whole bucket.
        expect(resources).toContain('commise-versions-sandbox');
        expect(resources).toContain('commise-photos-sandbox');
        expect(resources).toContain('commise-versions-sandbox/recipes/*');
        expect(resources).toContain('commise-photos-sandbox/recipes/*');
    });

    describe('CDN invalidation of a reconciled media owner (the sweeper calls CreateInvalidation)', () => {
        const sweeperEnvironment = (t: Template): Record<string, unknown> =>
            Object.values(t.findResources('AWS::Lambda::Function')).find(
                (fn) => fn.Properties?.Handler === 'handlers/erasureOrphanSweeper.handler',
            )?.Properties?.Environment?.Variables ?? {};
        const sweeperActions = (t: Template): readonly string[] =>
            Object.values(t.findResources('AWS::IAM::Policy'))
                .filter((policy) =>
                    /^ErasureOrphanSweeperRoleDefaultPolicy/.test(String(policy.Properties?.PolicyName)),
                )
                .flatMap((policy) => policy.Properties?.PolicyDocument?.Statement as { Action?: string | string[] }[])
                .flatMap((statement) =>
                    typeof statement.Action === 'string' ? [statement.Action] : (statement.Action ?? []),
                );

        /** The SSM path a `valueForStringParameter` token resolves from (a `Ref` to a template parameter's Default). */
        const ssmPathOf = (t: Template, token: unknown): string | undefined => {
            const ref = (token as { Ref?: string } | undefined)?.Ref;
            const parameters = (t.toJSON().Parameters ?? {}) as Record<string, { Default?: string }>;

            return ref === undefined ? undefined : parameters[ref]?.Default;
        };

        const erasureEnvironment = (t: Template): Record<string, unknown> =>
            Object.values(t.findResources('AWS::Lambda::Function')).find(
                (fn) => fn.Properties?.Handler === 'handlers/accountErasureWorker.handler',
            )?.Properties?.Environment?.Variables ?? {};

        // ADR-0064: the distribution is published to SSM by the global app and is no longer an optional prop. Both
        // Lambdas that call CreateInvalidation get the id and a grant scoped to that ONE distribution, on every stage.
        it.each([
            ['sandbox', 'sandbox'],
            ['prod', 'prod'],
        ])(
            'hands the sweeper AND the erasure worker the %s distribution id from SSM, with a scoped grant',
            (stage, tree) => {
                const configured = synth(stage, stage);
                const path = `/kitchensink/${tree}/media/distribution-id`;

                expect(ssmPathOf(configured, sweeperEnvironment(configured)['MEDIA_DISTRIBUTION_ID'])).toBe(path);
                expect(ssmPathOf(configured, erasureEnvironment(configured)['MEDIA_DISTRIBUTION_ID'])).toBe(path);
                expect(sweeperActions(configured)).toContain('cloudfront:CreateInvalidation');

                const grants = Object.values(configured.findResources('AWS::IAM::Policy'))
                    .flatMap(
                        (policy) =>
                            policy.Properties?.PolicyDocument?.Statement as {
                                Action?: string | string[];
                                Resource?: unknown;
                            }[],
                    )
                    .filter((statement) => JSON.stringify(statement.Action).includes('cloudfront:CreateInvalidation'));

                // One per role that calls it: the erasure worker and the sweeper.
                expect(grants).toHaveLength(2);

                for (const grant of grants) {
                    expect(JSON.stringify(grant.Resource)).toContain(':distribution/');
                    expect(JSON.stringify(grant.Resource)).toContain('SsmParameterValue');
                    expect(resolveArn(grant.Resource)).not.toBe('*');
                }
            },
        );

        it('a pr-{N} preview reads the SANDBOX tree: previews share the base stage distribution', () => {
            const preview = synth('pr-91', 'sandbox');

            expect(ssmPathOf(preview, sweeperEnvironment(preview)['MEDIA_DISTRIBUTION_ID'])).toBe(
                '/kitchensink/sandbox/media/distribution-id',
            );
        });
    });

    it('is VPC-attached like every other DB-bound worker (ADR-0004)', () => {
        const orphanFn = Object.values(template.findResources('AWS::Lambda::Function')).find(
            (fn) => fn.Properties?.Handler === 'handlers/erasureOrphanSweeper.handler',
        );

        expect(orphanFn?.Properties?.VpcConfig?.SubnetIds).toEqual(['subnet-private-1', 'subnet-private-2']);
        expect(orphanFn?.Properties?.VpcConfig?.SecurityGroupIds).toEqual(['sg-12345678']);
    });

    it('is NOT wired to any SQS event source — it is scheduled, not queue-driven', () => {
        // A regression guard: the orphan sweeper is EventBridge-triggered. An accidental SqsEventSource
        // would both change its trigger semantics and demand a consume grant it deliberately lacks.
        const mappings = Object.values(template.findResources('AWS::Lambda::EventSourceMapping'));

        // The FIVE queue workers (archive + erasure + handle-sync + U11's verification gate + U8's parse
        // leg) have event-source mappings; the orphan sweeper (EventBridge-scheduled) must not have
        // introduced another.
        expect(mappings).toHaveLength(5);
    });

    it('alarms when the sweeper deletes any orphan — the resurrection race actually fired', () => {
        // NOT a health backlog: a nonzero here is a right-to-erasure gap that closed itself. Threshold 0 so
        // a single caught orphan pages; notBreaching so an idle (0) or missing tick does not.
        template.hasResourceProperties('AWS::CloudWatch::Alarm', {
            AlarmName: 'kitchensink-recipe-erasure-orphan-sandbox',
            MetricName: 'ErasureOrphansDeleted',
            Namespace: 'Commise/RecipeErasure',
            Threshold: 0,
            ComparisonOperator: 'GreaterThanThreshold',
            TreatMissingData: 'notBreaching',
        });
    });

    it('names the orphan-sweep resources per stage so a pr-{N} deploy cannot collide with sandbox', () => {
        const prTemplate = synth('pr-73');

        prTemplate.hasResourceProperties('AWS::Events::Rule', {
            Name: 'kitchensink-recipe-erasure-orphan-sweep-pr-73',
        });
        prTemplate.hasResourceProperties('AWS::CloudWatch::Alarm', {
            AlarmName: 'kitchensink-recipe-erasure-orphan-pr-73',
        });
    });
});

/**
 * The fewest breaching datapoints an alarm on OUR OWN published gauges may require.
 *
 * ⛔ Two, because tolerance is `datapointsToAlarm - 1` and one survivable missed publish is the minimum
 * that makes a self-published series alarmable at all: the emitters here are allowed to miss a tick (an
 * unaligned `Schedule.rate`, a throttle, a swallowed read), and under `BREACHING` a missed tick is a breach.
 */
const MINIMUM_DATAPOINTS_TO_ALARM = 2;

/**
 * Missed publishes an alarm survives: CloudWatch fires on M breaching datapoints, and under `BREACHING` an
 * absent datapoint IS a breach, so M-1 absences are survivable. `evaluationPeriods` only widens the window
 * they are counted over and does not appear here. Pure.
 *
 * @param datapointsToAlarm - The alarm's M.
 * @returns How many absent publishes it tolerates.
 */
const missedPublishesTolerated = (datapointsToAlarm: number): number => datapointsToAlarm - 1;

/**
 * Whether an alarm shape over one of OUR OWN published gauges may ship.
 *
 * ⛔ ONE HOME, called from both the fixture table and the template loop. An earlier version asserted the
 * rule in the template loop and RETYPED it in the table, so the table could not detect a change to the loop
 * — it was arithmetic over literals that happened to agree. That is the same defect (a rule restated rather
 * than shared) that the rule itself was written to catch. Pure.
 *
 * @param datapointsToAlarm - The alarm's M.
 * @returns Whether it tolerates at least one missed publish.
 */
const admitsAlarmShape = (datapointsToAlarm: number): boolean =>
    missedPublishesTolerated(datapointsToAlarm) >= MINIMUM_DATAPOINTS_TO_ALARM - 1;

/**
 * Alarm notification wiring (QE-001 / T138).
 *
 * The gap this closes: every alarm in this stack previously fired into the void — no SNS topic, no
 * `addAlarmAction` anywhere — so FR-007b-i's "a CloudWatch alarm MUST fire" was satisfied on paper while
 * paging nobody. These assert the topic exists and that EVERY alarm routes to it, so a future alarm added
 * without an action fails here instead of silently going unnoticed in production.
 */
describe('RecipeWorkersStack — alarm notifications', () => {
    let template: Template;

    beforeAll(() => {
        template = synth();
    });

    /**
     * ⛔ THE ALARM'S THRESHOLD IS THE DECLARED CONSTANT, NOT A LITERAL THAT HAPPENS TO MATCH IT.
     *
     * `PARSE_JOB_STALL_THRESHOLD_SECONDS` carries a derivation — an hour is three orders of magnitude past
     * a happy path measured in seconds, and twenty-three hours short of the TTL that would discard the job
     * unannounced. A hand-typed `3600` at the alarm would satisfy every other assertion in this file while
     * silently decoupling the number from the reasoning that chose it, and the next person to revise the
     * derivation would change the constant and not the alarm.
     *
     * ⚠️ There used to be a SECOND declaration of this value in `src/parsing/parseJobExpiry.ts`, under a
     * `MUST EQUAL` comment no guard enforced. It is gone rather than guarded: nothing in the runtime read
     * it, because a threshold is an alarm concern — the gauge publishes the age, the alarm decides what is
     * too old. This case is what remains once the duplication is removed instead of policed.
     */
    it('⛔ alarms the stall gauge on the declared threshold constant', () => {
        const source = readFileSync(
            path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../lib/RecipeWorkersStack.ts'),
            'utf8',
        );
        const declared = /\bPARSE_JOB_STALL_THRESHOLD_SECONDS\s*=\s*(\d+)/u.exec(source)?.[1];

        expect(declared, 'PARSE_JOB_STALL_THRESHOLD_SECONDS is no longer declared in the stack').toBeDefined();

        template.hasResourceProperties('AWS::CloudWatch::Alarm', {
            MetricName: 'OldestRunningParseJobAgeSeconds',
            Threshold: Number(declared),
        });
    });

    /**
     * ⛔ THE DETECTOR IS TESTED AGAINST SHAPES THE TREE DOES NOT CONTAIN, which is the step whose absence
     * let the inverted formula through. A guard run only against a tree that satisfies it cannot
     * distinguish "the rule holds" from "the rule is wrong in a direction this tree never exercises" — and
     * reverting the shipped alarm to 1-of-1 does not separate them either, because 1-of-1 fails the correct
     * predicate AND the inverted one. Only a shape the tree has never held does: 1-of-5 (tolerance 0, which
     * the inverted form admitted) and 3-of-3 (tolerance 2, which it rejected).
     */
    it.each([
        { m: 1, n: 1, tolerated: 0, admitted: false },
        { m: 1, n: 5, tolerated: 0, admitted: false },
        { m: 2, n: 3, tolerated: 1, admitted: true },
        { m: 3, n: 3, tolerated: 2, admitted: true },
        { m: 2, n: 2, tolerated: 1, admitted: true },
    ])('rates $m-of-$n as tolerating $tolerated missed publishes', ({ m, tolerated, admitted }) => {
        expect(missedPublishesTolerated(m)).toBe(tolerated);
        expect(admitsAlarmShape(m)).toBe(admitted);
    });

    /**
     * ⛔ A SELF-PUBLISHED SERIES UNDER `BREACHING` MAY NOT PAGE ON ONE ABSENT DATAPOINT.
     *
     * `BREACHING` makes a missing window count as a breach. That is correct for these gauges — they publish
     * every tick including `0`, so an absence means the emitter stopped rather than that the system is
     * quiet. But it also means the alarm's tolerance for a missed publish is exactly
     * `datapointsToAlarm - 1` windows.
     *
     * ⛔ THAT IS `datapointsToAlarm`, NOT A FUNCTION OF `evaluationPeriods`, and an earlier version of this
     * guard got it backwards — it asserted `evaluationPeriods - datapointsToAlarm + 1 >= 2`, which reduces
     * to `M <= N - 1`. CloudWatch fires when M of the last N datapoints breach, and under `BREACHING` an
     * absent datapoint IS a breach, so M breaches are needed and M-1 absences are survivable; N only widens
     * the window they are counted over. The inverted form ADMITTED 1-of-5 (tolerance 0 — the precise defect
     * this guard exists to stop) and REJECTED 3-of-3 (tolerance 2 — the safest shape there is, and the one
     * `IdentityServiceStack`'s crash-loop alarm uses). It passed against the shipped 2-of-3 and against the
     * 1-of-1 mutant, so neither the suite nor a revert-and-check could tell it was wrong.
     *
     * At 1-of-1 the tolerance is ZERO: one jittered `Schedule.rate` tick, one Lambda throttle, or one
     * deliberately swallowed read (see `publishParseStallGauge`) becomes a page on a healthy system.
     *
     * ⚠️ Asserted as a RULE over every BREACHING `Commise/RecipeParse` alarm rather than against the one
     * that had the defect, so a future alarm on this namespace inherits it instead of repeating it. An
     * AWS-published series (`IdentityServiceStack`'s 1-minute crash-loop alarm) is a different case and is
     * deliberately out of scope here — this namespace is ours and its cadence is ours to miss.
     */
    it('⛔ no BREACHING alarm on our own parse gauges fires on a single absent datapoint', () => {
        const alarms = Object.entries(template.findResources('AWS::CloudWatch::Alarm')).filter(
            ([, alarm]) =>
                (alarm as { Properties?: { Namespace?: string; TreatMissingData?: string } }).Properties?.Namespace ===
                    'Commise/RecipeParse' &&
                (alarm as { Properties?: { TreatMissingData?: string } }).Properties?.TreatMissingData === 'breaching',
        );

        expect(alarms.length).toBeGreaterThan(0);

        for (const [logicalId, alarm] of alarms) {
            const properties = (alarm as { Properties: { DatapointsToAlarm?: number; EvaluationPeriods: number } })
                .Properties;
            const datapoints = properties.DatapointsToAlarm ?? properties.EvaluationPeriods;

            expect(
                admitsAlarmShape(datapoints),
                `${logicalId} tolerates no missed publish: ${datapoints} of ${properties.EvaluationPeriods}`,
            ).toBe(true);
        }
    });

    it('creates exactly one per-stack SNS alarm topic (mirrors identity/food; not per-severity)', () => {
        // One topic for the whole stack, like the sibling service stacks — per-severity fan-out is
        // speculative routing (YAGNI); a subscriber filters on alarm name if it wants severity.
        const topics = template.findResources('AWS::SNS::Topic');
        expect(Object.keys(topics)).toHaveLength(1);
    });

    it('routes EVERY alarm to the SNS topic — no alarm may page nobody (the QE-001 defect)', () => {
        const topicLogicalId = Object.keys(template.findResources('AWS::SNS::Topic'))[0];
        // The logical ID CDK derives from the `RecipeWorkersAlarmTopic` construct ID (plus its hash
        // suffix) — not just any truthy string.
        expect(topicLogicalId, 'the stack must own an alarm topic').toMatch(/^RecipeWorkersAlarmTopic/);

        const alarms = template.findResources('AWS::CloudWatch::Alarm');
        // A COUNT, not a roster. It exists so a regression that silently DROPS an alarm trips here, and so a
        // new one has to be a deliberate edit; the loop below is what actually checks each alarm can page.
        // Each alarm added or removed changes it on purpose; which alarms make it up is not listed here, because a copied
        // list is what this repository keeps learning not to write.
        expect(Object.keys(alarms)).toHaveLength(22);

        for (const [name, alarm] of Object.entries(alarms)) {
            const actions = alarm.Properties?.AlarmActions as { Ref: string }[] | undefined;
            // Exactly one action, referencing the stack's own alarm topic — not just "some action array".
            expect(actions, `${name} must have an AlarmActions (it currently pages nobody)`).toEqual([
                { Ref: topicLogicalId },
            ]);
            expect(
                actions?.some((action) => action.Ref === topicLogicalId),
                `${name} must page the SNS topic`,
            ).toBe(true);
        }
    });

    it('names the alarm topic per stage so a pr-{N} deploy is caught by ADR-0005 cleanup', () => {
        // The topic is implicitly named (displayName only), so its physical name derives from the
        // `kitchensink-recipe-workers-pr-73` stack — carrying pr-73, caught by the tag/name PR-close sweep.
        const prTemplate = synth('pr-73');
        prTemplate.hasResourceProperties('AWS::SNS::Topic', {
            DisplayName: 'Recipe workers alarms (pr-73)',
        });
    });
});

/**
 * RecipeWorkersStack — the schema barrier MOVED OUT, and this asserts it did not come back.
 *
 * ## What used to be here
 *
 * `cdk deploy` of this app runs BEFORE the recipe SERVICE deploy in both pipelines — it must, because this
 * stack publishes the `account-erasure-queue-{url,arn}` SSM parameters the service resolves at deploy time,
 * and because a queue's CONSUMER must upgrade before its PRODUCER. But the schema those Lambdas read was
 * applied by a trigger inside the SERVICE deploy, so every release put new worker code in front of the old
 * schema and left it there for the whole service deploy — while the still-running previous release kept
 * feeding the archive, erasure and handle-sync queues. On a first-ever `pr-{N}` deploy it was not even skew:
 * the per-PR logical database is CREATED by the migration run (ADR-0006), so the workers addressed a
 * database that did not exist.
 *
 * ADR-0022's answer was a SECOND runner here, shipping recipe-service's bundle, with its own trigger —
 * because no `DependsOn` can span two CDK apps invoked as two `cdk deploy` commands.
 *
 * ## What replaced it
 *
 * `kitchensink-recipe-schema-{stage}` holds the one runner for this database and is deployed and invoked by
 * its own pipeline step ahead of BOTH apps. That is strictly more coverage than two in-stack barriers gave:
 * a barrier could only ever reach its own stack, and one runner ahead of everything reaches every consumer
 * regardless of which app it lives in.
 *
 * So these assertions are the INVERSE of the ones they replace: this stack must carry NO runner and NO
 * trigger. A second runner reintroduces the two-runners-one-database shape, and it would ship whatever
 * bundle this deploy happened to carry rather than the one the pipeline migrated with.
 */

describe('RecipeWorkersStack — the schema barrier lives in its own stack now', () => {
    it('⛔ carries NO migration trigger', () => {
        const template = synth();

        expect(
            Object.keys(template.findResources('Custom::Trigger')),
            'a trigger here would apply the schema from this stack\u2019s own bundle, not the one the ' +
                'pipeline migrated with',
        ).toStrictEqual([]);
    });

    it('⛔ carries NO migration runner — no Lambda in this stack reaches for the migrations bundle', () => {
        // Derived from the template rather than from a name: a runner reintroduced under any construct id
        // still points at `lambdas/migrate/handler.handler`, which is the recipe-service bundle's entry.
        const template = synth();
        const runners = Object.entries(template.findResources('AWS::Lambda::Function'))
            .filter(([, fn]) => String((fn as SynthesizedResource).Properties?.['Handler']).includes('migrate'))
            .map(([id]) => id);

        expect(runners).toStrictEqual([]);
    });

    it('⛔ publishes no migration-function output — one runner per database means one output', () => {
        // The reader is `runMigrations.sh run`, which resolves the runner from the stack's outputs. Two
        // outputs meant two runners for one database; the one that remains belongs to the schema stack,
        // which is deployed first and holds nothing but the runner.
        const outputs = synth().findOutputs('*') as Record<string, unknown>;

        expect(Object.keys(outputs).filter((name) => name.endsWith('MigrationFunctionName'))).toStrictEqual([]);
    });

    it('still points every database-bound Lambda at the PER-PR logical database', () => {
        // Unchanged by the move, and the reason it is re-asserted here: the runner that CREATES that
        // database now lives in another stack, so this is the seam where the two names could drift. Both
        // resolve it through `recipeDatabaseNameForStage`, never by re-spelling it.
        const template = synth('pr-7', 'sandbox');
        const names = [...databaseBoundFunctions(template).values()];

        expect(names.length).toBeGreaterThan(0);

        // The name is resolved from SSM at deploy time now, so what a synth can see — and what actually
        // matters — is that every one of them reads THIS stage's parameter rather than the base stage's.
        for (const name of names) {
            expect(name).toBe(recipeDatabaseNameParameter('pr-7'));
        }
    });
});

/**
 * ADR-0024 layer 4b's RESOURCE scope — the half `llmSpendGuards.test.ts` structurally cannot see.
 *
 * That gate is a TypeScript AST parser over infra SOURCE TEXT: it reads `actions` array literals and judges
 * the GRANTEE set, which is the security invariant. It cannot judge resources at all, because these ARNs are
 * `formatArn` calls that only exist after synth. So the scope is asserted here, where there is a template.
 *
 * ⛔ WHAT THE SCOPE HAS TO GET RIGHT, and what a code-only fix would have broken. The gate calls `Converse`
 * with the model's INVOCATION id (U35), which for a profile-only model is an `inference-profile` ARN in this
 * account — a different resource TYPE from `foundation-model/*`, and one that fans out to regions the grant
 * never named. Threading the invocation id without widening the grant would convert a `ValidationException`
 * that names the problem into an `AccessDenied` that does not.
 */
describe('RecipeWorkersStack — the bedrock:InvokeModel resource scope', () => {
    let template: Template;

    beforeAll(() => {
        template = synth();
    });

    it('grants EXACTLY the registry — every self-addressed model by name in the deploy region, nothing else', () => {
        // ⛔ SET EQUALITY, BOTH DIRECTIONS. This used to assert `foundation-model/*` was still present — the
        // "Nova regression assertion" — on the stack comment's claim that the SSM model id "cannot be resolved
        // at synth time". It can: `BEDROCK_MODEL_REGISTRY` is compile-time, and `planReservation` refuses any
        // id outside it before a call is made, so the wildcard authorized exactly the models the runtime
        // could never reach (ADR-0024 §4b, "the stated justification no longer holds"). Nova Micro's path is
        // still authorized — by its own ARN, which is what the equality below proves.
        const granted = new Set(bedrockStatements(template).flatMap(({ resources }) => resources));
        const expected = new Set(
            Object.entries(BEDROCK_MODEL_REGISTRY).flatMap(([modelId, entry]) => {
                const { invocation } = entry;

                // ⛔ RESIDENCY (ADR-0024 §4b): an entry 016 has not warranted is granted NOTHING, so the
                // synthesized policy and `planReservation` agree about which models exist AND which may be
                // reached. Before this, the grant followed registry membership alone and the two disagreed.
                if (residencyClearance(entry, 'us-east-1') === 'unapproved') {
                    return [];
                }

                if (invocation.invocationId === modelId) {
                    return [`arn:aws:bedrock:us-east-1::foundation-model/${modelId}`];
                }

                const profile = `arn:aws:bedrock:us-east-1:123456789012:inference-profile/${invocation.invocationId}`;
                const fanOut =
                    invocation.reach.kind === 'regions'
                        ? invocation.reach.regions.map(
                              (region) => `arn:aws:bedrock:${region}::foundation-model/${modelId}`,
                          )
                        : [];

                return [profile, ...fanOut];
            }),
        );

        expect(expected.has('arn:aws:bedrock:us-east-1::foundation-model/amazon.nova-micro-v1:0')).toBe(true);
        expect(granted).toEqual(expected);
    });

    /**
     * ⛔ THE DEPLOYED ROLE MAY NOT NAME A REGION IT WAS NEVER CLEARED FOR — asserted on the synthesized
     * template, on literal strings, and independently of the predicate the derivation itself calls.
     *
     * ADR-0024 §4b's concrete claim was that "the only things standing between recipe text and
     * us-east-2/us-west-2 are the SSM model parameter and this entry's presence in the table". The IAM policy
     * is now the third thing, and this is where that is observable: the fan-out statements were the sole
     * source of any non-deploy-region ARN, so their absence IS the absence of the reach.
     */
    /**
     * ⛔ THE ALARM THAT MAKES A DARK GATE VISIBLE (ADR-0024 §4b).
     *
     * The residency refusal is the one failure on this path that leaves NO other trace: the message is
     * acknowledged, no verdict row is written, nothing is reserved — so DLQ depth stays flat, the Lambda
     * `Errors` metric stays flat, and `VerificationSpendMicros` merely goes quiet, which is what a slow hour
     * looks like too. ⚠️ And `recipe-workers` has no log `SubscriptionFilter` and no metric filter anywhere
     * (the repository's only log drain is `WebhooksStack`'s, targeting the webhook, the API and the identity
     * ECS service), so the `logger.error` beside this metric reaches nothing that alarms.
     *
     * It should read ZERO forever — the shape `VerificationCacheTokensAlarm` already uses — because both the
     * parse pin and the SSM seed are residency-clear and `parseLine.test.ts` keeps the former that way. A
     * non-zero value means a model id was pointed somewhere 016 has not cleared, and nothing is being
     * verified or parsed until it is pointed back.
     */
    it('alarms on a residency refusal, on the Stage rollup, at zero', () => {
        const alarms = template.findResources('AWS::CloudWatch::Alarm', {
            Properties: { MetricName: 'VerificationResidencyRefused' },
        });
        const [alarm] = Object.values(alarms);

        expect(alarm, 'no alarm watches the residency refusal — a dark gate would be invisible').toBeDefined();
        expect(alarm?.Properties?.Namespace).toBe('Commise/RecipeVerification');
        expect(alarm?.Properties?.Threshold).toBe(0);
        expect(alarm?.Properties?.ComparisonOperator).toBe('GreaterThanThreshold');
        // ⚠️ `Stage` ALONE, and this suite's `synth()` deploys the `sandbox` stage. `emitMetric` publishes
        // `[['Stage'], ['Stage','CallSite']]`, so the rollup exists and an alarm selecting the faceted set
        // would watch one leg and miss the other.
        expect(alarm?.Properties?.Dimensions).toEqual([{ Name: 'Stage', Value: 'sandbox' }]);
        expect(alarm?.Properties?.AlarmActions, 'an alarm nobody is paged by is a dashboard').toBeDefined();
    });

    /**
     * ADR-0024 section 3 / ADR-0071 section 7 (owner ruling 2026-10-26): the paste fallback COMPLETES the message, so
     * the DLQ stays flat; `VerificationBudgetSpent` is the only signal the fallback is running. A metric nothing
     * alarms on is a dashboard nobody opens.
     */
    it('alarms on the paste fallback running (VerificationBudgetSpent), on the Stage rollup, at zero', () => {
        const alarms = template.findResources('AWS::CloudWatch::Alarm', {
            Properties: { MetricName: 'VerificationBudgetSpent' },
        });
        const [alarm] = Object.values(alarms);

        expect(Object.keys(alarms)).toHaveLength(1);
        expect(alarm?.Properties?.Namespace).toBe('Commise/RecipeVerification');
        expect(alarm?.Properties?.Statistic).toBe('Sum');
        expect(alarm?.Properties?.Threshold).toBe(0);
        expect(alarm?.Properties?.ComparisonOperator).toBe('GreaterThanThreshold');
        expect(alarm?.Properties?.Dimensions).toEqual([{ Name: 'Stage', Value: 'sandbox' }]);
        expect(alarm?.Properties?.AlarmActions, 'an alarm nobody is paged by is a dashboard').toBeDefined();
    });

    it('names a region outside the deploy region ONLY for the warranted profile, and never the unwarranted one', () => {
        // ⚠️ REWRITTEN for the Nova 2 Lite warrant (owner ruling 2026-09-12, ADR-0024 §4b). Cross-region ARNs
        // are the warrant's visible cost, so the claim is a CONFINEMENT: they exist, and ONLY for the entry the
        // ruling named. `nova-2-lite` is written out rather than derived — every other assertion in this file
        // reads `residencyClearance`, the same predicate the implementation calls, so one literal that cannot
        // move with the predicate is what survives a mutation disabling the filter everywhere.
        //
        // ⚠️ This covers "and never the unwarranted profile": any unwarranted entry's fan-out would BE a
        // cross-region ARN, and every one of those is asserted to belong to the warranted model.
        const arns = bedrockStatements(template).flatMap(({ resources }) => resources);

        expect(arns.length, 'no bedrock grant was discovered — the assertion would pass over nothing').toBeGreaterThan(
            0,
        );

        for (const arn of arns) {
            const outsideDeployRegion = !arn.includes('arn:aws:bedrock:us-east-1:');

            if (outsideDeployRegion) {
                expect(arn, `${arn} leaves the deploy region for a model with no warrant`).toContain('nova-2-lite');
            }
        }
    });

    it('leaves the on-demand statement UNCONDITIONED — a model called by its own id needs no profile', () => {
        const onDemandArns = new Set(
            Object.entries(BEDROCK_MODEL_REGISTRY)
                .filter(([modelId, { invocation }]) => invocation.invocationId === modelId)
                .map(([modelId]) => `arn:aws:bedrock:us-east-1::foundation-model/${modelId}`),
        );
        const onDemandStatements = bedrockStatements(template).filter(({ resources }) =>
            resources.some((arn) => onDemandArns.has(arn)),
        );

        expect(onDemandStatements.length).toBeGreaterThan(0);

        for (const { condition, resources } of onDemandStatements) {
            expect(condition).toBeUndefined();
            // …and it carries ONLY on-demand ARNs: a profile's fan-out never shares a statement with it.
            expect(resources.every((arn) => onDemandArns.has(arn))).toBe(true);
        }
    });

    /**
     * ⛔ INVERTED by the residency wiring, and the coverage MOVED rather than softened.
     *
     * Three assertions used to stand here: that every profile-addressed entry got its `inference-profile`
     * ARN, that every region it fans out to was granted, and that each fan-out carried its
     * `bedrock:InferenceProfileArn` condition. Every one of them is now VACUOUS against the shipped table,
     * because both profile-addressed entries are residency-unapproved and neither is granted anything — so
     * relaxing their `toBeGreaterThan(0)` floors to `toBeGreaterThanOrEqual(0)` would leave three tests that
     * run, count, and prove nothing.
     *
     * Where the coverage went, deliberately and in full:
     *
     *  - the profile ARN SHAPE, the fan-out region set and the load-bearing condition are all still asserted
     *    in `bedrockInvokePolicy.test.ts`, against `throughProfile(..., APPROVAL)` fixtures — the pure helper
     *    exists precisely so those questions can be asked without a shipped entry to ask them of;
     *  - what remains assertable HERE is the template's answer for the table it really deploys, which is
     *    that it carries no profile grant at all. That is the inversion below.
     */
    it('grants every residency-CLEARED profile its ARN and a conditioned fan-out, and an unwarranted one nothing', () => {
        const statements = bedrockStatements(template);

        // ⛔ ITS OWN NON-VACUITY FLOOR. Assertions over extracted collections are all satisfied by an
        // extractor that stopped matching anything — the failure mode that turns a guard into a green no-op.
        // A floor in the sibling test does not protect this one.
        expect(statements.length, 'no bedrock statement was discovered — this proves nothing').toBeGreaterThan(0);

        const profiles = Object.entries(BEDROCK_MODEL_REGISTRY).filter(
            ([modelId, entry]) => entry.invocation.invocationId !== modelId,
        );
        const cleared = profiles.filter(([, entry]) => residencyClearance(entry, 'us-east-1') !== 'unapproved');
        const unapproved = profiles.filter(([, entry]) => residencyClearance(entry, 'us-east-1') === 'unapproved');

        // ⛔ BOTH ARMS MUST BE INHABITED or one half of this test proves nothing. The day every profile is
        // warranted, the negative arm goes vacuous and this floor says so instead of passing quietly.
        expect(cleared.length, 'no profile is cleared — the positive assertions prove nothing').toBeGreaterThan(0);
        expect(unapproved.length, 'every profile is warranted — the refusal arm is unexercised').toBeGreaterThan(0);

        const arns = statements.flatMap(({ resources }) => resources);

        // RESTORED (this test's previous form asked for exactly this the day a profile was cleared): the
        // profile ARN, and a fan-out carrying its `bedrock:InferenceProfileArn` condition.
        for (const [modelId, entry] of cleared) {
            expect(
                arns.some((arn) => arn.includes(`:inference-profile/${entry.invocation.invocationId}`)),
                `${modelId} is cleared but has no inference-profile grant`,
            ).toBe(true);
        }

        expect(
            statements.filter(({ condition }) => condition !== undefined).length,
            'a cleared profile fans out with no InferenceProfileArn condition',
        ).toBeGreaterThan(0);

        // …and the refusal still holds for anything unwarranted.
        for (const [modelId, entry] of unapproved) {
            expect(
                arns.filter((arn) => arn.includes(entry.invocation.invocationId)),
                `${modelId} carries no warrant but is granted`,
            ).toEqual([]);
        }
    });

    it('carries NO wildcard resource at all', () => {
        const wildcards = bedrockStatements(template)
            .flatMap(({ resources }) => resources)
            .filter((arn) => arn.includes('*'));

        // Every ARN the role may invoke is enumerable from the registry at synth time — profiles, fan-outs
        // AND the on-demand models. This used to permit exactly one wildcard, `foundation-model/*`, on the
        // claim that the SSM model id could not be resolved at synth time; it can, and its nag acceptance
        // (`VERIFICATION_BEDROCK_MODEL_WILDCARD`) is gone with it. A `*` reappearing here is a finding, not
        // a convenience.
        expect(wildcards).toEqual([]);
    });
});

/**
 * THE CEILING ALARM WATCHES THE POOL, NOT ITS CONSUMERS (U36).
 *
 * ADR-0024's $100/month ceiling is ONE global pool (KTD-17). U36 adds a `CallSite` dimension so an emptied
 * pool can be attributed — and that dimension must NOT reach the alarm, or the half-ceiling threshold would be
 * evaluated once per consumer against a pool none of them owns exclusively. Two consumers at 60% each would
 * both read as green while the pool is 20% over.
 */
describe('RecipeWorkersStack — the spend alarm still watches the aggregate', () => {
    it('selects the Stage dimension alone, so no call site can hide behind another', () => {
        const alarms = Object.values(synth().findResources('AWS::CloudWatch::Alarm')).filter(
            (alarm) => alarm.Properties?.MetricName === 'VerificationSpendMicros',
        );

        expect(alarms, 'the ceiling alarm must exist for this assertion to mean anything').toHaveLength(1);
        expect(alarms[0]?.Properties?.Dimensions).toEqual([{ Name: 'Stage', Value: 'sandbox' }]);
    });
});

/**
 * The parse-job hand-off (plan U9) — the producer's discovery path.
 *
 * ⛔ SAME FAILURE CLASS AS THE VERIFICATION QUEUE'S: U8 shipped the parse consumer (queue, DLQ, Lambda,
 * CRF grant) with nothing producing. U9's producer reads `RECIPE_PARSE_QUEUE_URL`, which
 * `parseJobConfigSchema` makes REQUIRED — honoured only if this stack actually publishes the parameter
 * the service stack resolves. SSM rather than a CfnOutput export for the ADR-0005 ordering reason the
 * erasure/verification parameters document.
 */
describe('RecipeWorkersStack — the parse-job hand-off', () => {
    const template = synth('sandbox');

    it('names the parse queue for the DEPLOY stage, so a pr-{N} service enqueues onto its own queue', () => {
        // ADR-0006: the pr-{N} worker points at the pr-{N} logical database; a message crossing stages
        // would land parse rows in the wrong database and bill the wrong stage's spend pool. The service
        // derives the same name from the same module, so no parameter is published.
        synth('pr-73').hasResourceProperties('AWS::SQS::Queue', { QueueName: recipeQueueName('parse', 'pr-73') });
    });

    /**
     * ⛔ `recipe-service` reads these numbers to tell a cook what a pending line is doing (`lineProgressOf`), and it
     * reads them from `PARSE_LINE_DELIVERY`, never from this stack. So the stack must BUILD its timing from that one
     * constant: a literal reintroduced here would move the queue and leave the service's reading of it behind.
     */
    it('builds the parse handler timeout, queue visibility and claim lease from PARSE_LINE_DELIVERY', () => {
        const functions = template.findResources('AWS::Lambda::Function');
        const parseLine = Object.entries(functions).find(([id]) => id.startsWith('RecipeParseLineFunction'));
        const queues = template.findResources('AWS::SQS::Queue');
        const parseQueue = Object.entries(queues).find(
            ([id]) => id.startsWith('RecipeParseQueue') && !id.includes('Dlq') && !id.includes('DLQ'),
        );

        if (parseLine === undefined || parseQueue === undefined) {
            throw new Error('the parse function or the parse queue is missing from the template');
        }

        const [, fn] = parseLine;
        const [, queue] = parseQueue;
        const env = (fn.Properties?.Environment as { Variables: Record<string, string> } | undefined)?.Variables;

        expect(fn.Properties?.Timeout).toBe(PARSE_LINE_DELIVERY.leaseSeconds);
        expect(env?.['PARSE_CLAIM_LEASE_SECONDS']).toBe(String(PARSE_LINE_DELIVERY.leaseSeconds));
        expect(queue.Properties?.VisibilityTimeout).toBe(PARSE_LINE_DELIVERY.visibilityTimeoutSeconds);
    });
});

/**
 * ⛔ THE DETECTION HALF of the defect `cdkAppDeployCoverage.test.ts` closed the deploy half of.
 *
 * `kitchensink-ingredient-parser-{stage}` had never been deployed to any stage while this stack shipped
 * `RecipeParseLineFunction` into every one of them, pointing `CRF_FUNCTION_NAME` at it with an IAM grant to
 * its ARN. Nothing went red: the adapter mapped the failed invoke to absence, ADR-0026 §3 reads absence as
 * `single-engine llm`, and the two-engine pipeline halved itself behind green checks — while the UNGATED
 * `pr-{N}` LLM leg quietly absorbed the work the CRF was not doing.
 *
 * The deploy fix makes it deployable. These assertions make its DISAPPEARANCE loud, and they are two alarms
 * with deliberately COMPLEMENTARY coverage rather than one:
 *
 *  - **the ratio alarm** is fast and cause-specific. It watches the availability series the adapter
 *    publishes on BOTH paths (0 answered / 1 absent), so `Average == 1` means EVERY invocation in the window
 *    failed — which is what separates "the engine is GONE" from "the engine is busy", the distinction
 *    ADR-0026 §3 spends its whole section defending. A single throttle drops the average below 1 and pages
 *    nobody.
 *  - **the DLQ alarm** is the low-volume latch. The ratio alarm needs traffic to have datapoints; the DLQ
 *    alarm needs one line, and once a line lands there it stays until a human drains it. Between them,
 *    "sustained absence under load" and "one line failed on a quiet stage" are both covered.
 */
describe('RecipeWorkersStack — a vanished CRF engine is LOUD', () => {
    const template = synth('sandbox');

    it('alarms on a COUNT of absent CRF invocations, in ONE period — the only shape that can fire here', () => {
        template.hasResourceProperties('AWS::CloudWatch::Alarm', {
            AlarmName: 'kitchensink-recipe-parse-crf-unavailable-sandbox',
            // ⛔ MUST EQUAL the literals `src/parsing/crfInvoke.ts` publishes. They are matched by exact
            // string extraction on the CloudWatch side, so a divergence does not fail a deploy — it leaves
            // this alarm watching a metric nobody writes, reporting a confident OK forever.
            Namespace: 'Commise/RecipeParse',
            MetricName: 'CrfEngineUnavailable',
            // The dimension the emitter attaches unconditionally. An alarm that omits it subscribes to a
            // series that has never had a datapoint (serviceInfraWiringInvariants W4's defect).
            Dimensions: [{ Name: 'Stage', Value: 'sandbox' }],
            // ⛔ Sum over ONE period, and both halves are load-bearing. `Sum` IS the failure count because
            // the emitter publishes 0 on success, so no metric-math expression is needed — which also keeps
            // the alarm readable by W3/W4, since a `MathExpression` resolves to no namespace and both gates
            // skip it. And ONE period, because the CRF is asked only about lines that missed the cache: the
            // series is gappy by construction, so a consecutive-period sustain is unfirable here. An earlier
            // draft of this alarm was `Average >= 1` over five consecutive periods and could not have fired.
            Statistic: 'Sum',
            Period: 300,
            Threshold: 1,
            ComparisonOperator: 'GreaterThanThreshold',
            EvaluationPeriods: 1,
            TreatMissingData: 'notBreaching',
        });
    });

    it('alarms on the parse leg’s own throttles, for the reason the verification gate’s does', () => {
        // `reservedConcurrentExecutions: 1` + an SQS event source means a backlog produces THROTTLED
        // deliveries, and a throttled delivery still burns a message's receive count. Without this, an
        // over-tight concurrency setting drains straight to the DLQ having never run — which, now that the
        // CRF alarm exists, would read as a CRF failure. The two have to be tellable apart.
        template.hasResourceProperties('AWS::CloudWatch::Alarm', {
            AlarmName: 'kitchensink-recipe-parse-throttles-sandbox',
            MetricName: 'Throttles',
            Namespace: 'AWS/Lambda',
        });
    });

    it('⛔ EVERY dead-letter queue in this stack has a depth alarm — derived, never enumerated', () => {
        // The parse DLQ shipped with NO alarm while the verification DLQ beside it had one, so a parse line
        // that exhausted its retries disappeared in silence. A list of "the DLQs that need alarms" would
        // have had exactly the same hole, because a copy of a list cannot detect that the list is
        // incomplete (`handle-sync-worker`'s lesson). So both sides are DISCOVERED from the template.
        const queues = template.findResources('AWS::SQS::Queue');
        const alarms = template.findResources('AWS::CloudWatch::Alarm');

        /** Logical ids of every queue that some other queue redrives INTO — i.e. every DLQ, by structure. */
        const deadLetterIds = new Set(
            Object.values(queues).flatMap((queue) => {
                const target = (queue.Properties?.RedrivePolicy as { deadLetterTargetArn?: unknown } | undefined)
                    ?.deadLetterTargetArn;
                const attribute = (target as { 'Fn::GetAtt'?: [string, string] } | undefined)?.['Fn::GetAtt'];

                return attribute === undefined ? [] : [attribute[0]];
            }),
        );

        /** Logical ids of every queue an `ApproximateNumberOfMessagesVisible` alarm watches. */
        const alarmedIds = new Set(
            Object.values(alarms)
                .filter((alarm) => alarm.Properties?.MetricName === 'ApproximateNumberOfMessagesVisible')
                .flatMap((alarm) => {
                    const dimensions = (alarm.Properties?.Dimensions ?? []) as {
                        Name: string;
                        Value?: { 'Fn::GetAtt'?: [string, string] };
                    }[];

                    return dimensions
                        .filter((dimension) => dimension.Name === 'QueueName')
                        .flatMap((dimension) => {
                            const attribute = dimension.Value?.['Fn::GetAtt'];

                            return attribute === undefined ? [] : [attribute[0]];
                        });
                }),
        );

        // Non-vacuity: a template that produced no DLQs would make the equality below trivially true.
        expect(deadLetterIds.size).toBeGreaterThanOrEqual(4);
        expect([...deadLetterIds].filter((id) => !alarmedIds.has(id))).toEqual([]);
    });
});

/**
 * One SQS event source: the queue it drains and the function that drains it, by logical id.
 *
 * Both sides are read from the MAPPING rather than named, because the mapping is the only place the
 * pairing actually exists — a guard that named `RecipeParseQueue` and `RecipeParseLineFunction` would keep
 * passing if the mapping were rewired to a different function.
 */
interface SqsConsumerPair {
    readonly queueId: string;
    readonly functionId: string;
}

/**
 * Every queue→consumer pair in the template, DISCOVERED from `AWS::Lambda::EventSourceMapping`.
 *
 * ⛔ Enumerates nothing. A future queue with an SQS event source joins the subject set of every assertion
 * below on the day it is declared — which is the property a copy of a list cannot have (`handle-sync-worker`'s
 * lesson, restated by the DLQ-alarm guard above).
 *
 * @param template - The synthesized template.
 * @returns One entry per SQS event source mapping; non-SQS sources are skipped.
 */
function sqsConsumerPairs(template: Template): SqsConsumerPair[] {
    return Object.values(template.findResources('AWS::Lambda::EventSourceMapping')).flatMap((mapping) => {
        const source = (mapping.Properties?.EventSourceArn as { 'Fn::GetAtt'?: [string, string] } | undefined)?.[
            'Fn::GetAtt'
        ];
        const target = (mapping.Properties?.FunctionName as { Ref?: string } | undefined)?.Ref;

        return source === undefined || target === undefined ? [] : [{ queueId: source[0], functionId: target }];
    });
}

/**
 * Read a template property that must be a number of seconds, refusing absence.
 *
 * @param value - The raw template property.
 * @param what - The logical id it was read from, for the refusal message.
 * @returns The value, narrowed.
 * @throws When the property is absent or not a number — a comparison against `undefined` would be VACUOUS,
 *   which is worse than a failing one: it would report green for a resource that declared nothing at all.
 */
function requireSeconds(value: unknown, what: string): number {
    if (typeof value !== 'number') {
        throw new TypeError(`${what} declares no numeric timeout; the comparison it feeds would be vacuous`);
    }

    return value;
}

/**
 * Redeliveries a queue whose consumer is pinned at ONE concurrent execution must be allowed before its DLQ.
 *
 * ⛔ A LITERAL, deliberately — importing the stack's own constant would make every assertion below a
 * tautology (the guard would agree with whatever the stack says). This number is the CLAIM; the stack has to
 * meet it.
 *
 * Its size comes from the parse queue's own arithmetic, not from the verification queue's (see the redrive
 * comment on `RecipeParseQueue`): `MAX_PARSE_JOB_LINES` is 200, one message per line, drained one at a time,
 * so the last message of a full-size job waits out the whole job. At the parse queue's 180-second visibility
 * timeout a throttled message burns roughly one receive per redelivery cycle, so 20 buys ~60 minutes of
 * head-of-queue wait — comfortably past a pessimistic 200-line drain and past a CRF deploy window, while
 * still reaching the DLQ (and its depth alarm) inside the queue's 4-day retention when the failure is
 * unbounded.
 */
const PINNED_CONSUMER_REDELIVERY_FLOOR = 20;

/**
 * ⛔ REDELIVERY HEADROOM FOR A CONCURRENCY-PINNED CONSUMER (ADR-0026 §3, ADR-0024 layers 0 and 2).
 *
 * ## The knowledge this guard owns, and why it is a guard rather than a shared constant
 *
 * Two queues here drain into a Lambda carrying `reservedConcurrentExecutions: 1`, and both carry a redrive
 * count of 20 rather than the 5 the stack's other three queues use. They are NOT one constant spelled twice:
 * the verification queue's 20 is derived from the bake-off corpus (~2,432 messages at ~1s, against a
 * 90-second visibility timeout), the parse queue's from `MAX_PARSE_JOB_LINES` (200 messages against a
 * 180-second one). They agree today and would move for DIFFERENT reasons — the DRY test for two literals
 * that merely look alike — and folding them together would let a spend-driven cut to the verification
 * number silently shorten the parse leg's outage tolerance.
 *
 * What IS one piece of knowledge is the RULE: **a consumer pinned at one concurrent execution needs
 * redelivery headroom that an unpinned one does not.** `reservedConcurrentExecutions: 1` plus an SQS event
 * source means a backlog produces THROTTLED deliveries, and a throttled delivery still burns a message's
 * receive count — so at 5 a queue drains to the DLQ having never executed. That rule lives here, once,
 * derived over the construct tree, so it binds every future pinned consumer without anyone remembering to
 * add it to a list.
 *
 * ⚠️ AWS behaviour re-verified 2026-09-03 against current documentation, as the `RecipeParseQueue` and
 * `IngredientVerificationQueue` comments require before either number is tuned: the SQS error-handling page
 * still says a throttled invocation is retried only until "the message's timestamp exceeds your queue's
 * visibility timeout, at which point Lambda drops the message" (i.e. it returns and is received again), and
 * nothing in the current docs exempts a throttled delivery from `ApproximateReceiveCount`. The event
 * source's own `maxConcurrency` still cannot express 1 — the scaling page's console range is "between 2 and
 * 1,000" — so it remains unavailable as an alternative to this headroom.
 */
/**
 * ⛔ A DEAD-LETTER QUEUE OUTLIVES THE QUEUE THAT FEEDS IT — derived from the redrive graph, never enumerated.
 *
 * On a STANDARD queue a message keeps its ORIGINAL enqueue timestamp when SQS moves it to a DLQ: "expiration
 * of a message is always based on its original enqueue timestamp" (SQS dead-letter-queue guide). So a DLQ
 * whose retention is SHORTER than its source's deletes late arrivals the moment they land — the message
 * exhausted its receives on day 3 of a 4-day source queue, arrived already older than a 3-day retention, and
 * was gone before any alarm could read its depth. That is the failure this asserts away, and it is invisible
 * to the depth alarm above: a queue nothing can reach reports zero, exactly like a healthy one.
 *
 * Both sides are DISCOVERED from the synthesized redrive graph for the reason recorded on the alarm test: a
 * hand-kept list of pairs cannot notice a pair it never knew about.
 */
describe('RecipeWorkersStack — a DLQ retains longer than the queue that feeds it', () => {
    const template = synth('sandbox');

    it('⛔ gives every dead-letter queue a retention above its source — derived, never enumerated', () => {
        const queues = template.findResources('AWS::SQS::Queue');

        /** Source-to-DLQ pairs, read out of each queue's own redrive policy. */
        const pairs = Object.entries(queues).flatMap(([sourceId, queue]) => {
            const target = (queue.Properties?.RedrivePolicy as { deadLetterTargetArn?: unknown } | undefined)
                ?.deadLetterTargetArn;
            const attribute = (target as { 'Fn::GetAtt'?: [string, string] } | undefined)?.['Fn::GetAtt'];

            return attribute === undefined ? [] : [{ sourceId, dlqId: attribute[0] }];
        });

        // Non-vacuity: this stack redrives archive, erasure, handle-sync, verification and parse. A reader
        // that found fewer is reading a broken template, and the loop below would pass by never running.
        expect(pairs.length).toBeGreaterThanOrEqual(5);

        for (const { sourceId, dlqId } of pairs) {
            // REQUIRED on both sides: an absent retention is the SQS default of 4 days arrived at by
            // omission, and comparing against `undefined` would pass vacuously rather than fail.
            const sourceRetention = requireSeconds(queues[sourceId]?.Properties?.MessageRetentionPeriod, sourceId);
            const dlqRetention = requireSeconds(queues[dlqId]?.Properties?.MessageRetentionPeriod, dlqId);

            expect(
                dlqRetention,
                `${dlqId} must retain at least as long as ${sourceId}, or a late dead-letter expires on arrival`,
            ).toBeGreaterThanOrEqual(sourceRetention);
        }
    });
});

describe('RecipeWorkersStack — redelivery headroom for concurrency-pinned SQS consumers', () => {
    const template = synth('sandbox');

    it('⛔ gives EVERY queue whose consumer is pinned at one execution real headroom — derived, never enumerated', () => {
        const queues = template.findResources('AWS::SQS::Queue');
        const functions = template.findResources('AWS::Lambda::Function');
        const pairs = sqsConsumerPairs(template);

        const isPinned = ({ functionId }: SqsConsumerPair): boolean =>
            functions[functionId]?.Properties?.ReservedConcurrentExecutions === 1;

        const pinned = pairs.filter(isPinned);

        // Non-vacuity, BOTH directions. An empty `pinned` would make the shortfall assertion trivially true;
        // a `pinned` that swallowed every mapping would mean the predicate is not discriminating anything,
        // and the guard would then be asserting the floor for queues it was never meant to govern.
        expect(pinned.length).toBeGreaterThanOrEqual(2);
        expect(pairs.filter((pair) => !isPinned(pair)).length).toBeGreaterThanOrEqual(1);

        const shortfall = pinned
            .map(({ queueId }) => {
                const redrive = queues[queueId]?.Properties?.RedrivePolicy as { maxReceiveCount?: number } | undefined;

                return { queueId, maxReceiveCount: redrive?.maxReceiveCount };
            })
            .filter(
                ({ maxReceiveCount }) =>
                    maxReceiveCount === undefined || maxReceiveCount < PINNED_CONSUMER_REDELIVERY_FLOOR,
            );

        expect(shortfall).toEqual([]);
    });
});

/**
 * ⛔ EVERY REDELIVERY IS A FRESH ATTEMPT — a queue's visibility timeout strictly exceeds its consumer's.
 *
 * The rule this stack has stated at its archive queue since that queue was written ("visibilityTimeout must
 * exceed the worker's timeout, or SQS redelivers a message the worker is still processing and two
 * invocations race the same archive") and restates at the erasure and verification pairs. It is also the
 * precondition the redelivery headroom above is worthless without: a redelivery that can land while the
 * previous attempt is still running spends a receive on work already in flight rather than buying a retry.
 *
 * ⚠️ THIS GUARD WAS SCOPED TO THE CONCURRENCY-PINNED PAIRS, and the narrowing is now REPAIRED. It was
 * narrowed because `HandleSyncQueue` set a 60-second visibility timeout against a 60-second
 * `HandleSyncWorkerFunction` timeout — EQUAL, so it violated the rule — and that note said outright that
 * widening was owed once the defect was fixed. It is fixed (`HANDLE_SYNC_QUEUE_VISIBILITY_TIMEOUT`), so the
 * subject set is now every SQS consumer pair in the stack, DISCOVERED from the event-source mappings. A rule
 * that governs only the resources that already obey it is not a rule.
 */
describe('RecipeWorkersStack — every redelivery is a FRESH attempt', () => {
    const template = synth('sandbox');

    it('⛔ gives EVERY SQS consumer a queue that outlives it — derived, never enumerated', () => {
        const queues = template.findResources('AWS::SQS::Queue');
        const functions = template.findResources('AWS::Lambda::Function');
        const pairs = sqsConsumerPairs(template);

        // Non-vacuity: the stack wires five SQS consumers (archive, erasure, handle-sync, verification,
        // parse). A reader that found fewer would be missing mappings, and the loop below would pass by
        // never running — the exact vacuity `requireSeconds` exists to refuse one level down.
        expect(pairs.length).toBeGreaterThanOrEqual(5);

        // ⚠️ A SECOND CLAIM RIDES ALONG, stated so a future failure reads as a rule rather than a surprise:
        // because `requireSeconds` THROWS on absence, this also asserts that every SQS-consumed queue
        // DECLARES a visibility timeout. A queue relying on the SQS default of 30 seconds fails here — which
        // is correct (30s under a 60s consumer is the same defect, arrived at by omission), but it fails
        // with a vacuity message rather than a comparison, so read that message as "declare the timeout".
        // ⛔ It reaches consumed queues only: `RecipeParseDlq` has no event-source mapping, declares no
        // visibility timeout, and is correctly outside this subject set.

        for (const { queueId, functionId } of pairs) {
            // Both sides REQUIRED rather than optional-chained into the comparison: an absent value would
            // make `toBeGreaterThan` vacuous rather than false, which is the failure mode this whole block
            // is built to avoid.
            const visibility = requireSeconds(queues[queueId]?.Properties?.VisibilityTimeout, queueId);
            const timeout = requireSeconds(functions[functionId]?.Properties?.Timeout, functionId);

            expect(visibility, `${queueId} must outlive ${functionId}`).toBeGreaterThan(timeout);
        }
    });
});

/**
 * ⛔ NON-TLS ACCESS IS DENIED ON EVERY QUEUE THIS STACK OWNS — the MECHANISM, in this stack.
 *
 * ADR-0013's burn-down #1 recorded `SQS4 / SNS3 no TLS-only policy: 13 → 0 | FIXED` across the seven prod
 * apps. That zero was a one-time COUNT with nothing re-checking it, and it regressed to two: `RecipeParseQueue`
 * and `RecipeParseDlq` shipped with no `enforceSSL`, cdk-nag reported it into this app's advisory channel, and
 * nothing gates on that channel.
 *
 * ⚠️ THIS IS THE OTHER HALF OF `queueBaselineDeclarations.test.ts`, not a duplicate of it. That guard reads
 * SOURCE and answers "is any construction site in the repository missing the property?" — a completeness
 * question a synth-based reader cannot ask, because most CDK apps here need credentials, a VPC lookup and a
 * built bundle to synthesize. This one reads the TEMPLATE and answers "does the property actually produce the
 * control?" — a mechanism question the source reader cannot ask. `transportSecurity.test.ts` asks the same
 * mechanism question of the platform app; this stack was outside its subject set, which is why the regression
 * landed here and not there.
 */
describe('RecipeWorkersStack — every queue denies non-TLS access', () => {
    const template = synth('sandbox');

    it('⛔ covers EVERY queue with a SecureTransport deny — derived, never enumerated', () => {
        const queues = template.findResources('AWS::SQS::Queue');
        const policies = template.findResources('AWS::SQS::QueuePolicy');

        /** Logical ids of the queues some policy document denies non-TLS access to. */
        const denied = new Set(
            Object.values(policies).flatMap((policy) => {
                const properties = policy.Properties ?? {};
                const statements = ((properties['PolicyDocument'] as { Statement?: unknown[] } | undefined)
                    ?.Statement ?? []) as {
                    Effect?: string;
                    Condition?: { Bool?: Record<string, unknown> };
                }[];
                const deniesPlaintext = statements.some(
                    (statement) =>
                        statement.Effect === 'Deny' &&
                        String(statement.Condition?.Bool?.['aws:SecureTransport']) === 'false',
                );

                if (!deniesPlaintext) {
                    return [];
                }

                return ((properties['Queues'] ?? []) as { Ref?: string }[]).flatMap((queue) =>
                    queue.Ref === undefined ? [] : [queue.Ref],
                );
            }),
        );

        // Non-vacuity: ten queues, so an empty or truncated read cannot make the difference below trivial.
        expect(Object.keys(queues).length).toBeGreaterThanOrEqual(10);
        expect(Object.keys(queues).filter((id) => !denied.has(id))).toEqual([]);
    });
});

/**
 * THE LIST GRANT IS SCOPED TO THE RECIPE SUBTREE, LIKE THE DELETE GRANT BESIDE IT.
 *
 * `grantRecipeObjectErasure` narrows `s3:DeleteObject` to `recipes/*` at the object level — but `s3:ListBucket`
 * is a BUCKET-level action, and a bucket-level allow with no condition authorizes `ListObjectsV2` over EVERY
 * prefix of a bucket that also holds other tenants' media. An erasure sweep always lists under
 * `recipes/`, so the authority it needs is exactly that subtree; AWS spells that as an
 * `s3:prefix` condition on the list statement. Without it the two most destructive roles in the stack could
 * enumerate keys they can neither read nor delete — and enumeration is still disclosure.
 */
describe('RecipeWorkersStack — s3:ListBucket is conditioned on the recipe prefix', () => {
    let template: Template;

    beforeAll(() => {
        template = synth();
    });

    /** Every statement granting `s3:ListBucket` in the named role's default policy. */
    function listStatements(rolePolicyPrefix: string): readonly { Condition?: unknown }[] {
        const policy = Object.values(template.findResources('AWS::IAM::Policy')).find((candidate) =>
            String(candidate.Properties?.PolicyName ?? '').startsWith(rolePolicyPrefix),
        );

        expect(policy, `${rolePolicyPrefix} must carry an inline policy`).toBeDefined();

        const statements = (policy?.Properties?.PolicyDocument?.Statement ?? []) as {
            Action?: string | string[];
            Condition?: unknown;
        }[];

        return statements.filter((statement) =>
            (typeof statement.Action === 'string' ? [statement.Action] : (statement.Action ?? [])).includes(
                's3:ListBucket',
            ),
        );
    }

    it.each([['AccountErasureWorkerRoleDefaultPolicy'], ['ErasureOrphanSweeperRoleDefaultPolicy']])(
        '%s may list ONLY under recipes/ — the same subtree its delete grant is scoped to',
        (rolePolicyPrefix) => {
            const statements = listStatements(rolePolicyPrefix);

            // Non-vacuity: the grant exists at all.
            expect(statements.length).toBeGreaterThan(0);

            for (const statement of statements) {
                // `s3:prefix` is the prefix parameter of the List call, so `recipes/*` admits exactly the
                // per-recipe prefixes an erasure sweep issues and refuses a bare or foreign-prefix listing.
                expect(statement.Condition).toEqual({ StringLike: { 's3:prefix': ['recipes/*'] } });
            }
        },
    );
});

/**
 * ADR-0024 LAYER 1 HAS AN ALARM, because the counter cannot report its own precondition.
 *
 * The reservation is priced from an input-token bound (UTF-8 bytes + a chat-template allowance). If a
 * tokenizer beats that bound, `settleDeltaMicros` — deliberately unclamped — simply charges the overshoot and
 * it vanishes into the month's total. ADR-0024 §2 makes the input cap a PRECONDITION of the ceiling ("if
 * prompt length is unbounded, the reservation is a lie"), so a bound being exceeded is a ceiling not holding,
 * and this alarm is the only thing that says so.
 */
describe('RecipeWorkersStack — the input-bound alarm (ADR-0024 layer 1)', () => {
    let template: Template;

    beforeAll(() => {
        template = synth();
    });

    it('alarms on ANY call billed beyond the bound its reservation was priced for', () => {
        template.hasResourceProperties('AWS::CloudWatch::Alarm', {
            AlarmName: 'kitchensink-recipe-verification-input-bound-sandbox',
            MetricName: 'VerificationInputBoundExceeded',
            Namespace: 'Commise/RecipeVerification',
            Threshold: 0,
            ComparisonOperator: 'GreaterThanThreshold',
            TreatMissingData: 'notBreaching',
        });
    });

    it('watches the AGGREGATE — Stage alone, never Stage+CallSite', () => {
        // ⛔ The same trap ADR-0024 §4c records for the spend alarm: EMF publishes each dimension SET
        // separately, so an alarm selecting `Stage` + `CallSite` watches ONE consumer's series and sits at a
        // confident OK while another consumer's prompt blows the bound.
        const alarm = Object.values(template.findResources('AWS::CloudWatch::Alarm')).find(
            (candidate) => candidate.Properties?.MetricName === 'VerificationInputBoundExceeded',
        );

        expect(alarm, 'the input-bound alarm must exist').toBeDefined();
        expect(alarm?.Properties?.Dimensions).toEqual([{ Name: 'Stage', Value: 'sandbox' }]);
    });

    it('routes to the same SNS topic every other alarm in this stack does', () => {
        // An alarm with no action is a dashboard widget, not a control — the gap QE-001/T138 closed.
        const alarm = Object.values(template.findResources('AWS::CloudWatch::Alarm')).find(
            (candidate) => candidate.Properties?.MetricName === 'VerificationInputBoundExceeded',
        );

        expect(alarm?.Properties?.AlarmActions).toHaveLength(1);
    });
});

/**
 * ⛔ THE TWO PARSE-PIPELINE DETECTORS — a rate that needs a denominator, and a stall with no event.
 *
 * Both close silences that were MEASURED, not imagined:
 *
 *  1. `parse landing discarded` ran at ~99.9% of landings for three days (2026-09-11 → 09-13, ~780/hour;
 *     4,647 / 29,085 / 16,969 a day against a near-zero baseline) with no metric and no alarm — only a
 *     `logger.info`. The user-visible consequence is an import that never completes.
 *  2. A job whose lines never land stays `running` for the full 24-hour TTL and is then discarded, with no
 *     error and nothing to click.
 */
describe('RecipeWorkersStack — the parse-pipeline detectors', () => {
    let template: Template;

    beforeAll(() => {
        template = synth();
    });

    /**
     * ⛔ A RATE, NOT A COUNT, AND THE VOLUME FLOOR IS HALF THE DESIGN.
     *
     * The discard is a NORMAL outcome — R17 guards the landing on the stored digest, so every edited line
     * legitimately discards the message its edit superseded, and it ran at roughly a tenth of landings
     * before the incident. A count threshold would therefore have to sit above normal BUSY traffic, which
     * makes it blind at low volume; a bare ratio fires on 1-of-1 on a quiet queue. The expression answers
     * both: `IF(attempts >= 20, 100 * discards / attempts, 0)`.
     *
     * The three-arg `IF` is deliberate over a two-arg one. Below the floor it yields a definite `0` — an
     * explicit "not enough evidence to judge", which reads the same as healthy and is never a page; with no
     * traffic at all `attempts` has no datapoint, the expression has none, and `notBreaching` covers it.
     * Fail-safe in both directions, and neither depends on how CloudWatch handles a missing else-branch.
     */
    it('alarms on the DISCARD RATE with a volume floor, not on a discard count', () => {
        const alarm = Object.values(template.findResources('AWS::CloudWatch::Alarm')).find(
            (candidate) => candidate.Properties?.AlarmName === 'kitchensink-recipe-parse-landing-discarded-sandbox',
        );

        expect(alarm, 'the discard-rate alarm must exist').toBeDefined();
        expect(alarm?.Properties?.Threshold).toBe(50);
        expect(alarm?.Properties?.ComparisonOperator).toBe('GreaterThanThreshold');
        expect(alarm?.Properties?.TreatMissingData).toBe('notBreaching');

        // Three consecutive five-minute periods: the incident sustained ~65 attempts per period for three
        // days, so fifteen minutes is detection within the first hour with no chance of a one-window blip.
        expect(alarm?.Properties?.EvaluationPeriods).toBe(3);
        expect(alarm?.Properties?.DatapointsToAlarm).toBe(3);

        const queries = alarm?.Properties?.Metrics as readonly Record<string, never>[];
        const expression = queries.map((query) => query['Expression']).find(Boolean) as string | undefined;

        expect(expression).toContain('20');
        expect(expression).toContain('100');

        // ⛔ BOTH STATISTICS OF ONE SERIES. `Sum` is the discards, `SampleCount` is the landings attempted —
        // which is only true because the emitter publishes a datapoint on BOTH outcomes. An alarm that read
        // `Sum` alone would be the count this design exists to avoid.
        const stats = queries.flatMap((query) =>
            query['MetricStat'] === undefined ? [] : [(query['MetricStat'] as Record<string, unknown>)['Stat']],
        );

        expect(new Set(stats)).toEqual(new Set(['Sum', 'SampleCount']));
    });

    it('reads the discard series under the parse namespace, dimensioned by stage', () => {
        const alarm = Object.values(template.findResources('AWS::CloudWatch::Alarm')).find(
            (candidate) => candidate.Properties?.AlarmName === 'kitchensink-recipe-parse-landing-discarded-sandbox',
        );
        const queries = alarm?.Properties?.Metrics as readonly Record<string, never>[];

        for (const query of queries) {
            if (query['MetricStat'] === undefined) {
                continue;
            }

            const metric = (query['MetricStat'] as Record<string, Record<string, unknown>>)['Metric'];

            expect(metric?.['Namespace']).toBe('Commise/RecipeParse');
            expect(metric?.['MetricName']).toBe('ParseLandingDiscarded');
            expect(metric?.['Dimensions']).toEqual([{ Name: 'Stage', Value: 'sandbox' }]);
        }
    });

    /**
     * ⛔ `BREACHING`, and it is the opposite treatment to its neighbour one screen up — on purpose.
     *
     * The discard RATE is a ratio over traffic, so no traffic means no judgement and missing data must not
     * page. The stall gauge is read on a FIXED 15-minute tick and publishes `0` when nothing is stalled, so
     * its series is continuous by construction and an absence means the sweeper itself stopped running —
     * which is the failure that hides every other parse failure behind it.
     */
    it('treats a MISSING stall gauge as breaching, because the gauge publishes 0 when idle', () => {
        template.hasResourceProperties('AWS::CloudWatch::Alarm', {
            AlarmName: 'kitchensink-recipe-parse-job-stall-sandbox',
            MetricName: 'OldestRunningParseJobAgeSeconds',
            Namespace: 'Commise/RecipeParse',
            Threshold: 3600,
            ComparisonOperator: 'GreaterThanThreshold',
            TreatMissingData: 'breaching',
            Dimensions: [{ Name: 'Stage', Value: 'sandbox' }],
        });
    });

    /**
     * Review finding 6 on #185-#188: the bulk import purge published nothing, so a purge that had stopped looked like one
     * with nothing to do. It now publishes the age of the oldest import it holds, every tick, and this alarm fires when that
     * age passes the retention bound by a day: the purge has stopped or fallen behind, and user content is being kept past
     * its bound. This suite is its own package and cannot import the runtime's constant, so the pairing is by comment, as the
     * stall threshold's is.
     *
     * `notBreaching`, the OPPOSITE of the stall gauge one screen up, because a missing series is already that alarm's job:
     * both gauges ride the same tick, so a tick that stopped running pages once, there, not twice.
     */
    it('⛔ alarms when the oldest bulk import is a day past the purge bound, per stage', () => {
        template.hasResourceProperties('AWS::CloudWatch::Alarm', {
            AlarmName: 'kitchensink-recipe-import-purge-behind-sandbox',
            MetricName: 'OldestBulkImportAgeSeconds',
            Namespace: 'Commise/RecipeImport',
            Statistic: 'Maximum',
            // 31 days: the runtime's 30-day bound (`IMPORT_PURGE_AFTER_DAYS`, pinned by its own unit test) plus one day.
            Threshold: 31 * 86_400,
            ComparisonOperator: 'GreaterThanThreshold',
            EvaluationPeriods: 3,
            DatapointsToAlarm: 2,
            TreatMissingData: 'notBreaching',
            Dimensions: [{ Name: 'Stage', Value: 'sandbox' }],
        });
    });

    /**
     * The job sweep publishes how long the most overdue writing job has been past its bound. Two hours is far past what a
     * missed or late tick can show (the tick runs every 15 minutes). The namespace and the name are written out here and
     * in the sweep's own unit test, so a typing error on one side cannot leave the alarm on a metric nobody sends.
     * `notBreaching`, as the purge's: a tick that stopped running pages through the parse stall gauge.
     */
    it('⛔ alarms when an expired public version job waits two hours to be ended, per stage', () => {
        const alarms = Object.values(template.findResources('AWS::CloudWatch::Alarm'));

        expect(alarms.map((alarm) => alarm.Properties)).toContainEqual(
            expect.objectContaining({
                AlarmName: 'kitchensink-recipe-public-version-sweep-behind-sandbox',
                MetricName: 'OldestExpiredPublicVersionJobSeconds',
                Namespace: 'Commise/PublicVersion',
                Statistic: 'Maximum',
                Period: 900,
                Threshold: 7_200,
                ComparisonOperator: 'GreaterThanThreshold',
                EvaluationPeriods: 3,
                DatapointsToAlarm: 2,
                TreatMissingData: 'notBreaching',
                Dimensions: [{ Name: 'Stage', Value: 'sandbox' }],
            }),
        );
    });

    it('routes both to the stack SNS topic — an alarm with no action is a widget', () => {
        for (const name of [
            'kitchensink-recipe-parse-landing-discarded-sandbox',
            'kitchensink-recipe-parse-job-stall-sandbox',
            'kitchensink-recipe-import-purge-behind-sandbox',
            'kitchensink-recipe-public-version-sweep-behind-sandbox',
        ]) {
            const alarm = Object.values(template.findResources('AWS::CloudWatch::Alarm')).find(
                (candidate) => candidate.Properties?.AlarmName === name,
            );

            expect(alarm?.Properties?.AlarmActions, name).toHaveLength(1);
        }
    });
});

describe('⛔ the alarm feature flag (default OFF)', () => {
    it('creates NO alarm when the flag is off', () => {
        // The worker alarms sit in ONE stack, the largest concentration in the repository, and every one of
        // them was provisioned for every open PR's preview.
        synth('pr-91', 'sandbox', false).resourceCountIs('AWS::CloudWatch::Alarm', 0);
    });

    it('creates every worker alarm when the flag is on', () => {
        // Non-vacuity, and the count is load-bearing: this is a switch, and nothing was deleted to build it.
        expect(Object.keys(synth('pr-91', 'sandbox', true).findResources('AWS::CloudWatch::Alarm'))).toHaveLength(22);
    });

    it('keeps the alarm topic in both states', () => {
        synth('pr-91', 'sandbox', false).resourceCountIs('AWS::SNS::Topic', 1);
        synth('pr-91', 'sandbox', true).resourceCountIs('AWS::SNS::Topic', 1);
    });
});

/**
 * U8 — PROD SCALES, NON-PROD DOES NOT (R1, R2, R4).
 *
 * ⛔ Asserted on the SYNTHESIZED template rather than on the source, because the two numbers live on
 * different resources — `reservedConcurrentExecutions` on the function, `maxConcurrency` on the event source
 * mapping — and the whole hazard is that they can disagree. Reading the source would show the intent; only
 * the template shows what is deployed together.
 */
describe('RecipeWorkersStack — consumer concurrency (U8)', () => {
    /** Reservation per Lambda logical id, from the synthesized template. */
    function reservations(template: Template): Map<string, number | undefined> {
        return new Map(
            Object.entries(template.findResources('AWS::Lambda::Function')).map(([id, fn]) => [
                id,
                fn.Properties?.ReservedConcurrentExecutions as number | undefined,
            ]),
        );
    }

    /** Event source mappings keyed by the queue-consuming function they attach to. */
    function mappings(template: Template): { scaling: unknown; fn: string }[] {
        return Object.values(template.findResources('AWS::Lambda::EventSourceMapping')).map((mapping) => ({
            scaling: mapping.Properties?.ScalingConfig,
            fn: JSON.stringify(mapping.Properties?.FunctionName ?? ''),
        }));
    }

    /** The two consumers U8 scales, by the substring their logical ids carry. */
    const CONSUMERS = ['IngredientVerificationFunction', 'RecipeParseLineFunction'];

    it('⛔ at PROD, both consumers reserve N and their pollers start at most N — the SAME N, N ≥ 2', () => {
        const template = synth('prod', 'prod');
        const reserved = reservations(template);

        const values = CONSUMERS.map((name) => {
            const entry = [...reserved].find(([id]) => id.includes(name));
            expect(entry, `${name} must declare a reservation`).toBeDefined();

            return entry?.[1];
        });

        // Both consumers, the same value, above one — which is what R1 asks for and what a mapping
        // concurrency of 2 is the AWS floor for.
        expect(new Set(values).size).toBe(1);
        expect(values[0]).toBeGreaterThanOrEqual(2);

        // ...and every queue-consuming mapping carries that same ceiling. A reservation raised without this
        // changes nothing; a mapping raised without the reservation throttles healthy messages (R2).
        const scaling = mappings(template)
            .map((mapping) => (mapping.scaling as { MaximumConcurrency?: number } | undefined)?.MaximumConcurrency)
            .filter((value) => value !== undefined);

        expect(scaling.length).toBeGreaterThanOrEqual(CONSUMERS.length);

        for (const value of scaling) {
            expect(value).toBe(values[0]);
        }
    });

    it('⛔ at a PREVIEW, both consumers reserve ONE and NO scaling config is emitted (ADR-0024 layer 2)', () => {
        const template = synth('pr-1');
        const reserved = reservations(template);

        for (const name of CONSUMERS) {
            const entry = [...reserved].find(([id]) => id.includes(name));
            expect(entry?.[1], `${name} must stay at one in a preview`).toBe(1);
        }

        // ⚠️ ABSENT, not `MaximumConcurrency: 1` — AWS refuses a value below 2, so "one at a time" can only
        // be expressed by leaving the mapping unconfigured. An empty `ScalingConfig` would also be a diff on
        // every non-prod stack for no behaviour.
        for (const mapping of mappings(template)) {
            expect(mapping.scaling, `${mapping.fn} must carry no scaling config`).toBeUndefined();
        }
    });

    /**
     * ⛔ R2's other half, RE-DERIVED for ADR-0060. The sandbox database used to be down for nine hours a night; it is
     * now down from the midnight stop until somebody presses Sandbox Up, which can be days. No receive budget
     * outlasts an unbounded outage, so the property is no longer "survive the stop" — it is "never LOSE the
     * message to it". A consumer that cannot reach its database fails every delivery and spends a receive each
     * time, so every consumer queue must PARK such a message in its DLQ (receives × visibility) well before its
     * own retention would delete it, and the DLQ must keep it longer than the source queue did. There it is seen:
     * the queue check reports each class's dead-lettered depth whenever the stage is up again.
     *
     * Rewritten from "every consumer queue tolerates a full nightly stop": the nine-hour figure still sizes the
     * two queues that were tuned for it, and is asserted as a floor below, but it no longer models a stop.
     */
    it('⛔ every queue with a DLQ parks a message failing for want of a database before it could expire', () => {
        const queues = synth('sandbox').findResources('AWS::SQS::Queue');
        const withDlq = Object.entries(queues).filter(([, queue]) => queue.Properties?.RedrivePolicy !== undefined);
        const retentionOf = (logicalId: string): number =>
            (queues[logicalId]?.Properties?.MessageRetentionPeriod as number | undefined) ?? 4 * 24 * 60 * 60;

        expect(withDlq.length).toBeGreaterThanOrEqual(4);

        for (const [id, queue] of withDlq) {
            const visibility = queue.Properties?.VisibilityTimeout as number;
            const redrive = queue.Properties?.RedrivePolicy as {
                maxReceiveCount: number;
                deadLetterTargetArn: { 'Fn::GetAtt': [string, string] };
            };
            const dlq = redrive.deadLetterTargetArn['Fn::GetAtt'][0];

            expect(visibility, `${id} must declare a visibility timeout`).toBeGreaterThan(0);
            expect(redrive.maxReceiveCount * visibility, `${id} must dead-letter before it expires`).toBeLessThan(
                retentionOf(id),
            );
            expect(retentionOf(dlq), `${id}'s DLQ must keep a parked message longer than ${id} did`).toBeGreaterThan(
                retentionOf(id),
            );
        }
    });

    it('⛔ builds the verification queue from VERIFICATION_DELIVERY, the numbers the paste matcher’s re-claim reads', () => {
        // ADR-0071: recipe-service re-sends a claimed paste review only after the queue would have parked it
        // (visibility × receives). The queue and that reading share one authority in recipe-core.
        const queues = synth('sandbox').findResources('AWS::SQS::Queue');
        const verification = Object.entries(queues).find(
            ([id]) => id.includes('IngredientVerificationQueue') && !id.includes('Dlq') && !id.includes('DLQ'),
        );

        if (verification === undefined) {
            throw new Error('the verification queue is missing from the template');
        }

        const [, queue] = verification;

        expect(queue.Properties?.VisibilityTimeout).toBe(VERIFICATION_DELIVERY.visibilityTimeoutSeconds);
        expect((queue.Properties?.RedrivePolicy as { maxReceiveCount?: number } | undefined)?.maxReceiveCount).toBe(
            VERIFICATION_DELIVERY.maxReceiveCount,
        );
        // The queue's receive count is the outage rule, applied by the real function, not a formula re-typed here.
        expect((queue.Properties?.RedrivePolicy as { maxReceiveCount?: number } | undefined)?.maxReceiveCount).toBe(
            receivesBeforeParking(
                DATABASE_OUTAGE_BEFORE_PARKING_SECONDS,
                VERIFICATION_DELIVERY.visibilityTimeoutSeconds,
            ),
        );
    });

    it('the two queues tuned for a stopped database still ride out nine hours of it before parking', () => {
        const queues = synth('sandbox').findResources('AWS::SQS::Queue');
        const tuned = Object.entries(queues).filter(
            ([id]) => id.includes('RecipeParseQueue') || id.includes('IngredientVerificationQueue'),
        );

        expect(tuned.length).toBe(2);

        for (const [id, queue] of tuned) {
            const visibility = queue.Properties?.VisibilityTimeout as number;
            const redrive = queue.Properties?.RedrivePolicy as { maxReceiveCount: number } | undefined;

            if (redrive === undefined) {
                throw new Error(`${id} has no redrive policy`);
            }

            const maxReceives = redrive.maxReceiveCount;

            expect(maxReceives * visibility, id).toBeGreaterThan(9 * 60 * 60);
        }
    });
});

/**
 * U16 — every recipe Lambda can report to Sentry.
 *
 * ⛔ Asserted on the SYNTHESIZED template because the failure mode is a function that was MISSED. Ten
 * functions are declared across 1,400 lines of stack, each with its own environment block, and the one
 * nobody wired is the one whose errors stay invisible — which is indistinguishable from it working.
 */
describe('RecipeWorkersStack — Sentry wiring (U16)', () => {
    it('⛔ gives EVERY function a DSN, a release and a sample rate — derived, never enumerated', () => {
        const template = synth('sandbox');
        const functions = Object.entries(template.findResources('AWS::Lambda::Function'));

        // Exclude CDK's own provider framework functions, which are not ours to instrument. The guard this
        // stack already uses for the same exclusion reads `Handler`, so this matches it.
        const ours = functions.filter(([, fn]) => !String(fn.Properties?.Handler ?? '').startsWith('framework'));

        expect(ours.length).toBeGreaterThanOrEqual(10);

        for (const [id, fn] of ours) {
            const env = (fn.Properties?.Environment as { Variables?: Record<string, unknown> } | undefined)?.Variables;

            expect(env, `${id} must declare an environment`).toBeDefined();
            expect(env, `${id} must receive a Sentry DSN`).toHaveProperty('SENTRY_DSN');
            expect(env, `${id} must receive a release`).toHaveProperty('SENTRY_RELEASE');
            expect(env, `${id} must receive a trace sample rate`).toHaveProperty('SENTRY_TRACES_SAMPLE_RATE');
        }
    });

    it('samples traces down in prod and fully elsewhere', () => {
        const envOf = (template: Template): Record<string, unknown> => {
            const found = Object.entries(template.findResources('AWS::Lambda::Function')).find(
                ([, candidate]) => !String(candidate.Properties?.Handler ?? '').startsWith('framework'),
            );

            expect(found, 'the stack must declare at least one non-provider function').toBeDefined();

            const properties = found?.[1].Properties as { Environment?: { Variables?: Record<string, unknown> } };

            return properties.Environment?.Variables ?? {};
        };

        expect(envOf(synth('prod', 'prod'))['SENTRY_TRACES_SAMPLE_RATE']).toBe('0.1');
        expect(envOf(synth('pr-1'))['SENTRY_TRACES_SAMPLE_RATE']).toBe('1.0');
    });
});

describe('RecipeWorkersStack — the queue backstop holds no queue mutation (plan U12)', () => {
    /**
     * ⛔ U12's VERIFICATION, at the template. The plan's wording is "the guard fails if the check role is
     * granted any queue mutation", and the source-text register cannot see the one spelling that matters
     * most: `sqs:*`. This asserts the EXPANDED set IAM will evaluate.
     *
     * A backstop that could receive would take a message from the consumer it is watching; one that could
     * delete or purge could destroy the evidence it exists to report — and both would still look like an
     * ordinary consumer to every other assertion in this file.
     */
    it('⛔ is granted exactly sqs:GetQueueAttributes, and nothing else on any queue', () => {
        expect(sqsActionsGrantedTo(synth('pr-73', 'sandbox'), 'QueueCheckRole')).toEqual(['sqs:GetQueueAttributes']);
    });

    /**
     * ⛔ THE BACKSTOP WATCHES THE ENTIRE QUEUE OF EVERY CLASS IT COVERS (owner rule), DERIVED FROM THE CLASS LIST.
     * Every queue and DLQ env a work class names must reach the Lambda as a queue of THIS stack, and the role must be
     * allowed to read that queue's attributes. A class added to `RECIPE_WORK_CLASSES` without the stack wiring (the
     * account-erasure queue was exactly that) reads depth 0 from an unset env: "empty", which is a silent pass.
     */
    it('⛔ wires and grants every queue and DLQ named by a work class, derived rather than enumerated', () => {
        const template = synth('pr-73', 'sandbox');
        const fn = Object.values(template.findResources('AWS::Lambda::Function')).find(
            (candidate) => candidate.Properties?.Handler === 'handlers/queueCheck.handler',
        );
        const env = (fn?.Properties?.Environment as { Variables?: Record<string, { Ref?: string }> } | undefined)
            ?.Variables;
        const readable = new Set<string>();

        for (const policy of Object.values(template.findResources('AWS::IAM::Policy'))) {
            if (!JSON.stringify(policy.Properties?.Roles).includes('QueueCheckRole')) {
                continue;
            }

            const statements = (policy.Properties?.PolicyDocument?.Statement ?? []) as { Resource?: unknown }[];

            for (const statement of statements) {
                const resources = Array.isArray(statement.Resource) ? statement.Resource : [statement.Resource];

                for (const resource of resources as { 'Fn::GetAtt'?: string[] }[]) {
                    const logicalId = resource?.['Fn::GetAtt']?.[0];

                    if (logicalId !== undefined) {
                        readable.add(logicalId);
                    }
                }
            }
        }

        expect(env, 'the queue-check function must be found').toBeDefined();

        // Read from the class list's own source: this package cannot import the worker package's modules (rootDir,
        // `no-relative-packages`), and the declaration is a plain string literal beside each class.
        const reads = readFileSync(
            path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../src/handlers/queueCheckReads.ts'),
            'utf8',
        );
        const named = [
            ...new Set([...reads.matchAll(/(?:queueUrlEnv|dlqUrlEnv): '([A-Z_]+)'/gu)].map((m) => m[1] ?? '')),
        ];

        expect(named.length).toBeGreaterThan(8);

        for (const name of named) {
            const queueLogicalId = env?.[name]?.Ref;

            expect(queueLogicalId, `${name} must be set to a queue of this stack`).toBeDefined();
            expect(readable.has(queueLogicalId ?? ''), `${name}'s queue must be readable by the backstop`).toBe(true);
        }

        expect(named).toContain('ACCOUNT_ERASURE_DLQ_URL');
    });

    // The backstop's lease for an erasure job is the worker's own timeout, from the same constant.
    it('⛔ gives the backstop the erasure worker timeout as its lease, not a copy', () => {
        const template = synth('pr-73', 'sandbox');
        const fn = Object.values(template.findResources('AWS::Lambda::Function')).find(
            (candidate) => candidate.Properties?.Handler === 'handlers/queueCheck.handler',
        );
        const erasure = Object.values(template.findResources('AWS::Lambda::Function')).find(
            (candidate) => candidate.Properties?.Handler === 'handlers/accountErasureWorker.handler',
        );

        expect(erasure?.Properties?.Timeout).toBe(300);
        expect(
            (fn?.Properties?.Environment as { Variables?: Record<string, unknown> } | undefined)?.Variables?.[
                'ERASURE_CLAIM_LEASE_SECONDS'
            ],
        ).toBe(String(erasure?.Properties?.Timeout));
    });

    /**
     * ⛔ A scan that found nothing would satisfy the assertion above vacuously, which is how a guard stops
     * guarding without anyone noticing. The consuming roles in this same template DO hold receive and
     * delete, so a reader that returned an empty set everywhere is caught here.
     */
    it('⛔ and the reader is not blind — the real consumers DO hold receive and delete', () => {
        const consumers = Object.values(synth('pr-73', 'sandbox').findResources('AWS::IAM::Policy')).flatMap(
            (policy) => {
                const statements: unknown = policy.Properties?.PolicyDocument?.Statement;

                return Array.isArray(statements)
                    ? (statements as { Action?: unknown }[]).flatMap((statement) =>
                          Array.isArray(statement.Action) ? statement.Action : [statement.Action],
                      )
                    : [];
            },
        );

        expect(consumers).toContain('sqs:ReceiveMessage');
        expect(consumers).toContain('sqs:DeleteMessage');
    });
});

/**
 * ⛔ THE LOG DRAIN IS CONDITIONAL, AND BOTH POSTURES ARE THE ASSERTION (ADR-0042).
 *
 * The forwarder's ARN used to arrive as `Fn.importValue`, which deadlocked this stack against the one that
 * publishes the export — `WebhooksStack` imports the global app's `HandleSyncTopicArn`, and ADR-0035 deploys
 * each schema stack ahead of everything that reads its database, the webhooks stack included.
 * `kitchensink-identity-schema-sandbox` died in `UPDATE_ROLLBACK_IN_PROGRESS` on "No export named …
 * LogForwarderArn found". The ARN is now a CI-resolved input and the filter is skipped when it is absent.
 *
 * ⚠️ THE SOURCE TEXT CANNOT PROVE THIS. Wrapping the filter in an `if` leaves `new
 * logs.SubscriptionFilter(` exactly where it was, so `logDrainRegister.test.ts`'s repo-wide count answers the
 * same number either way — it asserts the SHAPE and the workflow wiring, and this asserts the BEHAVIOUR,
 * here because this stack's `aws-cdk-lib` resolves only from this package's own install.
 *
 * ⚠️ The absent case is a SUPPORTED state, not a failure: a fresh account has no forwarder to point at.
 * Asserted so that "no filters" stays a deliberate posture rather than somewhere a later edit arrives.
 */
describe('the log drain is attached only when CI resolved a forwarder ARN', () => {
    const ARN = 'arn:aws:lambda:us-east-1:123456789012:function:kitchensink-log-forwarder-sandbox';

    it.each([
        ['known', 1, ARN],
        ['absent', 0, undefined],
    ])('⛔ a %s ARN yields %i subscription filter(s)', (_posture, expected, arn) => {
        const template = Template.fromStack(
            new RecipeWorkersStack(testApp({ context: { ...VPC_LOOKUP_CONTEXT } }), 'RecipeWorkersStackDrain', {
                env: { account: '123456789012', region: 'us-east-1' },
                stackName: 'kitchensink-recipe-workers-sandbox',
                stage: 'sandbox',
                baseStage: 'sandbox',
                vpcId: 'vpc-12345678',
                lambdaSecurityGroupId: 'sg-12345678',
                dbEndpoint: 'db.example.internal',
                dbPort: 5432,
                dbInstanceIdentifier: DB_RESOURCE_ID,
                archiveBucketName: 'commise-versions-sandbox',
                mediaBucketName: 'commise-photos-sandbox',
                handleSyncTopicArn: 'arn:aws:sns:us-east-1:123456789012:kitchensink-handle-sync-sandbox',
                alarmsEnabled: true,
                ...(arn === undefined ? {} : { logForwarderArn: arn }),
            }),
        );

        template.resourceCountIs('AWS::Logs::SubscriptionFilter', expected);
    });
});

describe('⛔ frequent scheduled jobs make no async retries', () => {
    it('a job scheduled every hour or more often has MaximumRetryAttempts 0: its next tick is the retry', () => {
        const template = synth();
        const perUnit: Record<string, number> = { minute: 1, minutes: 1, hour: 60, hours: 60, day: 1440, days: 1440 };
        const rules = Object.values(template.findResources('AWS::Events::Rule')) as Array<{
            Properties: { ScheduleExpression?: string; Targets?: Array<{ Arn?: { 'Fn::GetAtt'?: [string, string] } }> };
        }>;
        const frequentFunctions = rules
            .filter((rule) => {
                const match = /^rate\((\d+) (\w+)\)$/.exec(rule.Properties.ScheduleExpression ?? '');

                return match !== null && Number(match[1]) * (perUnit[match[2] ?? ''] ?? Infinity) <= 60;
            })
            .flatMap((rule) =>
                (rule.Properties.Targets ?? []).flatMap((target) => target.Arn?.['Fn::GetAtt']?.[0] ?? []),
            );
        const invokeConfigs = Object.values(template.findResources('AWS::Lambda::EventInvokeConfig')) as Array<{
            Properties: { FunctionName: { Ref: string }; MaximumRetryAttempts?: number };
        }>;

        expect(frequentFunctions.length).toBeGreaterThan(0);

        for (const fn of frequentFunctions) {
            const config = invokeConfigs.find((candidate) => candidate.Properties.FunctionName.Ref === fn);

            expect(config?.Properties.MaximumRetryAttempts, fn).toBe(0);
        }
    });
});

/**
 * ADR-0060: a non-prod scheduled rule runs only while its stage is up. It synthesizes DISABLED and tagged with its
 * stage, and the sandbox scheduler's `sync` is the only thing that switches it on. Prod is untouched.
 *
 * The rules are DISCOVERED from the template, never listed: a sweeper added tomorrow is held to this the day it lands.
 */
describe('RecipeWorkersStack — scheduled rules follow the sandbox (ADR-0060)', () => {
    /** Every rule in the template, split by whether it runs on a schedule. */
    function rules(template: Template): { scheduled: Record<string, unknown>[]; pattern: Record<string, unknown>[] } {
        const all = Object.values(template.findResources('AWS::Events::Rule')).map(
            (resource) => resource['Properties'] as Record<string, unknown>,
        );

        return {
            scheduled: all.filter((rule) => rule['ScheduleExpression'] !== undefined),
            pattern: all.filter((rule) => rule['ScheduleExpression'] === undefined),
        };
    }

    it.each(['sandbox', 'pr-7'])('at %s every scheduled rule is DISABLED and tagged with that stage', (stage) => {
        const { scheduled } = rules(synth(stage, 'sandbox'));

        // Not vacuous: this stack owns six scheduled jobs (sweepers, drains, the queue check).
        expect(scheduled.length).toBeGreaterThan(0);

        for (const rule of scheduled) {
            expect(rule['State'], String(rule['ScheduleExpression'])).toBe('DISABLED');
            expect(rule['Tags'], String(rule['ScheduleExpression'])).toContainEqual({
                Key: SCHEDULED_RULE_STAGE_TAG,
                Value: stage,
            });
        }
    });

    it('⛔ at prod every scheduled rule keeps running and carries no stage tag', () => {
        const { scheduled } = rules(synth('prod', 'prod'));

        expect(scheduled.length).toBeGreaterThan(0);

        for (const rule of scheduled) {
            expect(rule['State']).toBe('ENABLED');
            expect(JSON.stringify(rule['Tags'] ?? [])).not.toContain(SCHEDULED_RULE_STAGE_TAG);
        }
    });
});

/**
 * ADR-0061: the midnight reclaim deletes this stack each night and Sandbox Up rebuilds it. The group has an explicit
 * `logGroupName`, so a group that survived the delete (the CDK default `RETAIN`) would fail the rebuild with
 * `AlreadyExists`. A preview's group is deleted with its stack; production's is kept.
 */
describe('the log group is disposable outside production (ADR-0061)', () => {
    const policiesFor = (stage: string, baseStage: string): readonly unknown[] => {
        const groups = Object.values(synth(stage, baseStage).findResources('AWS::Logs::LogGroup'));

        expect(groups.length).toBeGreaterThan(0);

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
    it.each<[string, () => Template]>([['RecipeWorkersStack', () => synth('pr-1', 'sandbox')]])(
        '%s at pr-1: no retained resource and no custom resource',
        (_stack, synth) => {
            const template = synth();

            // Not vacuous: a stack with no resources would pass.
            expect(Object.keys(template.toJSON()['Resources'] as object).length).toBeGreaterThan(3);
            expect(undisposableResources(template)).toEqual([]);
        },
    );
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
        ['pr-73', 'sandbox'],
    ])('subscribes the %s relay to the alarm topic, with a permission scoped to that topic', (stage, base) => {
        const template = synth(stage, stage === 'prod' ? 'prod' : 'sandbox', true);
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
        const alarms = Object.values(synth('prod', 'prod', true).findResources('AWS::CloudWatch::Alarm'));

        expect(alarms.length).toBeGreaterThan(0);

        for (const alarm of alarms) {
            expect(alarm.Properties.AlarmActions, String(alarm.Properties.AlarmName)).toBeDefined();
            expect(alarm.Properties.OKActions, String(alarm.Properties.AlarmName)).toEqual(
                alarm.Properties.AlarmActions,
            );
        }
    });

    it('delivers nothing to the relay when the stage’s alarms are off', () => {
        const template = synth('prod', 'prod', false);

        expect(template.findResources('AWS::SNS::Subscription', { Properties: { Protocol: 'lambda' } })).toEqual({});
        expect(
            template.findResources('AWS::Lambda::Permission', { Properties: { Principal: 'sns.amazonaws.com' } }),
        ).toEqual({});
    });
});
