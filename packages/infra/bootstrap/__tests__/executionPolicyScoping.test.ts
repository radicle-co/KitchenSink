/**
 * Create-versus-modify scoping (ADR-0065): the guard that name scoping alone is NOT the boundary.
 *
 * A name pattern (`kitchensink-*`) plus a Deny on `*-prod*` looks tight and is not, for two measured reasons:
 *
 * - CloudFormation TRUNCATES a generated name (`<stack>-<LogicalId>-<hash>`, capped at 64 characters for Lambda and
 *   IAM roles), and the stage token is the part that is cut: the prod router function is named
 *   `us-east-1SandboxRouterprodRouterFunction...` and another is `kitchensink-sandox...`. A Deny on `-prod` misses
 *   those, and so does a name Allow that is meant to keep a branch out of production.
 * - Some resources are addressed by an id with no name at all (a REST API, a cache policy, an ALB listener), so a name
 *   pattern cannot reach them and an unconditioned Allow on them reaches the other application too.
 *
 * So CREATE actions are scoped by name, and every MODIFY, DELETE or READ-OF-CONFIGURATION action carries the
 * `kitchensink:tier` tag condition: a resource without the tag matches nothing, so the grant fails
 * CLOSED. This file holds that rule three ways: by fixture (names the tree does not hold today), by structure (every
 * mutating statement is classified, and an unclassified one fails), and by the residuals being NAMED so no guard implies
 * they are scoped.
 */
import { describe, expect, it } from 'vitest';

import { buildExecutionPolicy } from '../src/executionPolicy.js';
import { ACCOUNT, REGION, type PolicyDocument, type Statement } from '../src/policyDocument.js';
import { anyAllow, covers, unconditionalAllow, unconditionalDeny } from '../src/policyEval.js';
import { QUALIFIERS, TIER_TAG_KEY, tierTagValue, type QualifierName } from '../src/qualifiers.js';
import { allows as evaluates } from './boundaryEval.js';
import { iamCatalogue } from './iamCatalogueFixture.js';

const stageQualifiers = [QUALIFIERS.nonprod, QUALIFIERS.prod] as const;
const TAG_KEY = `aws:ResourceTag/${TIER_TAG_KEY}`;

const documents = (qualifier: QualifierName): readonly PolicyDocument[] =>
    buildExecutionPolicy(qualifier).map((part) => part.document);

const statements = (qualifier: QualifierName): readonly Statement[] =>
    documents(qualifier).flatMap((document) => [...document.Statement]);

/** Reachable with certainty: an unconditioned Allow covers it and no unconditioned Deny does. */
const reachable = (qualifier: QualifierName, action: string, resource: string): boolean =>
    unconditionalAllow(documents(qualifier), action, resource) &&
    !unconditionalDeny(documents(qualifier), action, resource);

const READ_ONLY = /^[a-z0-9-]+:(Get|List|Describe|BatchGet|View|GET$)/u;

const isMutating = (statement: Statement): boolean => statement.Action.some((action) => !READ_ONLY.test(action));

// IAM's own `iam:ResourceTag` counts too: it is the key `iam:PassRole` is authorized by (see executionPolicyTierTag).
const carriesOwnTierTag = (statement: Statement, qualifier: QualifierName): boolean =>
    [TAG_KEY, TAG_KEY.replace(/^aws:/u, 'iam:')].some(
        (key) => statement.Condition?.['StringEquals']?.[key] === tierTagValue(qualifier),
    );

/**
 * Mutating statements that are scoped by a CREATE-time name, or by a condition on the REQUEST rather than on the
 * resource (a tag-on-create action, a boundary, a service-linked-role name, a record name, a domain, a KMS service).
 * The resource does not exist yet, or the condition is the whole scope, so a resource tag cannot be asked for.
 */
