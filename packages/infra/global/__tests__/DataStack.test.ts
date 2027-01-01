/**
 * ADR-0007 RDS sizing: every stage runs db.t4g.small. Non-prod ran db.t4g.micro until the 1 GB instance was
 * measured starving under preview load (swap ~430 MB, connections dropped while tasks idled), so the class is now
 * one constant and prod's synthesized template is unchanged.
 *
 * ADR-0008 per-stage RDS storage type: prod stays on the default gp2 (unchanged → no prod diff),
 * every non-prod stage uses gp3 with NO provisioned IOPS/throughput (free 3,000-IOPS baseline).
 */
import { Template } from 'aws-cdk-lib/assertions';
import { describe, it, expect } from 'vitest';

import { fingerprintKeyringSecretName } from '@kitchensink/recipe-core/public-version/fingerprint-keyring-name';

import { DataStack } from '../lib/platform/DataStack.js';
import { NetworkStack } from '../lib/platform/NetworkStack.js';
import { mediaDeliveryProps } from './mediaDeliveryProps.js';
import { testApp } from './testApp.js';

const env = { account: '123456789012', region: 'us-east-1' };

const dataTemplate = (stage: string): Template => {
    const app = testApp();
    const network = new NetworkStack(app, `Net-${stage}`, { env, stage });
    const data = new DataStack(app, `Data-${stage}`, { env, network, stage, ...mediaDeliveryProps() });

    return Template.fromStack(data);
};

describe('DataStack handle-sync topic (W8-a.2)', () => {
    it('creates the global handle-sync SNS topic + exports its ARN for producers/subscribers', () => {
        const template = dataTemplate('sandbox');
        template.hasResourceProperties('AWS::SNS::Topic', {
            TopicName: 'kitchensink-handle-sync-sandbox',
        });
        template.hasOutput('HandleSyncTopicArn', {});
    });
});

describe('DataStack per-stage RDS instance class (ADR-0007)', () => {
    it('prod stays on db.t4g.small (unchanged sizing → no prod diff)', () => {
        dataTemplate('prod').hasResourceProperties('AWS::RDS::DBInstance', {
            DBInstanceClass: 'db.t4g.small',
        });
    });

    it('sandbox runs db.t4g.small: the 1 GB micro starved under preview load', () => {
        dataTemplate('sandbox').hasResourceProperties('AWS::RDS::DBInstance', {
            DBInstanceClass: 'db.t4g.small',
        });
    });

    it('an unspecified/dev stage also runs db.t4g.small', () => {
        dataTemplate('dev').hasResourceProperties('AWS::RDS::DBInstance', {
            DBInstanceClass: 'db.t4g.small',
        });
    });

    it('prod keeps exactly one db.t4g.small instance', () => {
        const prodClasses = Object.values(dataTemplate('prod').findResources('AWS::RDS::DBInstance')).map(
            (resource: any) => resource.Properties.DBInstanceClass,
        );

        expect(prodClasses).toEqual(['db.t4g.small']);
    });
});

describe('DataStack per-stage RDS storage type (ADR-0008)', () => {
    it('prod stays on the default gp2 storage (unchanged → no prod diff)', () => {
        dataTemplate('prod').hasResourceProperties('AWS::RDS::DBInstance', {
            StorageType: 'gp2',
        });
    });

    it('sandbox uses cheaper gp3 storage', () => {
        dataTemplate('sandbox').hasResourceProperties('AWS::RDS::DBInstance', {
            StorageType: 'gp3',
        });
    });

    it('an unspecified/dev stage also uses gp3', () => {
        dataTemplate('dev').hasResourceProperties('AWS::RDS::DBInstance', {
            StorageType: 'gp3',
        });
    });

    it('sets NO provisioned IOPS or throughput on gp3 (100 GB uses the free baseline)', () => {
        const instance = Object.values(dataTemplate('sandbox').findResources('AWS::RDS::DBInstance'))[0] as any;

        expect(instance.Properties.StorageType).toBe('gp3');
        expect(instance.Properties.Iops).toBeUndefined();
        expect(instance.Properties.StorageThroughput).toBeUndefined();
    });
});

describe('DataStack RDS teardown policy (ADR-0002: DESTROY, no snapshot)', () => {
    // The instance is `removalPolicy: DESTROY` on purpose (per-stage ephemeral RDS, no orphaned prod
    // snapshot). A regression to RETAIN/SNAPSHOT would silently leave paid resources behind on cleanup.
    it.each(['prod', 'sandbox'])('deletes the RDS instance on stack removal (no snapshot) — %s', (stage) => {
        dataTemplate(stage).hasResource('AWS::RDS::DBInstance', {
            DeletionPolicy: 'Delete',
            UpdateReplacePolicy: 'Delete',
        });
    });
});

