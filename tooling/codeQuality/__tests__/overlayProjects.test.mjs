// The overlay's type information: which tsconfig projects a package's lint run reads, and what happens to a file in none.
// Every test fails if the rule it names is removed. It runs eslint directly with the overlay config, never scan.mjs.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { overlayPlan, typecheckProjects } from '../typecheckProjects.mjs';

const HOME = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'overlayProjects-'));
after(() => rmSync(tmp, { recursive: true, force: true }));

describe('typecheckProjects: the projects a typecheck script compiles', () => {
    const table = [
        [undefined, []],
        ['tsc --noEmit', ['tsconfig.json']],
        ['tsc --noEmit && tsc --noEmit -p tsconfig.scripts.json', ['tsconfig.json', 'tsconfig.scripts.json']],
        ['npx tsc --project scripts/tsconfig.json; echo done', ['scripts/tsconfig.json']],
        ['eslint . && tsc -p tsconfig.fit.json', ['tsconfig.fit.json']],
        ['tsc --noEmit -p=tsconfig.scripts.json', ['tsconfig.scripts.json']],
        ['tsc --project=scripts/tsconfig.json', ['scripts/tsconfig.json']],
        ['tsc -p tsconfig.web-b.json', ['tsconfig.web-b.json']],
        // A `-p=` inside another token ahead of the real flag is not the flag: the project is the one after the real `-p`.
        ['tsc --outDir out-p=x -p tsconfig.a.json', ['tsconfig.a.json']],
        // `tsc-alias` is another tool that merely starts with the letters tsc.
        ['tsc --noEmit && tsc-alias -p tsconfig.paths.json', ['tsconfig.json']],
        ['tsc-alias -p tsconfig.paths.json', []],
        // package.json can hold no other value, but a null must read as "no script", never throw a TypeError.
        [null, []],
    ];
    for (const [script, expected] of table) {
        it(`${JSON.stringify(script)} gives ${JSON.stringify(expected)}`, () => {
            assert.deepEqual(typecheckProjects(script), expected);
        });
    }
});

describe('typecheckProjects refuses build mode, which names no single project', () => {
    for (const script of ['tsc -b', 'tsc --build tsconfig.json', 'tsc --noEmit && tsc -b']) {
        it(`${script} throws`, () => {
            assert.throws(() => typecheckProjects(script), /build mode/);
        });
    }
});

describe('overlayPlan: how one package is linted', () => {
    const has =
        (...files) =>
        (file) =>
            files.includes(file);
    const table = [
        [
            'no typecheck, no tsconfig',
            undefined,
            has(),
            { projects: [], missing: [], typeAware: false, mode: 'syntactic (no tsconfig.json)' },
        ],
        [
            'no typecheck, a tsconfig.json',
            undefined,
            has('tsconfig.json'),
            {
                projects: [],
                missing: [],
                typeAware: true,
                mode: 'type-aware (no typecheck project: project service, tsconfig.json only)',
            },
        ],
        [
            'two projects',
            'tsc && tsc -p tsconfig.scripts.json',
            has('tsconfig.json', 'tsconfig.scripts.json'),
            {
                projects: ['tsconfig.json', 'tsconfig.scripts.json'],
                missing: [],
                typeAware: true,
                mode: 'type-aware (tsconfig.json, tsconfig.scripts.json)',
            },
        ],
        [
            'a named project that is missing',
            'tsc -p tsconfig.fit.json',
            has(),
            {
                projects: ['tsconfig.fit.json'],
                missing: ['tsconfig.fit.json'],
                typeAware: true,
                mode: 'type-aware (tsconfig.fit.json)',
            },
        ],
    ];
    for (const [name, script, exists, expected] of table) {
        it(name, () => {
            assert.deepEqual(overlayPlan(script, exists), expected);
        });
    }
});

const write = (root, rel, text) => {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), text);
};

