/**
 * The repository hook `packages/tools/repoGuards/hooks/requireDraftPr.py` refuses a `gh` command that would open a pull request ready for
 * review. It runs as a PreToolUse hook on Bash: the command arrives as JSON on stdin, and exit 2 refuses it.
 */

import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { repoRoot } from './serviceSources.js';

const HOOK = join(repoRoot, 'packages/tools/repoGuards/hooks/requireDraftPr.py');

/** Runs the hook on one stdin text, with nothing of this process's environment but the path to python3. */
function hook(stdin: string): { status: number | null; stderr: string } {
    // eslint-disable-next-line sonarjs/no-os-command-from-path -- python3 is found on PATH in a developer shell and in CI
    return spawnSync('python3', ['-I', HOOK], {
        input: stdin,
        encoding: 'utf8',
        env: { PATH: process.env['PATH'] },
        timeout: 10_000,
    });
}

const bash = (command: string): string => JSON.stringify({ tool_name: 'Bash', tool_input: { command } });

/** `gh pr create`'s flags that take a value: the word after one, or the rest of its short cluster, is that value. */
const VALUE_FLAGS = [
    ...['title', 'body', 'body-file', 'base', 'head', 'assignee', 'label', 'milestone', 'project', 'reviewer'],
    ...['template', 'recover', 'repo'],
].map((name) => [`--${name}`, '--draft'] as const);
const SHORT_VALUE_FLAGS = ['t', 'b', 'F', 'B', 'H', 'a', 'l', 'm', 'p', 'r', 'T', 'R'].map(
    (letter) => [`-${letter}`, '-d'] as const,
);

