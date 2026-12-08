/**
 * Repo-wide guard: **a Spec Kit command or skill file may only name a `.specify/` script or template that exists.**
 *
 * Spec Kit copies one command into three places: `.claude/skills/speckit-*`, `.github/agents/speckit.*` and
 * `.opencode/command/speckit.*`. Each names the scripts and templates it runs by path. An upgrade that moves or drops
 * one leaves the command pointing at nothing, and the agent that runs it finds out mid-task.
 *
 * ## The rule
 *
 * Every `.specify/{scripts,templates,extensions,memory}/…` path with a file extension, named in a tracked
 * `speckit` command file, must be a tracked file that is also on disk (a dangling symlink is tracked but not on disk).
 *
 * Two kinds of path are not checked, on purpose:
 * - a path under `.specify/` outside those four folders, such as `.specify/feature.json`, which Spec Kit writes at run
 *   time and the repo does not track;
 * - a PowerShell script (`.ps1`), because the install is the `sh` flavour (`init-options.json`) and a command's `ps:`
 *   line names the other flavour. {@link powerShellInstalled} turns this check on if the install ever changes.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { repoRoot, trackedFiles } from './serviceSources.js';

/** The folders that hold the files a command runs or reads. */
const CHECKED_PATH = /\.specify\/(?:scripts|templates|extensions|memory)\/[A-Za-z0-9_./-]*\.[A-Za-z0-9]+/gu;

/** Where Spec Kit puts a command, one folder per assistant that the repo tracks. */
const COMMAND_FILE = /^(?:\.claude\/skills\/speckit-|\.github\/agents\/speckit\.|\.opencode\/command\/speckit\.)/u;

/** True when the install carries the PowerShell flavour of the scripts. Pure over the parsed init options. */
export function powerShellInstalled(initOptions: { readonly script?: string }): boolean {
    return initOptions.script === 'ps';
}

/** Every checked `.specify/` path a command's text names, in order, without repeats. Pure. */
export function namedSpecifyPaths(text: string, checkPowerShell: boolean): readonly string[] {
    const found = new Set(text.match(CHECKED_PATH));

    return [...found].filter((specifyPath) => checkPowerShell || !specifyPath.endsWith('.ps1'));
}

/** The paths a command names that are not in `existing`. Pure. */
export function missingPaths(named: readonly string[], existing: ReadonlySet<string>): readonly string[] {
    return named.filter((candidate) => !existing.has(candidate));
}

describe('specify path references — the rule', () => {
    const existing = new Set(['.specify/scripts/bash/check-prerequisites.sh', '.specify/templates/spec-template.md']);

    it('finds a script and a template named in prose or in a front-matter line', () => {
        const text = [
            'scripts:',
            '  sh: .specify/scripts/bash/check-prerequisites.sh --json',
            'Load `.specify/templates/spec-template.md` first.',
        ].join('\n');

        expect(namedSpecifyPaths(text, false)).toStrictEqual([
            '.specify/scripts/bash/check-prerequisites.sh',
            '.specify/templates/spec-template.md',
        ]);
    });

    it('reports a script that does not exist, and only that one', () => {
        const named = namedSpecifyPaths(
            'run .specify/scripts/bash/check-prerequisites.sh then .specify/scripts/bash/gone.sh',
            false,
        );

        expect(missingPaths(named, existing)).toStrictEqual(['.specify/scripts/bash/gone.sh']);
    });

    it('reports a template that does not exist', () => {
        expect(
            missingPaths(namedSpecifyPaths('see .specify/templates/gone-template.md', false), existing),
        ).toStrictEqual(['.specify/templates/gone-template.md']);
    });

    it('skips a run-time file and a folder with no file name', () => {
        expect(
            namedSpecifyPaths('.specify/feature.json and .specify/templates/ and .specify/scripts/bash/', false),
        ).toStrictEqual([]);
    });

    it('skips PowerShell paths on the sh install, and checks them when the install is ps', () => {
        const text = 'ps: .specify/scripts/powershell/check-prerequisites.ps1 -Json';

        expect(namedSpecifyPaths(text, powerShellInstalled({ script: 'sh' }))).toStrictEqual([]);
        expect(namedSpecifyPaths(text, powerShellInstalled({ script: 'ps' }))).toStrictEqual([
            '.specify/scripts/powershell/check-prerequisites.ps1',
        ]);
    });
});

describe('specify path references — the real tree', () => {
    const commandFiles = ['.claude/skills', '.github', '.opencode']
        .flatMap((folder) => trackedFiles(folder))
        .filter((file) => COMMAND_FILE.test(file));
    const existing = new Set(trackedFiles('.specify'));
    const checkPowerShell = powerShellInstalled(
        JSON.parse(readFileSync(path.join(repoRoot, '.specify/init-options.json'), 'utf8')) as { script?: string },
    );

    it('is not vacuous: it sees the command files of all three assistants and the scripts they run', () => {
        expect(commandFiles.some((file) => file.startsWith('.claude/skills/'))).toBe(true);
        expect(commandFiles.some((file) => file.startsWith('.github/agents/'))).toBe(true);
        expect(commandFiles.some((file) => file.startsWith('.opencode/command/'))).toBe(true);
        expect(existing.has('.specify/scripts/bash/check-prerequisites.sh')).toBe(true);
        expect(
            commandFiles.some(
                (file) => namedSpecifyPaths(readFileSync(path.join(repoRoot, file), 'utf8'), false).length > 0,
            ),
        ).toBe(true);
    });

    it('no command file names a .specify script or template that is missing', () => {
        const offences = commandFiles.flatMap((file) =>
            missingPaths(
                namedSpecifyPaths(readFileSync(path.join(repoRoot, file), 'utf8'), checkPowerShell),
                existing,
            ).map((missing) => `${file} names ${missing}`),
        );

        expect(offences).toStrictEqual([]);
    });
});