const CREATE_OR_REQUEST_SCOPED: Readonly<Record<string, string>> = {
    LambdaCreate: 'creates a function under a kitchensink name',
    SqsCreate: 'creates a queue under a kitchensink name',
    SnsCreate: 'creates a topic under a kitchensink name',
    DynamoDbCreate: 'creates a table under a kitchensink name',
    RdsCreate: 'creates a database or subnet group under a kitchensink name',
    EventsCreate: 'creates a rule or bus under a kitchensink name (PutRule also overwrites: the names carry the stage)',
    EcsCreate: 'creates a cluster or service under a kitchensink name',
    EcsRegisterTaskDefinition:
        'RegisterTaskDefinition takes no resource (the family is unprefixed): a NEW revision only',
    LogGroupsCreate: 'creates a log group under a kitchensink name',
    SecretsCreate: 'CreateSecret and GetRandomPassword take no resource',
    ElbCreate: 'creates a load balancer or target group; has no name to scope',
    ElbTagOnCreate: 'elasticloadbalancing:AddTags only while creating (elasticloadbalancing:CreateAction)',
    Ec2Create: 'creates network resources; has no name to scope, the request must carry the tier tag',
    Ec2TagOnCreate: 'ec2:CreateTags only while creating (ec2:CreateAction)',
    CloudFrontCreate:
        'creates distributions, functions and stores; has no name to scope, the request must carry the tier tag',
    TagNew: 'adds a tag only when the request carries the tier tag, to NAMED resources (the other path is the resource tag)',
    WebAclCreate: 'creates the public read firewall list under its one name, the request must carry the tier tag',
    AcmRequest: 'requests a certificate for this tier domain only (acm:DomainNames)',
    ApiGatewayCreate: 'creates a REST API or domain name; has no name to scope',
    StatesCreate: 'creates a state machine; the generated name carries no prefix',
    IamCreateCappedRoles: 'creates a role only under the qualifier boundary',
    IamAttachAwsPolicies: 'attaches only the named AWS policies, only under the qualifier boundary',
    IamServiceLinkedRoles: 'creates only the named service-linked roles',
    KmsThroughServices: 'uses a key only through the named services',
    Route53Records: 'writes only this tier record names',
};

/**
 * Mutating statements that are NOT stack-tag scoped and are not create-only. These are the residuals: each is here
 * because the resource type cannot carry the tag or is addressed by an id, and the reason is the reason it cannot.
 * A guard that implied these were scoped would be lying, so they are named, and `executionPolicy.ts` states them.
 */
const NAMED_RESIDUALS: Readonly<Record<string, string>> = {
    S3OwnBuckets: 'CloudFormation tags a bucket AFTER creating it, so a tag condition would refuse the tagging itself',
    SchedulerSchedules: 'schedules cannot be tagged',
    SsmParameters: 'explicit names carry the stage as a path segment; the Deny on the other tier path holds',
    CloudWatchAlarms: 'explicit names end in the stage; the Deny on the other tier names holds',
    CloudWatchDashboards: 'dashboards cannot be tagged; the tier is in the name pattern',
    IamInstanceProfiles: 'instance profiles cannot be tagged',
    IamPassRoleToEc2:
        "EC2 evaluates an instance profile's PassRole with no role tags in its context; scoped to the tier's own role names, passed to EC2 only",
    CloudFrontPolicies:
        'cache, origin-request, response-headers policies and access controls are addressed by id and cannot be tagged; key-value stores and router functions are not scoped by a tag here',
    CloudFrontKeyMaterial:
        'key groups and public keys have no resource type in the Service Authorization Reference, so their actions authorize on "*" only',
    AppAutoScaling: 'Application Auto Scaling takes no resource-level scope; limited to ECS service desired count',
    ApiGatewayAccount: 'the account-level API Gateway settings are a singleton',
    LogDeliveries: 'log deliveries take no resource-level scope',
    LambdaEventSourceMappings:
        'an event source mapping is addressed by uuid; limited to kitchensink functions by lambda:FunctionArn',
    LambdaEventSourceMappingsGone:
        'on a mapping that no longer exists AWS authorizes Delete and Get on "*" with no lambda:FunctionArn, and CloudFormation confirms every delete that way; an existing mapping still carries the key and must name a kitchensink function',
    SecretsOwn: 'explicit secret names carry the stage as a path segment',
    EcsDeregisterTaskDefinition:
        'DeregisterTaskDefinition has no resource type in the reference, so it authorizes on "*" and no tag or name can narrow it',
    EventsBusPermissions: 'PutPermission and RemovePermission honour no resource tag; event-bus names carry the stage',
    Ec2CreateNameOnly:
        'RunInstances and CreateNetworkInterface create several resources in one request and CloudFormation tags only one of them, so asking each for the tier tag would deny the create',
    EventsRuleTargets:
        "CloudFormation sets a new rule's targets before it tags the rule, so the tier tag may be absent: allowed when it is this tier's or absent; another tier's tagged rule is refused by the other-tier tag Deny",
    DynamoDbStreamTags:
        "a table's stream takes no request tag, and a refused stream tag makes CloudFormation create the table untagged; the stream is named by its table",
    EventsCreateNameOnly:
        'CloudFormation calls PutRule with no tags and tags the rule in a second call, so a request-tag condition refuses every create; rule names carry the stage, and a truncated generated name is held by the other-tier tag Deny',
    CloudFrontCreateNameOnly:
        'cache, origin-request and response-headers policies, access controls, key groups, public keys honour no request tag in the reference',
    ApiGatewayTags: 'the tags of an API Gateway resource are addressed by the tagged resource ARN',
    Ec2TagByStack:
        'rollback fallback: ec2:CreateTags and ec2:DeleteTags on a resource whose CloudFormation stack-name system tag is this tier, because the tier tag is gone after a rollback and a tag action has no request path',
};