/**
 * Cross-stack contract: identity-service, identity-webhooks and food-service all
 * `Fn.importValue('kitchensink-data-${stage}:<suffix>')`. Dropping/renaming any of these exports breaks
 * a downstream synth at deploy time, not here — so this stack must be the guard. (In test the stack id
 * is `Data-${stage}`, not `kitchensink-data-${stage}`, so assert on the export-name SUFFIX, exactly as
 * the pre-existing DatabaseResourceId test does.)
 */
const CONSUMED_DATA_EXPORT_SUFFIXES = [
    'DatabaseEndpoint',
    'DatabasePort',
    'DatabaseName',
    'DatabaseSecretArn',
    'SecretArn',
    'MigrationPlanSecretArn',
    'FoodDatabaseName',
    'DatabaseResourceId',
    'DeletionQueueArn',
    'MediaBucketName',
    'ArchiveBucketName',
] as const;

const outputByExportSuffix = (template: Template, suffix: string): { Value: any; Export?: { Name?: string } } => {
    const match = Object.values(template.findOutputs('*')).find((output: any) =>
        String(output.Export?.Name ?? '').endsWith(`:${suffix}`),
    ) as any;

    return match;
};

describe('DataStack cross-stack CfnOutput exports (consumer contract)', () => {
    it.each(CONSUMED_DATA_EXPORT_SUFFIXES)('produces the %s export consumers import', (suffix) => {
        // The stack id under test is `Data-prod` and exportName is `${this.stackName}:<suffix>` (no
        // `stackName` override in DataStackProps), so the full export name is deterministic.
        expect(outputByExportSuffix(dataTemplate('prod'), suffix)).toMatchObject({
            Export: { Name: `Data-prod:${suffix}` },
        });
    });

    // A recent bug came from a consumer mis-handling the suffix-LESS Clerk auth-secret ARN. These two
    // groups MUST resolve differently and the test must fail if either flips:
    //   • DatabaseSecretArn / MigrationPlanSecretArn are CDK-CREATED secrets → export is a Ref to the
    //     secret resource, i.e. the FULL ARN including the random 6-char suffix (secretCompleteArn).
    //   • SecretArn is imported by NAME (fromSecretNameV2) → export is a by-name Fn::Join ARN with NO
    //     suffix (secretPartialArn). Consumers must NOT treat it as a complete ARN.
    it.each(['DatabaseSecretArn', 'MigrationPlanSecretArn'])(
        '%s exports the full ARN of a CDK-created secret (Ref, suffix-ful)',
        (suffix) => {
            const template = dataTemplate('prod');
            const output = outputByExportSuffix(template, suffix);
            const refTarget = output.Value?.Ref;

            // The Ref's logical id is CDK's own construct-id + 8-char hash convention, so it must be a
            // Ref to THIS suffix's specific secret construct (`DatabaseCredentialsSecret` /
            // `MigrationPlanSecret`), not merely "some" defined value.
            const constructIdBySuffix: Record<string, string> = {
                DatabaseSecretArn: 'DatabaseCredentialsSecret',
                MigrationPlanSecretArn: 'MigrationPlanSecret',
            };
            expect(refTarget).toMatch(new RegExp(`^${constructIdBySuffix[suffix]}[0-9A-F]{8}$`));
            expect(output.Value['Fn::Join']).toBeUndefined();
            // The Ref must point at a Secret resource this stack owns (a real complete ARN with suffix).
            expect(Object.keys(template.findResources('AWS::SecretsManager::Secret'))).toContain(refTarget);
        },
    );

    it('SecretArn exports the suffix-LESS by-name ARN of the imported Clerk auth secret (not a Ref)', () => {
        const output = outputByExportSuffix(dataTemplate('sandbox'), 'SecretArn');

        // by-name (fromSecretNameV2) form: an Fn::Join, never a Ref to an owned Secret resource.
        expect(output.Value.Ref).toBeUndefined();
        expect(output.Value['Fn::Join']).toEqual([
            '',
            [
                'arn:',
                { Ref: 'AWS::Partition' },
                ':secretsmanager:us-east-1:123456789012:secret:kitchensink/sandbox/identity/keys',
            ],
        ]);
        // Ends at the plain secret NAME — no `-<6char>` Secrets Manager suffix appended.
        expect(JSON.stringify(output.Value)).toContain(':secret:kitchensink/sandbox/identity/keys');
        expect(JSON.stringify(output.Value)).not.toMatch(/kitchensink\/sandbox\/identity\/keys-[A-Za-z0-9]{6}/);
    });
});