/** `[command, the command the refusal asks for]`. */
const REFUSED: readonly (readonly [string, string])[] = [
    ['gh pr create', 'gh pr create --draft'],
    ['gh pr new --fill', 'gh pr new --draft --fill'],
    // Every false or unknown value of the flag.
    ['gh pr create --draft=false', 'gh pr create --draft'],
    ['gh pr create --draft=0', 'gh pr create --draft'],
    ['gh pr create --draft=no', 'gh pr create --draft'],
    ['gh pr create --draft=f', 'gh pr create --draft'],
    ['gh pr create -d=false', 'gh pr create --draft'],
    ['gh pr create --draft --draft=false', 'gh pr create --draft'],
    // `gh` by its basename, behind any wrapper, with global flags.
    ['/usr/bin/gh pr create', '/usr/bin/gh pr create --draft'],
    ['./gh pr create', './gh pr create --draft'],
    ['GH_TOKEN=x gh pr create', 'GH_TOKEN=x gh pr create --draft'],
    ['env A=1 B=2 gh pr create', 'env A=1 B=2 gh pr create --draft'],
    ['command gh pr create', 'command gh pr create --draft'],
    ['exec gh pr create', 'exec gh pr create --draft'],
    ['nohup gh pr create', 'nohup gh pr create --draft'],
    ['direnv exec /tmp/w gh pr create', 'direnv exec /tmp/w gh pr create --draft'],
    ['timeout 60 rtk gh pr create', 'timeout 60 rtk gh pr create --draft'],
    ['gh -R owner/repo pr create', 'gh -R owner/repo pr create --draft'],
    ['gh --repo=owner/repo pr create', 'gh --repo=owner/repo pr create --draft'],
    ['gh pr -R owner/repo create', 'add --draft'],
    [`bash -c 'gh pr create'`, `bash -c 'gh pr create --draft'`],
    [`zsh -lc "cd x && gh pr create"`, `zsh -lc "cd x && gh pr create --draft"`],
    [`eval "gh pr create"`, `eval "gh pr create --draft"`],
    ['url=$(gh pr create)', 'url=$(gh pr create --draft)'],
    ['url="$(gh pr create)"', 'url="$(gh pr create --draft)"'],
    ['url=`gh pr create`', 'url=`gh pr create --draft`'],
    ['echo "`gh pr create`"', 'echo "`gh pr create --draft`"'],
    // The flag must be an argument of the creating command itself.
    ['gh pr create --body "use --draft next time"', 'gh pr create --draft --body "use --draft next time"'],
    ['gh pr create; echo --draft', 'gh pr create --draft; echo --draft'],
    ['gh pr create | grep -d skip x', 'gh pr create --draft | grep -d skip x'],
    ['gh pr create\nls --draft', 'gh pr create --draft\nls --draft'],
    ['gh pr create # --draft', 'gh pr create --draft # --draft'],
    ['gh pr create -- --draft', 'gh pr create --draft -- --draft'],
    ['cd x && gh pr create --fill 2>&1 | tail -3', 'cd x && gh pr create --draft --fill 2>&1 | tail -3'],
    ['if true; then gh pr create; fi', 'if true; then gh pr create --draft; fi'],
    ['gh pr create \\\n  --fill', 'gh pr create --draft \\\n  --fill'],
    ['gh pr create --body-file - <<EOF\n--draft\nEOF', 'gh pr create --draft --body-file - <<EOF\n--draft\nEOF'],
    // A flag that takes a value consumes the rest of its cluster.
    ['gh pr create -bd', 'gh pr create --draft -bd'],
    ['gh pr create -td', 'gh pr create --draft -td'],
    ['gh pr create -Fd', 'gh pr create --draft -Fd'],
    // A here-string is no here-document: the line after it still runs.
    ['cat <<<EOF\ngh pr create\nEOF', 'cat <<<EOF\ngh pr create --draft\nEOF'],
    ['gh pr create\t# --draft', 'gh pr create --draft\t# --draft'],
    // A known false refusal, pinned so that a change is seen.
    ['echo gh pr create', 'echo gh pr create --draft'],
    ['sudo gh pr create', 'sudo gh pr create --draft'],
    ['time gh pr create', 'time gh pr create --draft'],
    [`ssh mac 'cd x && gh pr create --fill'`, `ssh mac 'cd x && gh pr create --draft --fill'`],
    // A value is not a flag.
    ...[...VALUE_FLAGS, ...SHORT_VALUE_FLAGS].map(
        ([flag, value]) => [`gh pr create ${flag} ${value}`, `gh pr create --draft ${flag} ${value}`] as const,
    ),
    [`sh -c 'gh pr create'`, `sh -c 'gh pr create --draft'`],
    [`dash -c 'gh pr create'`, `dash -c 'gh pr create --draft'`],
    // A backslash is plain text inside single quotes.
    [`echo 'a\\' "$(gh pr create)"`, `echo 'a\\' "$(gh pr create --draft)"`],
    ['gh pr \\\ncreate', 'add --draft'],
    // A comment ends at its line, at the start of the command or after an operator.
    ['# open it\ngh pr create', '# open it\ngh pr create --draft'],
    ['ls;# now\ngh pr create', 'ls;# now\ngh pr create --draft'],
    // A command that cannot be read and names the creation.
    [`gh pr create --title 'unbalanced`, 'gh pr create --draft'],
];

const ALLOWED: readonly string[] = [
    'gh pr create --draft',
    'gh pr create -d --fill',
    'gh pr create -fd',
    'gh pr new --draft',
    'gh pr create --draft=true',
    'gh pr create --draft=1',
    'gh pr create --draft=t',
    'gh pr create --draft=T',
    'gh pr create --draft=TRUE',
    'gh pr create --draft=True',
    'gh pr create -d=true',
    'gh pr create --title "a; b" --draft',
    'gh pr create --title "#751" --draft',
    'gh pr create --draft --body "$(cat <<\'EOF\'\nrun `gh pr create` here; it\'s "fine"\nEOF\n)"',
    'gh pr create --draft --body-file - <<EOF\ngh pr create\nEOF\n',
    'gh pr create \\\n  --draft',
    'gh pr create --help',
    "x=$(echo 'a\\' ; gh pr create --draft)",
    // An apostrophe in a comment opens no quote.
    "# don't\ngh pr create --draft",
    "ls;# don't\ngh pr create --draft",
    'gh pr create -h',
    'x=$(gh pr create --draft --title "a)b")',
    'x=$(echo $(gh pr create --draft))',
    'x=$(echo \\) ; gh pr create --draft)',
    'gh pr create --draft --body-file - <<-EOF\n\tgh pr create\n\tEOF',
    'gh pr view 1',
    'gh pr list --search create',
    'gh issue create --title x',
    'git commit -m "gh pr create"',
    'grep -rn "gh pr create" docs',
    'ls # gh pr create',
    "cat > note <<'EOF'\ngh pr create\nEOF",
    `echo 'unbalanced`,
    'url=$(gh pr create --draft)',
    'url=`gh pr create --draft`',
    'gh pr ready 1',
    'gh pr create --draft --body "Fixes the \\`foo\\` bug"',
    'gh pr create --draft --body "$(cat notes) don\'t merge"',
    'url="$(gh pr create --title "My title" --body "b" --draft)"',
    `git commit -m 'document \`gh pr create\`'`,
    `git commit -m 'explain $(gh pr create)'`,
    `gh pr create --draft --body 'use \`gh pr create\`'`,
    "cat > note <<'END-MSG'\ngh pr create\nEND-MSG",
    'cat > note <<\\EOF\ngh pr create\nEOF',
    `ssh mac 'grep "gh pr create" docs'`,
    // A known limit, pinned so that a change is seen: the hook reads `gh pr create` and `gh pr new` only.
    'gh api repos/o/r/pulls -f title=x -f head=y -f base=main',
];

