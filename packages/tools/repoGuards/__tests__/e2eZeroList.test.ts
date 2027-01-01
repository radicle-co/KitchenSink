/**
 * The zero list is safe only while two things stay true, and each is a test here over the real tree.
 *
 * 1. No file that ships imports a test file. A path the selector zero-lists (a vitest test, a `__tests__` folder, a
 *    vitest config) is a path that cannot change what a screen does; one import from a shipped file breaks that.
 * It runs in the repo guards' unit tier, which CI runs on every pull request: a reader added by any package must fail it.
 *
 * 2. No source of the end-to-end suites reads a file the zero list names. A Playwright spec once screenshotted
 *    `docs/mockups/screens/*.html`; `docs/` as a whole is therefore not on the list. No path the list does name, under
 *    `docs/` or elsewhere, may become an input of a spec or a flow without a test here failing.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { globSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';

import { buildImportGraph } from '@kitchensink/e2e-plan/dependencyGraph';
import { isTestFile } from '@kitchensink/e2e-plan/impactPolicy';
import { planChange } from '@kitchensink/e2e-plan/planChange';
import { loadRepoModels, MOBILE_PROFILE, WEB_PROFILE } from '@kitchensink/e2e-plan/repoModels';
import { isTestSupportCandidate, testingDirs } from '@kitchensink/e2e-plan/testSupport';
import { readWorkspaces } from '@kitchensink/e2e-plan/workspaces';

const repo = resolve(import.meta.dirname, '../../../..');

// The graph tests build both apps' import graphs: seconds alone, far longer on a loaded runner.
vi.setConfig({ testTimeout: 120_000 });

/**
 * What git prints for a command in the repo. Exit 1 is `git grep`'s "no match"; any other failure is a broken search,
 * which must not read as "no reader".
 *
 * @sideEffect Runs git.
 */
const git = (args: readonly string[]): string => {
    const run = spawnSync('git', args, { cwd: repo, encoding: 'utf8' });

    if (run.status !== 0 && run.status !== 1) {
        throw new Error(`git ${args.join(' ')} failed: ${run.stderr}`);
    }

    return run.stdout;
};

/**
 * The tracked files whose content matches `pattern`, markdown and vitest tests left out. A Playwright spec is not a
 * vitest test, so it stays in. An untracked file is not seen, which is right for CI and for a commit.
 *
 * @sideEffect Runs git.
 */
const filesNaming = (pattern: string, pathspecs: readonly string[]): readonly string[] =>
    git(['grep', '-lE', pattern, '--', ...pathspecs, ':!*.md'])
        .split('\n')
        .filter((file) => file !== '' && !isTestFile(file))
        .sort((a, b) => a.localeCompare(b));