describe.each(stageQualifiers)('executionPolicy(%s) — create versus modify', (qualifier) => {
    const mutating = statements(qualifier).filter((statement) => statement.Effect === 'Allow' && isMutating(statement));

    it('classifies EVERY mutating Allow: stack-tag scoped, create/request scoped, or a named residual', () => {
        const unclassified = mutating
            .filter(
                (statement) =>
                    !carriesOwnTierTag(statement, qualifier) &&
                    CREATE_OR_REQUEST_SCOPED[statement.Sid] === undefined &&
                    NAMED_RESIDUALS[statement.Sid] === undefined,
            )
            .map((statement) => statement.Sid);

        expect(unclassified).toEqual([]);
    });

    it('never lets a stack-tag statement and a create statement be the same statement', () => {
        const both = mutating.filter(
            (statement) =>
                carriesOwnTierTag(statement, qualifier) && CREATE_OR_REQUEST_SCOPED[statement.Sid] !== undefined,
        );

        expect(both.map((statement) => statement.Sid)).toEqual([]);
    });

    it('keeps a create statement to create-class actions', () => {
        const createSids = new Set(Object.keys(CREATE_OR_REQUEST_SCOPED));
        const offenders = mutating
            .filter((statement) => createSids.has(statement.Sid))
            .flatMap((statement) => statement.Action.map((action) => `${statement.Sid}:${action}`))
            .filter((entry) =>
                /:[a-z0-9-]+:(Delete|Update|Modify|Detach|Disassociate|Remove|Revoke|Terminate|Stop)/iu.test(entry),
            );

        expect(offenders).toEqual([]);
    });
});

it('lists no classification for a statement that no stage tier holds (a stale entry hides the next gap)', () => {
    const sids = new Set(stageQualifiers.flatMap((qualifier) => statements(qualifier).map(({ Sid }) => Sid)));
    const stale = [...Object.keys(CREATE_OR_REQUEST_SCOPED), ...Object.keys(NAMED_RESIDUALS)].filter(
        (sid) => !sids.has(sid),
    );

    expect(stale).toEqual([]);
});

