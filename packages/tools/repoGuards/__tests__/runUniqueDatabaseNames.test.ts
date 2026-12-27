// @vitest-environment node
/**
 * Repo-wide guard: **a LOCAL e2e tier never hard-codes the name of a database it uses, or of a queue, bucket or
 * DynamoDB table it creates** (`docs/CODING_STANDARDS.md` §7.1a).
 *
 * ## Why
 *
 * Several runs share one PostgreSQL server and one LocalStack on a developer's machine. A fixed name makes two of them build, empty and
 * drop the SAME database or take each other's messages, and it makes a cleanup unable to tell a live run's database from a leftover. So every name
 * comes from `@kitchensink/service-test-harness`, which puts the run's own token in it, and the tier's global setup is
 * `withRunDatabases`, which drops exactly the names that carry that token.
 *
 * ⚠️ The harness refuses to create a database without the token, but a suite can create one with its own statement, or
 * through the migration runner it tests. This guard covers those.
 */
import { describe, expect, it } from 'vitest';

import { fixedDatabaseNames } from './fixedDatabaseNames.js';
import { configReach, readSource, tierConfigs } from './roleSplitSources.js';
import { withoutTsComments } from './sourceComments.js';

const namesIn = (files: Readonly<Record<string, string>>): readonly string[] =>
    fixedDatabaseNames(new Map(Object.entries(files))).map(({ name }) => name);

/** Whether a global setup's `withRunDatabases(…)` lists `service`. */
const declaresService = (text: string, service: string): boolean =>
    new RegExp(`\\bsetup = withRunDatabases\\([\\s\\S]*\\[[^\\]]*'${service}'`, 'u').test(text);

describe('a hard-coded database name', () => {
    it.each<[string, string, readonly string[]]>([
        ['a property', "provision({ database: 'food_test' });", ['food_test']],
        ['a constant in a property', "const DB = 'food_test';\nprovision({ database: DB });", ['food_test']],
        ['a shorthand property', "const database = 'food_test';\nprovision({ database });", ['food_test']],
        ['the runner’s own option', "ensure({ databaseName: 'kitchensink_food_pr_x' });", ['kitchensink_food_pr_x']],
        ['a default parameter', "const spec = (database = 'a_test') => ({ database });", ['a_test']],
        ['an argument', "function open(database: string) { run({ database }); }\nopen('a_test');", ['a_test']],
        ['a statement', "admin.query('CREATE DATABASE ksb_food OWNER x');", ['ksb_food']],
        ['a quoted statement', 'admin.query(\'create database "ksb_food"\');', ['ksb_food']],
        ['a name before a placeholder', 'admin.query(`CREATE DATABASE ksb_food OWNER ${o}`);', ['ksb_food']],
        ['a placeholder', 'const DB = \'ks_db\';\nadmin.query(`CREATE DATABASE "${DB}" OWNER ${o}`);', ['ks_db']],
        [
            'a loop over a constant list',
            "const ALL = ['a_db', 'b_db'] as const;\nfor (const name of ALL) { q(`CREATE DATABASE ${name}`); }",
            ['a_db', 'b_db'],
        ],
        [
            'a member of a map',
            "const DB = { a: 'a_db', b: runUniqueName('b') } as const;\nq(`CREATE DATABASE ${DB.a}`);\nq(`CREATE DATABASE ${DB.b}`);",
            ['a_db'],
        ],
        [
            'a loop over a map',
            "const DB = { a: 'a_db', b: runUniqueName('b') };\nfor (const n of Object.values(DB)) { q(`CREATE DATABASE ${n}`); }",
            ['a_db'],
        ],
        ['a template with no token', 'const N = 3;\nrun({ database: `food_${N}_test` });', ['`food_${N}_test`']],
        ['a fallback', "run({ database: runDatabaseName('a') ?? 'b_test' });", ['b_test']],
        ['an argument that is only quoted', "q(`CREATE DATABASE ${pg.escapeIdentifier('a_db')}`);", ['a_db']],
        ['a joined statement', "const DB = 'a_db';\nq('CREATE DATABASE ' + DB);", ['a_db']],
        ['a parameter with no caller to follow', 'const f = ({ make }, database) => run({ database });', ['database']],
        ['a destructured name', "const NAMES = { a: 'a_db' };\nconst { a } = NAMES;\nrun({ database: a });", ['a']],
        ['a later assignment', "let db = runDatabaseName('a');\ndb = 'a_db';\nrun({ database: db });", ['a_db']],
        ['a formatted statement', "q(format('CREATE DATABASE %I', 'a_db'));", ['CREATE DATABASE %I']],
        ['a statement in a list', "q(['CREATE DATABASE', 'a_db'].join(' '));", ['CREATE DATABASE']],
        [
            'a parameter nothing visible fills, beside a run-unique variable of the same name',
            "const db = runDatabaseName('a');\nfunction f(db: string) { run({ database: db }); }\nhelpers.f('a_db');",
            ['db'],
        ],
        ['a function that returns it', "const name = () => 'a_db';\nrun({ database: name() });", ['name()']],
        [
            'a map with a member the guard cannot follow',
            "const X = { a: 'a_db' };\nconst DB = { ...X };\nfor (const n of Object.values(DB)) { q(`CREATE DATABASE ${n}`); }",
            ['{ ...X }'],
        ],
        ['a value the guard cannot follow', "run({ database: process.env['DB'] });", ["process.env['DB']"]],
    ])('is found as %s', (_case, text, expected) => {
        expect(namesIn({ 'a.ts': text })).toEqual(expected);
    });

    it('is found across files, through an exported spec builder and an exported constant', () => {
        expect(
            namesIn({
                'roleDb.ts': 'export function spec(database: string) { return { database }; }',
                'names.ts': "export const SHARED = 'shared_test';",
                'a.e2e.test.ts':
                    "import { spec } from './roleDb.js';\nimport { SHARED } from './names.js';\nspec('direct_test');\nspec(SHARED);",
            }),
        ).toEqual(['direct_test', 'shared_test']);
    });

    it.each<[string, string, string]>([
        ['a renamed import', "export const SHARED = 'shared_test';", "import { SHARED as DB } from './names.js';"],
        ['an export list', "const DB = 'shared_test';\nexport { DB };", "import { DB } from './names.js';"],
        ['a renaming export list', "const D = 'shared_test';\nexport { D as DB };", "import { DB } from './names.js';"],
    ])('is found across files, through %s', (_case, names, importing) => {
        expect(namesIn({ 'names.ts': names, 'a.ts': `${importing}\nrun({ database: DB });` })).toEqual(['shared_test']);
    });

    it.each<[string, string]>([
        ['a run-unique name', "const DB = runDatabaseName('food_migrate');\nprovision({ database: DB });"],
        ['a run-unique name in a statement', "const DB = runUniqueName('ksb');\nq(`CREATE DATABASE ${DB}`);"],
        ['a template with the token', 'const RUN = runToken();\nrun({ database: `kitchensink_food_pr_${RUN}1` });'],
        ['the database of a handle', 'run({ database: foodDb().database });'],
        ['the destructured database of a handle', 'migrate(({ database: target }) => run({ database: target }));'],
        ['a constant production code exports', "import { BASE } from '../src/x.js';\nensure({ databaseName: BASE });"],
        ['the maintenance database', "connect({ database: 'postgres' });"],
        ['prose', "it('needs CREATE DATABASE', () => {});"],
    ])('is not %s', (_case, text) => {
        expect(namesIn({ 'a.ts': text })).toEqual([]);
    });
});

