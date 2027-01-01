/**
 * The nothing-list is safe only while nothing that reaches a phone flow reads what it lists (SELECT-R12). This runs on
 * every pull request, over every workspace the root manifest names, so a reader added next month fails here.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

import { classifyPath, isTestFile } from '@kitchensink/e2e-plan/impactPolicy';
import { afterAll, describe, expect, it } from 'vitest';

import { namesListedPath, nothingListReaders } from './nothingListReaders.js';

const repo = resolve(import.meta.dirname, '../../../..');

/**
 * Every file that names a listed path today, and why none of them lets a change there reach a phone flow. A new entry
 * needs that reason: otherwise take the path off the list.
 */
const KNOWN: Readonly<Record<string, string>> = {
    '.github/workflows/_ci.yml': 'its code quality job runs the scanners in tooling/, and no device job reads them',
    'packages/apps/commise/features/recipes/scripts/seedVariantsFixture.ts':
        'a mockup path only a vitest generator reads',
    'packages/apps/commise/web/scripts/e2eSelectCi.ts': "'specs' is the name of a CI matrix kind, not a folder",
    'packages/apps/commise/web/tests/e2e/utils/visualCapture.ts':
        'the web suite screenshots mockups; no flow runs it, and the web tier keeps its own rules',
    'packages/services/ingredient-parser/package.json': 'an ADR named in a description string',
    'packages/tools/cookbook-import/tests/__fixtures__/parseOracle.ts': 'a plan cited in a fixture note',
    'packages/tools/docs-site/src/content/contentRegistry.ts': 'the documentation site, which no app or stack runs',
    'packages/tools/e2ePlan/src/checkScopeFiles.ts': 'markdown globs of the changed-only checks, which run no flow',
    'packages/tools/e2ePlan/src/ciMatrix.ts': "'specs' is the name of a CI matrix kind, not a folder",
};

const scratch: string[] = [];

afterAll(() => {
    for (const dir of scratch) {
        rmSync(dir, { recursive: true, force: true });
    }
});

/** A repository with its own workspaces, so the scan is shown to find a package it was never told about. */
const fixtureRepo = (files: Readonly<Record<string, string>>): string => {
    const root = mkdtempSync(join(tmpdir(), 'nothingList-'));

    scratch.push(root);

    for (const [path, text] of Object.entries(files)) {
        mkdirSync(dirname(join(root, path)), { recursive: true });
        writeFileSync(join(root, path), text);
    }

    // eslint-disable-next-line sonarjs/no-os-command-from-path -- git is found on PATH; it is the developer's own
    execFileSync('git', ['init', '-q'], { cwd: root });
    // eslint-disable-next-line sonarjs/no-os-command-from-path -- git is found on PATH; it is the developer's own
    execFileSync('git', ['add', '.'], { cwd: root });

    return root;
};

const manifest = (name: string): string => JSON.stringify({ name });

describe('the nothing-list has no reader', () => {
    it('only the known files name a listed path', () => {
        expect(nothingListReaders(repo)).toEqual(Object.keys(KNOWN).sort((a, b) => a.localeCompare(b)));
    });

    it('finds a reader in a workspace added after this guard was written, and in a new service', () => {
        const root = fixtureRepo({
            'package.json': JSON.stringify({ workspaces: ['packages/*', 'packages/services/*'] }),
            'packages/newApp/package.json': manifest('new-app'),
            'packages/newApp/src/seed.ts': "export const PATH = 'docs/data.json';\n",
            'packages/newApp/src/quiet.ts': '// see docs/data.json\nexport const NOTE = 1;\n',
            'packages/services/newService/package.json': manifest('new-service'),
            'packages/services/newService/src/main.ts': "import '../tests/support/app.js';\n",
            'packages/services/newService/tests/flow.test.ts': "import '../../../../docs/x.js';\n",
            'infra/start.sh': 'cat "$ROOT/specs/seed.sql"\n',
        });

        expect(nothingListReaders(root)).toEqual([
            'infra/start.sh',
            'packages/newApp/src/seed.ts',
            'packages/services/newService/src/main.ts',
        ]);
    });

    it.each([
        ['a.ts', "join(root, 'tooling', 'x')"],
        ['a.ts', "from '@kitchensink/design-artifact'"],
        ['a.json', '{"input":"../designArtifact/out"}'],
        ['a.sh', 'node tooling/codeQuality/scan.mjs'],
        ['a.ts', "read('packages/services/recipe-service/tests/data.json')"],
    ])('reads %s naming %s as a reader', (path, text) => {
        expect(namesListedPath(path, text)).toBe(true);
    });

    it.each([
        ['a.ts', "description: 'see docs/runbook.md for the steps'"],
        ['a.ts', "'https://grafana.com/docs/k6/'"],
        ['a.json', '{"_comment": "per docs/engineering/x.md"}'],
    ])('does not read prose or a URL in %s as a reader', (path, text) => {
        expect(namesListedPath(path, text)).toBe(false);
    });

    // M1: a door, stack or infrastructure file put on the list.
    it('lists no file of the door, the planner, the stack, the infrastructure, shared service code or the app build', () => {
        const files = execFileSync(
            // eslint-disable-next-line sonarjs/no-os-command-from-path -- git is found on PATH; it is the developer's own
            'git',
            [
                'ls-files',
                '-z',
                '--',
                'packages/tools/local-sandbox',
                'packages/tools/e2ePlan/src',
                'infra',
                'packages/infra',
                'packages/shared',
                'packages/services/*/src',
                'packages/services/*/infra',
                ':(glob)packages/apps/commise/mobile/*',
            ],
            { cwd: repo, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
        )
            .split('\0')
            .filter((file) => file !== '' && !isTestFile(file) && !file.endsWith('.md'))
            .filter((file) => !/^packages\/services\/.*\/(?:tests|__fixtures__)\//u.test(file));

        expect(files.length).toBeGreaterThan(200);
        expect(files.filter((file) => classifyPath(file, 'mobile')?.kind === 'irrelevant')).toEqual([]);
    });
});