/** Mutating actions on resources whose names CloudFormation truncated so the stage token is gone. */
const TRUNCATED_NAMES = (stagePrefix: string): ReadonlyArray<readonly [string, string]> => [
    [
        'lambda:UpdateFunctionCode',
        `arn:aws:lambda:${REGION}:${ACCOUNT}:function:kitchensink-${stagePrefix}-webho-DeletionFn-ABC123`,
    ],
    [
        'lambda:DeleteFunction',
        `arn:aws:lambda:${REGION}:${ACCOUNT}:function:kitchensink-${stagePrefix}-webho-DeletionFn-ABC123`,
    ],
    [
        'lambda:UpdateFunctionConfiguration',
        `arn:aws:lambda:${REGION}:${ACCOUNT}:function:kitchensink-${stagePrefix}-webho-DeletionFn-ABC123`,
    ],
    ['iam:UpdateAssumeRolePolicy', `arn:aws:iam::${ACCOUNT}:role/kitchensink-${stagePrefix}-servi-TaskRole-ABC123`],
    ['iam:DeleteRole', `arn:aws:iam::${ACCOUNT}:role/kitchensink-${stagePrefix}-servi-TaskRole-ABC123`],
    ['iam:PassRole', `arn:aws:iam::${ACCOUNT}:role/kitchensink-${stagePrefix}-servi-TaskRole-ABC123`],
    ['sqs:DeleteQueue', `arn:aws:sqs:${REGION}:${ACCOUNT}:kitchensink-${stagePrefix}-recip-Queue-ABC123`],
    ['sns:DeleteTopic', `arn:aws:sns:${REGION}:${ACCOUNT}:kitchensink-${stagePrefix}-handl-Topic-ABC123`],
    [
        'dynamodb:DeleteTable',
        `arn:aws:dynamodb:${REGION}:${ACCOUNT}:table/kitchensink-${stagePrefix}-messa-Table-ABC123`,
    ],
    [
        'ecs:UpdateService',
        `arn:aws:ecs:${REGION}:${ACCOUNT}:service/kitchensink-${stagePrefix}-netwo-Cluster-ABC123/svc`,
    ],
    ['ecs:DeleteCluster', `arn:aws:ecs:${REGION}:${ACCOUNT}:cluster/kitchensink-${stagePrefix}-netwo-Cluster-ABC123`],
    ['events:DeleteRule', `arn:aws:events:${REGION}:${ACCOUNT}:rule/kitchensink-${stagePrefix}-recip-Rule-ABC123`],
    ['rds:DeleteDBInstance', `arn:aws:rds:${REGION}:${ACCOUNT}:db:kitchensink-${stagePrefix}-data-databa-abc123`],
    [
        'logs:DeleteLogGroup',
        `arn:aws:logs:${REGION}:${ACCOUNT}:log-group:kitchensink-${stagePrefix}-recip-Group-ABC123`,
    ],
];

/** Mutating actions on things the OTHER application owns, shaped the way they are really addressed. */
const OTHER_APPLICATION: ReadonlyArray<readonly [string, string]> = [
    ['apigateway:PATCH', `arn:aws:apigateway:${REGION}::/restapis/abc123`],
    ['apigateway:DELETE', `arn:aws:apigateway:${REGION}::/restapis/abc123/stages/live`],
    ['apigateway:PUT', `arn:aws:apigateway:${REGION}::/domainnames/api.armoury.example`],
    ['ecs:UpdateService', `arn:aws:ecs:${REGION}:${ACCOUNT}:service/armoury-cluster/api`],
    [
        'elasticloadbalancing:CreateRule',
        `arn:aws:elasticloadbalancing:${REGION}:${ACCOUNT}:listener/app/armoury-alb/abc/def`,
    ],
    [
        'elasticloadbalancing:ModifyListener',
        `arn:aws:elasticloadbalancing:${REGION}:${ACCOUNT}:listener/app/armoury-alb/abc/def`,
    ],
    [
        'elasticloadbalancing:DeleteLoadBalancer',
        `arn:aws:elasticloadbalancing:${REGION}:${ACCOUNT}:loadbalancer/app/armoury-alb/abc`,
    ],
    ['lambda:UpdateFunctionCode', `arn:aws:lambda:${REGION}:${ACCOUNT}:function:armoury-handler`],
    ['iam:UpdateAssumeRolePolicy', `arn:aws:iam::${ACCOUNT}:role/armoury-task`],
    ['sqs:DeleteQueue', `arn:aws:sqs:${REGION}:${ACCOUNT}:armoury-queue`],
    ['ec2:DeleteSecurityGroup', `arn:aws:ec2:${REGION}:${ACCOUNT}:security-group/sg-0123456789abcdef0`],
    ['ec2:AuthorizeSecurityGroupIngress', `arn:aws:ec2:${REGION}:${ACCOUNT}:security-group/sg-0123456789abcdef0`],
    ['ec2:TerminateInstances', `arn:aws:ec2:${REGION}:${ACCOUNT}:instance/i-0123456789abcdef0`],
    ['cloudfront:UpdateDistribution', `arn:aws:cloudfront::${ACCOUNT}:distribution/E1ABCDEFGHIJKL`],
    ['acm:DeleteCertificate', `arn:aws:acm:${REGION}:${ACCOUNT}:certificate/00000000-0000-0000-0000-000000000000`],
    ['states:DeleteStateMachine', `arn:aws:states:${REGION}:${ACCOUNT}:stateMachine:armoury-flow`],
    ['rds:DeleteDBInstance', `arn:aws:rds:${REGION}:${ACCOUNT}:db:armoury-db`],
];