describe('a hard-coded name on LocalStack', () => {
    it.each<[string, string, readonly string[]]>([
        ['a queue', "sqs.send(new CreateQueueCommand({ QueueName: 'parse' }));", ['parse']],
        ['a bucket', "const B = 'photos';\ns3.send(new CreateBucketCommand({ Bucket: B }));", ['photos']],
        ['a table', "const TableName = 'messages';\ndb.send(new CreateTableCommand({ TableName }));", ['messages']],
        ['a fallback', "new CreateBucketCommand({ Bucket: process.env['B'] ?? 'b' });", ["process.env['B']", 'b']],
        ['a clock', 'new CreateBucketCommand({ Bucket: `it-${Date.now()}` });', ['`it-${Date.now()}`']],
        ['an input the guard cannot read', 'new CreateTableCommand(input);', ['input']],
        ['an input with no name', 'new CreateTableCommand({ ...input });', ['{ ...input }']],
    ])('is found as %s', (_case, text, expected) => {
        expect(namesIn({ 'a.ts': text })).toEqual(expected);
    });

    it.each<[string, string]>([
        ['a run-unique name', "const Q = runResourceName('parse');\nnew CreateQueueCommand({ QueueName: Q });"],
        ['a run-unique name in place', "new CreateBucketCommand({ Bucket: runResourceName('photos') });"],
        ['a bucket the suite only reads', "s3.send(new GetObjectCommand({ Bucket: photosBucket(), Key: 'a' }));"],
    ])('is not %s', (_case, text) => {
        expect(namesIn({ 'a.ts': text })).toEqual([]);
    });
});

describe('the LOCAL e2e tiers', () => {
    const tiers = tierConfigs('vitest.e2e.config.ts').map((config) => ({ config, files: configReach(config) }));
    const read = (path: string): string => withoutTsComments(readSource(path), path);

    /** The tiers that connect to PostgreSQL. */
    const databaseTiers = tiers.filter(({ files }) => files.some((path) => /from 'pg'/u.test(read(path))));

    it('are discovered, so an empty scan cannot pass the assertions below', () => {
        expect(databaseTiers.length).toBeGreaterThanOrEqual(8);
    });

    it('⛔ hard-code no name', () => {
        const fixed = tiers.flatMap(({ files }) =>
            fixedDatabaseNames(new Map(files.map((path) => [path, readSource(path)]))),
        );

        expect(fixed).toEqual([]);
    });

    it('⛔ run under `withRunDatabases`, which is what mints the token and drops the databases', () => {
        const offenders = databaseTiers
            .filter(({ files }) => !files.some((path) => /\bsetup = withRunDatabases\(/u.test(read(path))))
            .map(({ config }) => config);

        expect(offenders).toEqual([]);
    });

    it.each([
        ['sqs', 'CreateQueueCommand'],
        ['s3', 'CreateBucketCommand'],
        ['dynamodb', 'CreateTableCommand'],
    ])(
        '⛔ name %s in `withRunDatabases` when they create on it, or nothing deletes what they create',
        (service, command) => {
            const creating = tiers.filter(({ files }) => files.some((path) => read(path).includes(`new ${command}(`)));
            const offenders = creating
                .filter(({ files }) => !files.some((path) => declaresService(read(path), service)))
                .map(({ config }) => config);

            expect(creating.length).toBeGreaterThan(0);
            expect(offenders).toEqual([]);
        },
    );
});