describe('the zero list, over the real tree', () => {
    it.each([WEB_PROFILE, MOBILE_PROFILE])('no file that ships imports a test file: $name', async (profile) => {
        const graph = await buildImportGraph(repo, { ...profile, includeTests: true });
        const violations = graph.files
            .filter((file) => !isTestFile(file))
            .flatMap((file) =>
                graph
                    .importsOf(file)
                    .filter((imported) => isTestFile(imported))
                    .map((imported) => `${file} imports ${imported}`),
            );

        // The web app keeps its unit tests beside the code, so its graph must hold some; a graph with none proves nothing.
        expect(profile.name === 'mobile' || graph.files.some((file) => isTestFile(file))).toBe(true);
        expect(violations).toEqual([]);
    });

    it('no source of the end-to-end suites names a markdown file or the repo guards', () => {
        const sources = [
            'packages/apps/commise/web/tests/e2e/**/*.ts',
            'packages/tools/e2e-fixtures/src/**/*.ts',
            'packages/tools/e2e-seed/src/**/*.ts',
        ]
            .flatMap((pattern) => globSync(pattern, { cwd: repo }))
            .filter((file) => !isTestFile(file) && !file.endsWith('.spec.ts-snapshots'));
        const offenders = sources.flatMap((file) => {
            const tree = ts.createSourceFile(
                file,
                readFileSync(join(repo, file), 'utf8'),
                ts.ScriptTarget.Latest,
                true,
            );
            const found: string[] = [];

            const visit = (node: ts.Node): void => {
                const text = ts.isStringLiteralLike(node)
                    ? node.text
                    : ts.isTemplateExpression(node)
                      ? node.head.text + node.templateSpans.map((span) => span.literal.text).join('')
                      : undefined;

                if (text !== undefined && (/\.md$/u.test(text) || text.includes('repoGuards'))) {
                    found.push(`${file}: ${text}`);
                }

                ts.forEachChild(node, visit);
            };

            visit(tree);

            return found;
        });

        expect(sources.length).toBeGreaterThan(20);
        expect(offenders).toEqual([]);
    });

    it('only the lane packers and their validating tests name the two timing tables', () => {
        // The tables are zero-listed because only the lane packers read them (ADR-0086 section 3). A spec, fixture,
        // seed or flow that read one would let a changed row change a run, so each new reader must fail here.
        const namers = execFileSync('git', ['grep', '-lE', 'testDurations|maestroFlowSeconds', '--', ':!*.md'], {
            cwd: repo,
            encoding: 'utf8',
        })
            .split('\n')
            .filter((file) => file !== '')
            .sort();

        expect(namers).toEqual([
            'packages/apps/commise/mobile/tests/e2e/runMaestroFlows.sh',
            'packages/apps/commise/web/scripts/__tests__/e2eDurations.test.ts',
            'packages/apps/commise/web/scripts/e2ePaths.ts',
            'packages/tools/e2ePlan/__tests__/impactPolicy.test.ts',
            'packages/tools/e2ePlan/src/impactPolicy.ts',
            'packages/tools/e2ePlan/tests/e2eImpactClassification.integration.test.ts',
            'packages/tools/repoGuards/__tests__/e2eZeroList.test.ts',
            'packages/tools/repoGuards/__tests__/maestroShardPartition.test.ts',
        ]);
    });

    it('only the repo guards, vitest tests and the policy name the recipe state model value file', () => {
        // The file is zero-listed because no screen reads it. A shipped module that imported it (label keys, say) would
        // let a changed value change a screen without selecting a test, so each new reader must fail here. The generator
        // (`packages/tools/recipeStateDoc`) WRITES the file and is a build tool no app ships (ADR-0103).
        const namers = execFileSync('git', ['grep', '-l', 'recipeStateModel\\.json', '--', ':!*.md'], {
            cwd: repo,
            encoding: 'utf8',
        })
            .split('\n')
            .filter(
                (file) =>
                    file !== '' &&
                    !file.startsWith('packages/tools/repoGuards/') &&
                    !file.startsWith('packages/tools/recipeStateDoc/') &&
                    !isTestFile(file),
            )
            .sort();

        expect(namers).toEqual(['packages/tools/e2ePlan/src/impactPolicy.ts']);
    });

    it('only the docs tools and the policy name the generated component or design docs', () => {
        // The folders are zero-listed because no screen and no suite reads them. Each new reader must fail here. The two
        // tools left out WRITE them or render them as documentation, and no suite runs them.
        // A quote, a slash or a comma sits between the two words, so prose ("the generated components") is not a reader.
        const namers = filesNaming(`generated['"]?[/,] *['"]?(components|design)`, [
            '.',
            ':!docs/generated',
            ':!packages/tools/docgen-components',
            ':!packages/tools/docs-site',
            ':!packages/tools/repoGuards',
        ]);

        expect(namers).toEqual([
            '.gitattributes',
            '.prettierignore',
            'packages/tools/designArtifact/src/cards/cardComponents.ts',
            'packages/tools/e2ePlan/src/impactPolicy.ts',
        ]);
    });

    it('no app, flow or suite helper reaches the generated docs, by path or through a docs tool', () => {
        // A path can be spelled in segments, and a docs tool exports the folder's name, so neither needs the whole path.
        const pattern = `['"]generated['"]|docs/generated|@kitchensink/(docgen-components|design-artifact|docs-site)`;
        const roots = [
            'packages/apps',
            'packages/tools/e2e-fixtures',
            'packages/tools/e2e-seed',
            'packages/tools/e2ePlan',
            'packages/tools/local-sandbox',
            'packages/tools/service-test-harness',
        ];
        const readers = filesNaming(pattern, [...roots, ':!packages/tools/e2ePlan/src/impactPolicy.ts']);

        // The expected answer is empty, so prove each spelling still matches, and each root still holds tracked files.
        for (const sample of ["join(docs, 'generated')", 'docs/generated/x.json', '@kitchensink/docs-site']) {
            expect(new RegExp(pattern, 'u').test(sample), sample).toBe(true);
        }

        for (const root of roots) {
            expect(git(['ls-files', '--', root]), root).not.toBe('');
        }

        expect(readers).toEqual([]);
    });

    it('no Maestro flow or script names a markdown file or the repo guards', () => {
        const dir = 'packages/apps/commise/mobile/.maestro';
        const offenders = globSync(`${dir}/**/*.{yaml,js}`, { cwd: repo })
            .filter((file) =>
                readFileSync(join(repo, file), 'utf8')
                    .split('\n')
                    .filter((line) => !/^\s*#/u.test(line))
                    .some((line) => /\.md\b|repoGuards/u.test(line)),
            )
            .map((file) => file);

        expect(offenders).toEqual([]);
    });

    it('no file that ships imports test support: a package `testing` export or a __fixtures__ folder', async () => {
        const models = await loadRepoModels(repo);
        const dirs = testingDirs(readWorkspaces(repo));
        const candidates = [
            ...dirs.flatMap((dir) => globSync(`${dir}/**/*`, { cwd: repo })),
            ...globSync('packages/**/__fixtures__/**/*', { cwd: repo, exclude: (name) => name === 'node_modules' }),
        ].filter((file) => /\.[cm]?[jt]sx?$/u.test(file));
        const violations = candidates.flatMap((file) =>
            [...models.web.shippingImportersOf(file), ...models.mobile.shippingImportersOf(file)]
                .filter((importer) => !isTestSupportCandidate(importer, dirs))
                .map((importer) => `${importer} imports ${file}`),
        );

        expect(candidates.length).toBeGreaterThan(5);
        expect(violations).toEqual([]);
    });

    it('test support that a spec imports selects that spec, and is never zero-listed', async () => {
        const models = await loadRepoModels(repo);
        const dirs = testingDirs(readWorkspaces(repo));
        const support = [
            ...dirs.flatMap((dir) => globSync(`${dir}/**/*`, { cwd: repo })),
            ...globSync('packages/**/__fixtures__/**/*', { cwd: repo, exclude: (name) => name === 'node_modules' }),
        ].filter((file) => /\.[cm]?[jt]sx?$/u.test(file) && models.isTestSupport(file));
        const reachingATest = support.filter((file) =>
            [models.web, models.mobile].some((tier) => (tier.reachFile(file)?.tests.size ?? 0) > 0),
        );

        // The named case: the account package's `testing` export, which profile.spec.ts and utils/recipeApi.ts import.
        const account = 'packages/apps/commise/features/account/src/__fixtures__/index.ts';

        expect(reachingATest).toContain(account);

        for (const file of reachingATest) {
            // A package a service depends on is already global: the whole suite runs, whatever imports it.
            const global = models.serviceDirs.some((dir) => file.startsWith(`${dir}/`));
            const plan = await planChange([file], async () => models, { fullSuite: false });

            for (const tier of [models.web, models.mobile]) {
                expect(plan[tier.name].kind === 'some' || global, `${file} widens the ${tier.name} tier`).toBe(true);

                if (!global && (tier.reachFile(file)?.tests.size ?? 0) > 0) {
                    const selection = plan[tier.name];
                    const selected = selection.kind === 'some' ? selection.picks.length : Number.POSITIVE_INFINITY;

                    expect(selected, `${file} reaches a ${tier.name} test but selects none`).toBeGreaterThan(0);
                }
            }
        }
    });
});