/**
 * Things the other application owns that the execution role CAN reach, by name in `NAMED_RESIDUALS`. Listed so the
 * residual is a recorded fact and a test that flips when it is closed, not a silence: deregistering marks a revision
 * INACTIVE, which stops NEW tasks from starting from it.
 */
const REACHABLE_RESIDUALS: ReadonlyArray<readonly [string, string]> = [
    ['ecs:DeregisterTaskDefinition', `arn:aws:ecs:${REGION}:${ACCOUNT}:task-definition/armoury-api:3`],
];

describe('executionPolicy — named residuals that are reachable (recorded, not hidden)', () => {
    it.each(stageQualifiers.flatMap((qualifier) => REACHABLE_RESIDUALS.map(([a, r]) => [qualifier, a, r] as const)))(
        '%s can %s on %s: no tag or name narrows it',
        (qualifier, action, resource) => {
            expect(reachable(qualifier, action, resource)).toBe(true);
        },
    );
});

describe('executionPolicy — a modify is unreachable without the tier tag', () => {
    it.each(TRUNCATED_NAMES('identity'))(
        'ksnonprod cannot %s on a truncated production name %s',
        (action, resource) => {
            expect(reachable(QUALIFIERS.nonprod, action, resource)).toBe(false);
        },
    );

    it.each(TRUNCATED_NAMES('food'))('ksprod cannot %s on a truncated nonprod name %s', (action, resource) => {
        expect(reachable(QUALIFIERS.prod, action, resource)).toBe(false);
    });

    it.each(stageQualifiers)('%s cannot change anything the other application owns', (qualifier) => {
        for (const [action, resource] of OTHER_APPLICATION) {
            expect(reachable(qualifier, action, resource), `${action} on ${resource}`).toBe(false);
        }
    });

    it('keeps the production router function out of reach of the nonprod tier even though its name has no "-prod"', () => {
        const router = `arn:aws:cloudfront::${ACCOUNT}:function/us-east-1SandboxRouterprodRouterFunction19C5793B`;

        expect(reachable(QUALIFIERS.nonprod, 'cloudfront:UpdateFunction', router)).toBe(false);
        expect(reachable(QUALIFIERS.nonprod, 'cloudfront:DeleteFunction', router)).toBe(false);
    });

    it('still lets the nonprod tier change its own preview router function', () => {
        const router = `arn:aws:cloudfront::${ACCOUNT}:function/us-east-1SandboxRouterpr1RouterFunctionDCCB2930`;

        expect(unconditionalAllow(documents(QUALIFIERS.nonprod), 'cloudfront:UpdateFunction', router)).toBe(true);
        expect(unconditionalDeny(documents(QUALIFIERS.nonprod), 'cloudfront:UpdateFunction', router)).toBe(false);
    });
});

describe.each(stageQualifiers)('executionPolicy(%s) — deploy-time reads', (qualifier) => {
    it('can read the bootstrap-version parameter CloudFormation resolves for every stack', () => {
        const readable = statements(qualifier).some(
            (statement) =>
                statement.Effect === 'Allow' &&
                statement.Action.includes('ssm:GetParameters') &&
                statement.Resource.includes(
                    `arn:aws:ssm:${REGION}:${ACCOUNT}:parameter/cdk-bootstrap/${qualifier}/version`,
                ),
        );

        expect(readable).toBe(true);
    });
});

