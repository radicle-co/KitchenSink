// scan.mjs end to end on a throwaway repository: the overlay must give a package's typecheck projects (tsconfig.scripts.json
// and tsconfig.fit.json, which a project service never finds) to the files under them, name them in the mode line, and
// fail the package by name when a project its typecheck script names is missing. These run the whole scan, so deleting
// the pass that hands SCQ_TSCONFIG_PROJECTS to eslint, or the missing-project branch, turns a test red.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const SCAN = join(dirname(fileURLToPath(import.meta.url)), '..', 'scan.mjs');
const SYNC_CALL = "import { readFileSync } from 'node:fs';\nexport const x = readFileSync('f', 'utf8');\n";
const TYPECHECK = 'tsc --noEmit && tsc --noEmit -p tsconfig.scripts.json && tsc --noEmit -p tsconfig.fit.json';
let root;

// A git hook or a shell with GIT_DIR, GIT_WORK_TREE or GIT_INDEX_FILE set would make these commands act on the real
// repository, and a global commit.gpgsign or core.hooksPath would fail the commit for the wrong reason.
const ISOLATED_ENV = {
    ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_'))),
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
};

const write = (repo, rel, text) => {
    mkdirSync(dirname(join(repo, rel)), { recursive: true });
    writeFileSync(join(repo, rel), text);
};

/** A one-package repository whose second commit changes the package's files, so `--base HEAD~1` lints them. */
const makeRepo = (name, { fit, typecheck = TYPECHECK }) => {
    const repo = join(root, name);
    const git = (...args) => execFileSync('git', args, { cwd: repo, stdio: 'ignore', env: ISOLATED_ENV });
    mkdirSync(repo, { recursive: true });
    git('init', '-q', '-b', 'main');
    write(repo, 'README.md', 'x\n');
    git('add', 'README.md');
    git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'one');
    write(repo, 'pkg/package.json', JSON.stringify({ name: 'pkg', scripts: { typecheck } }));
    write(
        repo,
        'pkg/tsconfig.json',
        JSON.stringify({ compilerOptions: { strict: true, module: 'nodenext' }, include: ['src'] }),
    );
    write(repo, 'pkg/tsconfig.scripts.json', JSON.stringify({ extends: './tsconfig.json', include: ['scripts'] }));
    write(repo, 'pkg/src/a.ts', 'export const a = 1;\n');
    write(repo, 'pkg/scripts/x.ts', SYNC_CALL);
    const files = ['package.json', 'tsconfig.json', 'tsconfig.scripts.json', 'src/a.ts', 'scripts/x.ts'];
    if (fit) {
        write(repo, 'pkg/tsconfig.fit.json', JSON.stringify({ extends: './tsconfig.json', include: ['fit'] }));
        write(repo, 'pkg/fit/y.ts', 'export const y = 2;\n');
        files.push('tsconfig.fit.json', 'fit/y.ts');
    }
    git('add', ...files.map((f) => `pkg/${f}`));
    git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'two');
    return repo;
};

const scan = (repo) => {
    const out = join(repo, '..', `${repo.split('/').pop()}Out`);
    // The scan exits non-zero for a FAILED tool, and that is the very case under test, so only the output is read.
    try {
        execFileSync('node', [SCAN, '--repo', repo, '--base', 'HEAD~1', '--out', out, '--tools', 'eslint-overlay'], {
            stdio: 'ignore',
            env: ISOLATED_ENV,
        });
    } catch {
        // see above
    }
    const status = JSON.parse(readFileSync(join(out, 'status.json'), 'utf8')).tools.find(
        (t) => t.tool === 'eslint-overlay',
    );
    const findings = readFileSync(join(out, 'findings.jsonl'), 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line));
    return { status, findings };
};

describe('scan.mjs eslint-overlay reads each package typecheck projects', () => {
    before(() => {
        root = realpathSync(mkdtempSync(join(tmpdir(), 'scanOverlay-')));
    });
    after(() => rmSync(root, { recursive: true, force: true }));

    it('reports n/no-sync for a sync call under scripts/, and names both projects in the mode line', () => {
        const { status, findings } = scan(makeRepo('typed', { fit: true }));

        assert.equal(status.status, 'ran', JSON.stringify(status));
        // n/no-sync itself reads no types: the proof is that scripts/x.ts parses at all only when its project is handed over.
        assert.ok(
            findings.some((f) => f.rule === 'n/no-sync' && f.file === 'pkg/scripts/x.ts'),
            JSON.stringify(findings),
        );
        assert.match(status.detail, /type-aware \(tsconfig\.json, tsconfig\.scripts\.json, tsconfig\.fit\.json\)/);
        // fit/y.ts falls to the syntactic rerun, and the mode line says so, when tsconfig.fit.json is not handed to eslint.
        assert.doesNotMatch(status.detail, /outside the tsconfig project/);
        assert.ok(!findings.some((f) => f.file === 'pkg/fit/y.ts' && f.rule === 'parse-error'), JSON.stringify(findings));
    });

    it('fails the package by name when a project its typecheck script names does not exist', () => {
        const { status } = scan(makeRepo('missing', { fit: false }));

        assert.equal(status.status, 'FAILED', JSON.stringify(status));
        assert.match(status.detail, /pkg: typecheck names tsconfig\.fit\.json, which does not exist/);
    });

    it('fails the package by name when its typecheck script uses tsc build mode', () => {
        const { status } = scan(makeRepo('build', { fit: false, typecheck: 'tsc -b' }));

        assert.equal(status.status, 'FAILED', JSON.stringify(status));
        assert.match(status.detail, /pkg: typecheck uses tsc build mode/);
    });

    it('falls back to the project service when the package names no typecheck project', () => {
        const { status } = scan(makeRepo('service', { fit: false, typecheck: 'echo ok' }));

        assert.equal(status.status, 'ran', JSON.stringify(status));
        assert.match(status.detail, /type-aware \(no typecheck project: project service, tsconfig\.json only\)/);
        // src/a.ts is in tsconfig.json, so the project service types it; scripts/x.ts is in no project the service finds.
        // Without the service no file has type information, and the line would say 2 files.
        assert.match(status.detail, /: 1 file\(s\) outside the tsconfig project/);
    });
});