const makePackage = (name) => {
    const root = join(tmp, name);
    write(
        root,
        'tsconfig.json',
        JSON.stringify({ compilerOptions: { strict: true, module: 'nodenext' }, include: ['src'] }),
    );
    write(root, 'tsconfig.scripts.json', JSON.stringify({ extends: './tsconfig.json', include: ['scripts'] }));
    write(root, 'src/a.ts', 'export const a = 1;\n');
    write(
        root,
        'scripts/x.ts',
        "import { readFileSync } from 'node:fs';\nexport const x = readFileSync('f', 'utf8');\n",
    );
    write(root, 'loose/y.ts', "import { readFileSync } from 'node:fs';\nexport const y = readFileSync('f', 'utf8');\n");
    return root;
};

const overlay = (root, files, env) => {
    const run = spawnSync(
        join(HOME, 'node_modules', '.bin', 'eslint'),
        [
            '--config',
            join(HOME, 'overlayConfig.mjs'),
            '--no-config-lookup',
            '--no-warn-ignored',
            '--format',
            'json',
            ...files,
        ],
        {
            cwd: root,
            encoding: 'utf8',
            env: { ...process.env, SCQ_TSCONFIG_ROOT: root, SCQ_NEXT: '0', SCQ_REACT_VERSION: '19.0', ...env },
        },
    );
    assert.ok(run.stdout.trim().startsWith('['), `eslint did not run: ${run.stderr}`);
    return JSON.parse(run.stdout);
};

const PROJECTS = JSON.stringify(['tsconfig.json', 'tsconfig.scripts.json']);

describe('the overlay reads the typecheck projects', () => {
    it('refuses a project list that is not an array of non-empty strings, rather than lint without types', () => {
        const root = makePackage('badList');
        for (const bad of ['null', '"tsconfig.json"', '[]', '[""]', '[1]']) {
            const run = spawnSync(
                join(HOME, 'node_modules', '.bin', 'eslint'),
                ['--config', join(HOME, 'overlayConfig.mjs'), '--no-config-lookup', 'src/a.ts'],
                {
                    cwd: root,
                    encoding: 'utf8',
                    env: { ...process.env, SCQ_TYPE_AWARE: '1', SCQ_TSCONFIG_PROJECTS: bad },
                },
            );
            assert.notEqual(run.status, 0, bad);
            assert.match(run.stderr, /SCQ_TSCONFIG_PROJECTS must be/, bad);
        }
    });

    it('gives scripts/x.ts type information and reports n/no-sync on it', () => {
        const root = makePackage('typed');
        const [res] = overlay(root, ['scripts/x.ts'], { SCQ_TYPE_AWARE: '1', SCQ_TSCONFIG_PROJECTS: PROJECTS });
        assert.equal(
            res.messages.some((m) => m.fatal),
            false,
        );
        assert.ok(
            res.messages.some((m) => m.ruleId === 'n/no-sync'),
            JSON.stringify(res.messages),
        );
    });

    it('a file in no project is a fatal parse error type-aware, and the syntactic rerun does not throw or report n/no-sync', () => {
        const root = makePackage('loose');
        const [typed] = overlay(root, ['loose/y.ts'], { SCQ_TYPE_AWARE: '1', SCQ_TSCONFIG_PROJECTS: PROJECTS });
        assert.ok(typed.messages.some((m) => m.fatal));
        const [syntactic] = overlay(root, ['loose/y.ts'], { SCQ_TYPE_AWARE: '0' });
        assert.equal(
            syntactic.messages.some((m) => m.fatal),
            false,
        );
        assert.equal(
            syntactic.messages.some((m) => m.ruleId === 'n/no-sync'),
            false,
        );
    });

    it('keeps n/no-sync on a plain JS file in the syntactic fallback', () => {
        const root = makePackage('plainJs');
        write(
            root,
            'loose/z.mjs',
            "import { readFileSync } from 'node:fs';\nexport const z = readFileSync('f', 'utf8');\n",
        );
        const [res] = overlay(root, ['loose/z.mjs'], { SCQ_TYPE_AWARE: '0' });
        assert.ok(
            res.messages.some((m) => m.ruleId === 'n/no-sync'),
            JSON.stringify(res.messages),
        );
    });
});