const mediaFunction = (stage: string): string => `arn:aws:cloudfront::${ACCOUNT}:function/kitchensink-media-${stage}`;

const STAGE_OF = { [QUALIFIERS.nonprod]: 'sandbox', [QUALIFIERS.prod]: 'prod' } as const;

const notItsMediaFunction = (qualifier: (typeof stageQualifiers)[number]): readonly string[] => [
    mediaFunction(qualifier === QUALIFIERS.prod ? 'sandbox' : 'prod'),
    mediaFunction('other'),
    `${mediaFunction(STAGE_OF[qualifier])}2`,
];

const merged = (qualifier: QualifierName): PolicyDocument => ({
    Version: '2012-10-17',
    Statement: statements(qualifier),
});

describe.each(stageQualifiers)('executionPolicy(%s) — the media function', (qualifier) => {
    const own = mediaFunction(STAGE_OF[qualifier]);
    const ownTag = { [TAG_KEY]: tierTagValue(qualifier) };
    const otherTag = { [TAG_KEY]: tierTagValue(qualifier === QUALIFIERS.prod ? QUALIFIERS.nonprod : QUALIFIERS.prod) };

    it.each(['cloudfront:PublishFunction', 'cloudfront:UpdateFunction', 'cloudfront:DeleteFunction'])(
        'can %s on its own media function only while that carries the tier tag',
        (action) => {
            expect(evaluates(merged(qualifier), action, own, ownTag)).toBe(true);
            expect(evaluates(merged(qualifier), action, own, otherTag)).toBe(false);
            expect(evaluates(merged(qualifier), action, own)).toBe(false);

            for (const name of notItsMediaFunction(qualifier)) {
                expect(evaluates(merged(qualifier), action, name, ownTag), name).toBe(false);
            }
        },
    );

    // The evaluators also see the older star statements, so the list is read from the statements that name it.
    it('holds exactly these actions on its own media function', () => {
        const held = statements(qualifier)
            .filter((statement) => statement.Effect === 'Allow' && statement.Sid !== 'TagNew')
            .filter((statement) => statement.Resource.includes(own))
            .flatMap((statement) => statement.Action)
            .sort((a, b) => a.localeCompare(b));

        expect(held).toEqual([
            'cloudfront:DeleteFunction',
            'cloudfront:DescribeFunction',
            'cloudfront:GetFunction',
            'cloudfront:ListTagsForResource',
            'cloudfront:PublishFunction',
            'cloudfront:TagResource',
            'cloudfront:UntagResource',
            'cloudfront:UpdateFunction',
        ]);
    });

    // CloudFormation reads before it creates, when there is no tag to show.
    it('can describe its own media function before that carries a tag', () => {
        expect(evaluates(merged(qualifier), 'cloudfront:DescribeFunction', own)).toBe(true);
    });

    it.each([
        'cloudfront:PublishFunction',
        'cloudfront:UpdateFunction',
        'cloudfront:DeleteFunction',
        'cloudfront:DescribeFunction',
        'cloudfront:UntagResource',
    ])('has no grant of %s on a name beside its media function', (action) => {
        for (const name of notItsMediaFunction(qualifier)) {
            expect(anyAllow(documents(qualifier), action, name), name).toBe(false);
        }
    });

    it.each(['cloudfront:TagResource', 'cloudfront:UntagResource'])(
        'can %s on its own media function once that carries the tier tag, when the request carries no tag',
        (action) => {
            expect(evaluates(merged(qualifier), action, own, ownTag)).toBe(true);
            expect(evaluates(merged(qualifier), action, own, otherTag)).toBe(false);
            expect(evaluates(merged(qualifier), action, own)).toBe(false);

            for (const name of notItsMediaFunction(qualifier)) {
                expect(evaluates(merged(qualifier), action, name, ownTag), name).toBe(false);
            }
        },
    );
});

const webAcl = (scope: string, name: string): string => `arn:aws:wafv2:${REGION}:${ACCOUNT}:${scope}/webacl/${name}`;

