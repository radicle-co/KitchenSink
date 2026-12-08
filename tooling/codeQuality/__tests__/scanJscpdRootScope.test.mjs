// scan.mjs end to end on a throwaway repository: a changed code file outside every package must make jscpd scan that
// file's own directory, never the repository root. The root group once ran `jscpd <repo>`, a whole-monorepo scan whose
// 179 MB report ran CI's scanner job out of heap (#429, decision S96). A fake jscpd records its path arguments.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
    chmodSync,
    existsSync,
    mkdirSync,
    symlinkSync,
    mkdtempSync,
    readFileSync,
    realpathSync,
    rmSync,
    writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const SCAN = join(dirname(fileURLToPath(import.meta.url)), '..', 'scan.mjs');
const FAKE_JSCPD = `#!/bin/sh
# Records the scanned path (the last argument) and writes an empty report to --output.
while [ $# -gt 1 ]; do
    if [ "$1" = "--output" ]; then out="$2"; fi
    shift
done
mkdir -p "$out"
printf '%s\\n' "$1" >> "$SCQ_HOME/paths.log"
# Like jscpd 5.2.0, a duplicate in a file target is named by its basename: relative to the file's own directory.
dup=''
if [ -f "$1" ]; then
    n=$(basename "$1")
    dup='{"lines":1,"firstFile":{"name":"'$n'","start":1,"end":1},"secondFile":{"name":"'$n'","start":1,"end":1}}'
fi
printf '{"statistics":{"total":{"sources":1}},"duplicates":[%s]}' "$dup" > "$out/jscpd-report.json"
`;
let root;
let repo;

describe('scan.mjs jscpd for a code file outside every package', () => {
    before(() => {
        root = realpathSync(mkdtempSync(join(tmpdir(), 'scanJscpd-')));
        repo = join(root, 'repo');
        const git = (...args) => execFileSync('git', args, { cwd: repo, stdio: 'ignore' });
        mkdirSync(join(repo, 'scripts'), { recursive: true });
        mkdirSync(join(root, 'home', 'node_modules', '.bin'), { recursive: true });
        // findingLocations.mjs loads `typescript` from SCQ_HOME, so the fake home borrows this checkout's copy.
        const tsDir = dirname(createRequire(import.meta.url).resolve('typescript/package.json'));
        symlinkSync(tsDir, join(root, 'home', 'node_modules', 'typescript'));
        writeFileSync(join(root, 'home', 'package.json'), '{}\n');
        const bin = join(root, 'home', 'node_modules', '.bin', 'jscpd');
        writeFileSync(bin, FAKE_JSCPD);
        chmodSync(bin, 0o755);
        git('init', '-q', '-b', 'main');
        writeFileSync(join(repo, 'README.md'), 'x\n');
        git('add', 'README.md');
        git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'one');
        writeFileSync(join(repo, 'scripts', 'tool.mjs'), 'export const a = 1;\n');
        git('add', 'scripts/tool.mjs');
        git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'two');
        mkdirSync(join(repo, 'tools', 'pkg'), { recursive: true });
        writeFileSync(join(repo, 'tools', 'pkg', 'package.json'), '{}\n');
        writeFileSync(join(repo, 'tools', 'loose.mjs'), 'export const c = 3;\n');
        git('add', 'tools/pkg/package.json', 'tools/loose.mjs');
        git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'three');
        writeFileSync(join(repo, 'rootTool.mjs'), 'export const b = 2;\n');
        git('add', 'rootTool.mjs');
        git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'four');
        // Hidden-path code files, each on a branch off `main`, so the HEAD~N ranges above keep their meaning.
        git('checkout', '-q', '-b', 'hiddenOnly');
        writeFileSync(join(repo, '.lintstagedrc.js'), 'export default {};\n');
        git('add', '.lintstagedrc.js');
        git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'hidden only');
        git('checkout', '-q', 'main');
        git('checkout', '-q', '-b', 'hiddenAndVisible');
        writeFileSync(join(repo, '.lintstagedrc.js'), 'export default {};\n');
        writeFileSync(join(repo, 'rootTool2.mjs'), 'export const d = 4;\n');
        git('add', '.lintstagedrc.js', 'rootTool2.mjs');
        git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'hidden and visible');
        git('checkout', '-q', 'main');
    });
    after(() => rmSync(root, { recursive: true, force: true }));

    const scanPaths = (base) => {
        rmSync(join(root, 'home', 'paths.log'), { force: true });
        execFileSync('node', [SCAN, '--repo', repo, '--base', base, '--out', join(root, 'out'), '--tools', 'jscpd'], {
            stdio: 'ignore',
            env: { ...process.env, SCQ_HOME: join(root, 'home') },
        });
        const log = join(root, 'home', 'paths.log');
        return existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : [];
    };
    // The diff is `main` against the checked-out branch, so a branch scan checks the branch out for the run.
    const scanBranchPaths = (branch) => {
        execFileSync('git', ['checkout', '-q', branch], { cwd: repo });
        try {
            return scanPaths('main');
        } finally {
            execFileSync('git', ['checkout', '-q', 'main'], { cwd: repo });
        }
    };
    const jscpdStatus = () =>
        JSON.parse(readFileSync(join(root, 'out', 'status.json'), 'utf8')).tools.find((t) => t.tool === 'jscpd').status;

    it('scans the changed file directory and never the repository root', () => {
        assert.deepEqual(scanPaths('HEAD~3..HEAD~2'), [join(repo, 'scripts')]);
    });

    it('scans a file in a folder that holds a package as that file alone, and maps its clones to the repo path', () => {
        assert.deepEqual(scanPaths('HEAD~2..HEAD~1'), [join(repo, 'tools', 'loose.mjs')]);
        const findings = readFileSync(join(root, 'out', 'findings.jsonl'), 'utf8')
            .trim()
            .split('\n')
            .map((line) => JSON.parse(line))
            .filter((f) => f.tool === 'jscpd');
        assert.deepEqual(
            findings.map((f) => f.file),
            ['tools/loose.mjs'],
        );
    });

    it('scans a file directly in the repository root as that file alone', () => {
        assert.deepEqual(scanPaths('HEAD~1'), [join(repo, 'rootTool.mjs')]);
    });

    // jscpd skips dot-prefixed paths, so a hidden file is no target for it: the diff counts as holding none, and the
    // tool is NOT_APPLICABLE (not NO_TARGETS, which fails the scan).
    it('does not run jscpd for a diff that changes only a hidden code file', () => {
        assert.deepEqual(scanBranchPaths('hiddenOnly'), []);
        assert.equal(jscpdStatus(), 'NOT_APPLICABLE');
    });

    it('points jscpd at the visible file only when the diff also holds a hidden code file', () => {
        assert.deepEqual(scanBranchPaths('hiddenAndVisible'), [join(repo, 'rootTool2.mjs')]);
        assert.equal(jscpdStatus(), 'ran');
    });
});