describe('Food DB IAM auth + role/database bootstrap (feature 003, ADR-0006)', () => {
    it('enables RDS IAM database authentication on the shared instance', () => {
        const instance = Object.values(dataTemplate('sandbox').findResources('AWS::RDS::DBInstance'))[0] as any;

        expect(instance.Properties.EnableIAMDatabaseAuthentication).toBe(true);
    });

    // The bootstrap FUNCTION itself — one for all three databases since the role split — is asserted in
    // `dbBootstrapStack.test.ts`.

    it('grants the bootstrap lambda read on the master credentials secret', () => {
        const json = JSON.stringify(dataTemplate('sandbox').toJSON());

        expect(json).toContain('secretsmanager:GetSecretValue');
    });

    it('exports the RDS resource id (for food_app rds-db:connect scoping) and no food DB password secret', () => {
        const template = dataTemplate('sandbox');
        const outputs = template.findOutputs('*');
        const exportNames = Object.values(outputs).map((o: any) => o.Export?.Name ?? '');

        expect(exportNames.some((n: string) => n.endsWith(':DatabaseResourceId'))).toBe(true);
        // The password-based food secret + its bootstrap-SQL plan secret are gone (IAM auth, no password).
        expect(exportNames.some((n: string) => n.endsWith(':FoodDbSecretArn'))).toBe(false);
        expect(exportNames.some((n: string) => n.endsWith(':FoodMigrationPlanSecretArn'))).toBe(false);
    });
});

describe('IAM database authentication on prod (safety of the merge-time change)', () => {
    it('is enabled on prod too — every migrator and service role logs in by IAM token', () => {
        const instance = Object.values(dataTemplate('prod').findResources('AWS::RDS::DBInstance'))[0] as any;

        expect(instance.Properties.EnableIAMDatabaseAuthentication).toBe(true);
    });
});

describe('RDS deletion protection (owner ruling 2026-08-08)', () => {
    /**
     * Deletion protection is ON for every stage. It costs nothing, and it is the only thing standing between
     * an accidental `cdk destroy`/replacement and total data loss on an instance that has NO Multi-AZ standby
     * and NO safety snapshot (`removalPolicy: DESTROY`, ruled deliberate in feature 003 T-196: one cluster,
     * one AZ, one region until the product makes money).
     *
     * The specific hazard it closes is recorded in ADR-0002: changing the prod VPC CIDR — or any construct id
     * feeding the VPC — REPLACES the prod VPC and its RDS, with no snapshot taken. Deletion protection turns
     * that from silent data loss into a loud CloudFormation failure.
     *
     * SANDBOX IS INCLUDED ON PURPOSE. It is not disposable: it hosts the single shared identity service every
     * PR preview signs in against, and the repo's teardown rules state the shared RDS must never be torn down.
     * Per-PR cleanup works on LOGICAL databases inside this instance and on `pr-{N}`-tagged resources, so
     * protecting the instance cannot block it.
     *
     * ⚠️ CONSEQUENCE, deliberate: with protection on and `removalPolicy: DESTROY` retained, a genuine teardown
     * FAILS until someone disables protection first. That extra step is the feature, not a defect — it is what
     * makes destroying a database an explicit act rather than a side effect of a rename.
     */
    it('enables deletionProtection on the DB instance in EVERY stage', () => {
        for (const stage of ['prod', 'sandbox', 'dev']) {
            dataTemplate(stage).hasResourceProperties('AWS::RDS::DBInstance', {
                DeletionProtection: true,
            });
        }
    });

    it('keeps Multi-AZ off, so protection is not mistaken for redundancy', () => {
        // T-196 closed Multi-AZ as WON'T DO. Deletion protection guards against deletion, not an AZ failure;
        // recovery from a zone loss is still restore-from-snapshot. Pinning both together keeps the pair of
        // facts in one place rather than letting someone read "protected" as "highly available".
        for (const stage of ['prod', 'sandbox']) {
            dataTemplate(stage).hasResourceProperties('AWS::RDS::DBInstance', {
                DeletionProtection: true,
                MultiAZ: false,
            });
        }
    });
});