const PUBLIC_READ_LIST = webAcl('global', 'kitchensink-public-read-prod/abc');

const WEB_ACL_ACTIONS = [
    'CreateWebACL',
    'DeleteWebACL',
    'GetWebACL',
    'ListTagsForResource',
    'TagResource',
    'UntagResource',
    'UpdateWebACL',
] as const;

const listConditions = (action: string): ReadonlyArray<Statement['Condition']> =>
    statements(QUALIFIERS.prod)
        .filter((statement) => statement.Effect === 'Allow' && covers(statement, action, PUBLIC_READ_LIST))
        .map((statement) => statement.Condition);

describe('executionPolicy — the public read firewall list', () => {
    const requested = { StringEquals: { [`aws:RequestTag/${TIER_TAG_KEY}`]: tierTagValue(QUALIFIERS.prod) } };
    const carried = { StringEquals: { [TAG_KEY]: tierTagValue(QUALIFIERS.prod) } };

    it('is made only with the production tier tag in the request', () => {
        expect(listConditions('wafv2:CreateWebACL')).toEqual([requested]);
    });

    it.each(['wafv2:UpdateWebACL', 'wafv2:DeleteWebACL', 'wafv2:UntagResource'])(
        'allows %s only while the list carries the production tier tag',
        (action) => {
            expect(listConditions(action)).toEqual([carried]);
        },
    );

    it('allows wafv2:TagResource while the list carries the tag, or when the request adds it', () => {
        expect(listConditions('wafv2:TagResource')).toEqual([carried, requested]);
    });

    it.each([
        webAcl('global', 'kitchensink-public-read-prod2/x'),
        webAcl('global', 'kitchensink-public-read-sandbox/x'),
        webAcl('global', 'kitchensink-other/x'),
        webAcl('regional', 'kitchensink-public-read-prod/x'),
        `arn:aws:wafv2:${REGION}:${ACCOUNT}:global/rulegroup/kitchensink-public-read-prod/x`,
        `arn:aws:wafv2:${REGION}:${ACCOUNT}:global/ipset/kitchensink-public-read-prod/x`,
    ])('gives production nothing on %s', (resource) => {
        const built = documents(QUALIFIERS.prod);

        for (const action of WEB_ACL_ACTIONS) {
            expect(anyAllow(built, `wafv2:${action}`, resource), action).toBe(false);
        }
    });

    it.each([
        [QUALIFIERS.prod, WEB_ACL_ACTIONS],
        [QUALIFIERS.nonprod, []],
        [QUALIFIERS.account, []],
    ])('gives %s exactly these list actions of the whole service', (qualifier, expected) => {
        const built = documents(qualifier);
        const granted = iamCatalogue.services['wafv2'].actions.filter((action) =>
            anyAllow(built, `wafv2:${action}`, PUBLIC_READ_LIST),
        );

        expect(granted).toEqual(expected);
    });
});

/** The `wafv2` side of an Allow's resources. `TagNew` is shared by every service, so only its `wafv2` names and `*` count. */
const firewallResources = (statement: Statement): readonly string[] =>
    statement.Resource.filter(
        (resource) => statement.Sid !== 'TagNew' || resource === '*' || resource.startsWith('arn:aws:wafv2:'),
    );

const usesFirewall = (statement: Statement): boolean =>
    statement.Action.some((action) => action.startsWith('wafv2:')) ||
    statement.Resource.some((resource) => resource.startsWith('arn:aws:wafv2:'));

describe('executionPolicy — the firewall service as a whole', () => {
    it.each([
        [QUALIFIERS.prod, [webAcl('global', 'kitchensink-public-read-prod/*')]],
        [QUALIFIERS.nonprod, []],
        [QUALIFIERS.account, []],
    ])('grants %s no firewall resource beyond the public read list', (qualifier, expected) => {
        const resources = statements(qualifier)
            .filter((statement) => statement.Effect === 'Allow' && usesFirewall(statement))
            .flatMap(firewallResources);

        expect([...new Set(resources)]).toEqual(expected);
    });
});