describe('requireDraftPr', () => {
    it.each(REFUSED)('refuses %j', (command, asked) => {
        const { status, stderr } = hook(bash(command));

        expect(status).toBe(2);
        expect(stderr).toContain(asked);
    });

    it.each(ALLOWED)('allows %j', (command) => {
        expect(hook(bash(command))).toMatchObject({ status: 0, stderr: '' });
    });

    // It runs on every Bash call, so input it cannot read is refused only when that input names a creation.
    const UNREADABLE = ['', 'not json', '[]', '{}', '{"tool_input":{}}', '{"tool_input":{"command":1}}'];

    it.each([
        'not json: gh pr create',
        '["gh pr new"]',
        '{"tool_input":{"command":["gh pr create"]}}',
        '{"note":"pr create"}',
    ])('refuses the unreadable input %j, which names a creation', (stdin) => {
        const { status, stderr } = hook(stdin);

        expect(status).toBe(2);
        expect(stderr).toContain('requireDraftPr');
    });

    it.each(UNREADABLE)('lets the unreadable input %j pass, which names none', (stdin) => {
        expect(hook(stdin).status).toBe(0);
    });
});

interface Settings {
    readonly hooks?: {
        readonly PreToolUse?: readonly {
            readonly matcher?: string;
            readonly hooks: readonly { readonly command?: string }[];
        }[];
    };
}

/** Whether the settings run this hook before a Bash call. No matcher, or `*`, matches every tool. */
function runsTheHook({ hooks }: Settings): boolean {
    return (hooks?.PreToolUse ?? []).some(
        ({ matcher = '*', hooks: commands }) =>
            (matcher === '*' || matcher === '' || new RegExp(`^(?:${matcher})$`, 'u').test('Bash')) &&
            commands.some(({ command = '' }) => command.includes('packages/tools/repoGuards/hooks/requireDraftPr.py')),
    );
}

describe('the hook’s wiring', () => {
    const command = 'python3 "$CLAUDE_PROJECT_DIR"/packages/tools/repoGuards/hooks/requireDraftPr.py';
    const wiredAs = (matcher: string, run = command): Settings => ({
        hooks: { PreToolUse: [{ matcher, hooks: [{ command: run }] }] },
    });

    it('reads a Bash matcher, alone or among others, as running it', () => {
        expect([wiredAs('Bash'), wiredAs('Write|Bash'), wiredAs('*')].map(runsTheHook)).toEqual([true, true, true]);
    });

    it('reads no entry, another tool or another command as not running it', () => {
        expect([{}, wiredAs('Write'), wiredAs('Bash', 'true')].map(runsTheHook)).toEqual([false, false, false]);
    });

    // Red until the owner applies the settings change: an agent may not edit `.claude/settings.json` on its own, and
    // without that entry every row above passes while the hook never runs.
    it('runs before every Bash call in this repository', () => {
        const settings = JSON.parse(readFileSync(join(repoRoot, '.claude/settings.json'), 'utf8')) as Settings;

        expect(runsTheHook(settings)).toBe(true);
    });
});