/**
 * ⛔ THE TWO PLATFORM FUNCTIONS CAN REPORT (plan U18).
 *
 * Both have a documented path where they run to completion and do nothing they were there to do: the
 * bootstrap's master-login rollback releases the master from the owner roles a per-PR `DROP DATABASE` depends
 * on, and the reaper then runs daily, drops nothing and returns a clean census while every abandoned preview
 * keeps billing. Their groups are on the drain, so both already write a LINE — and a forwarded log line does
 * not group, carries no fingerprint, and nothing alerts on it. The reporter is what turns it into an issue,
 * and a reporter with no DSN is inert by construction, silently, which is the exact failure shape again.
 *
 * ⚠️ Asserted over the SYNTHESIZED environments rather than the source, because the defect this class of
 * guard exists for is a function whose environment is assembled somewhere else and never gets the key.
 */
describe('DataStack platform observability (plan U18)', () => {
    /**
     * ⚠️ TWO on a non-prod stage and ONE on prod, asserted rather than ranged over. The per-PR reaper exists
     * only where per-PR databases do — `DataStack` does not instantiate it on prod, and the handler refuses
     * at runtime as well — so a count that accepted either would also accept the reaper vanishing from
     * sandbox, which is the change that silently ends reclamation.
     */
    it.each([
        ['prod', 1],
        ['sandbox', 2],
    ])('⛔ hands every platform function on %s a Sentry DSN', (stage, expected) => {
        const functions = Object.values(dataTemplate(stage as string).findResources('AWS::Lambda::Function'));
        const platform = functions.filter((fn) => {
            const handler: unknown = fn.Properties?.Handler;

            return typeof handler === 'string' && /^db-(bootstrap|reaper)\/handler\./u.test(handler);
        });

        expect(platform).toHaveLength(expected as number);

        for (const fn of platform) {
            const variables: unknown = fn.Properties?.Environment?.Variables;

            expect(JSON.stringify(variables)).toContain('SENTRY_DSN');
        }
    });

    /**
     * ⛔ FROM THE BASE STAGE'S PARAMETER, resolved at deploy. A hard-coded DSN in a public repository is a
     * leaked ingest key, and a per-PR parameter would be one more thing to create before a preview can report.
     */
    it('⛔ resolves the DSN from the base stage’s SSM parameter, never a literal', () => {
        const body = JSON.stringify(dataTemplate('sandbox').toJSON());

        expect(body).toContain('/kitchensink/sandbox/sentry/platform-dsn');
        // ⚠️ `toContain`, not a regex. This is a SUBSTRING search over a synthesized template, and an
        // unanchored URL-shaped pattern is what CodeQL's "missing regular expression anchor" rule flags —
        // correctly in general, since such a pattern matches `evil-ingest.sentry.io.attacker.test` too.
        // Saying "does this text contain this literal" directly is both what the test means and unflaggable.
        expect(body).not.toContain('ingest.sentry.io');
    });
});

describe('DataStack fingerprint keyring (FR-050a)', () => {
    /** The one keyring of a stage's template, found by the name both apps derive. */
    const keyring = (stage: string) =>
        Object.values(
            dataTemplate(stage).findResources('AWS::SecretsManager::Secret', {
                Properties: { Name: fingerprintKeyringSecretName(stage) },
            }),
        );

    it.each(['prod', 'sandbox'])('makes one at %s, under the name the recipe service is given', (stage) => {
        expect(keyring(stage)).toHaveLength(1);
    });

    /**
     * ⛔ The WHOLE property, by equality: CloudFormation answers any later change of it with a NEW value, and every
     * stored fingerprint is then lost with the old key.
     */
    it('generates its first key exactly this way', () => {
        expect(keyring('prod').at(0)).toHaveProperty('Properties.GenerateSecretString', {
            SecretStringTemplate: '{}',
            GenerateStringKey: '1',
            PasswordLength: 64,
            ExcludePunctuation: true,
            IncludeSpace: false,
        });
    });

    it('is kept in prod at a delete and a replacement, but not when its first deploy rolls back', () => {
        expect(keyring('prod').at(0)).toMatchObject({
            DeletionPolicy: 'RetainExceptOnCreate',
            UpdateReplacePolicy: 'Retain',
        });
    });

    it('goes with its stack outside prod', () => {
        expect(keyring('sandbox').at(0)).toMatchObject({ DeletionPolicy: 'Delete', UpdateReplacePolicy: 'Delete' });
    });
});
