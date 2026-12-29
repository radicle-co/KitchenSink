// @vitest-environment node
/**
 * Repo-wide guard (SELECT-R0, MPOLICY-R0): no repository script, workflow or hook reads a squad folder or a squad card.
 * A squad's files live on one machine, so a rule that reads them binds nobody else. Markdown, `docs/` and `specs/` are
 * prose and are not read.
 *
 * @pattern Specification — a pure predicate over one file's text
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { repoRoot } from './serviceSources.js';

/** This file names the folder in its fixtures. */
const SELF = 'packages/tools/repoGuards/__tests__/noSquadFolder.test.ts';

/** `.claude/squads` and `.claude/squad/…`, also when a path is built from parts. Pure. */
function readsSquadFolder(text: string): boolean {
    return /\.claude\W{1,8}squads?\b/u.test(text);
}

/** Every tracked file that can act: prose is left out, and so is a path deleted from the working tree. */
function actingFiles(): readonly string[] {
    // eslint-disable-next-line sonarjs/no-os-command-from-path -- git is the developer's own, from PATH, as in every guard
    return execFileSync('git', ['ls-files', '-z'], { cwd: repoRoot, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 })
        .split('\0')
        .filter((file) => file !== '' && file !== SELF && !/\.md$|^docs\/|^specs\//u.test(file))
        .filter((file) => existsSync(join(repoRoot, file)));
}

describe('readsSquadFolder — the detector', () => {
    it.each([
        ['a home path', 'cat ~/.claude/squads/Solar-Squad/board.md', true],
        ['an environment path', 'for f in "$HOME/.claude/squads"/*; do', true],
        ['a path built from parts', "join(homedir(), '.claude', 'squads', name)", true],
        ['a squad card', 'source ~/.claude/squad/cards/engineer.md', true],
        ['the repository settings folder', "read('.claude/settings.json')", false],
        ['a user hook', '~/.claude/hooks/machineLoad.sh --need 2 4', false],
    ] as const)('%s', (_label, text, expected) => {
        expect(readsSquadFolder(text)).toBe(expected);
    });
});

describe('no repository file that acts reads a squad folder', () => {
    it('finds none', () => {
        const offenders = actingFiles().filter((file) => readsSquadFolder(readFileSync(join(repoRoot, file), 'utf8')));

        expect(offenders, 'a rule must live in the repository (SELECT-R0): move what this reads into it').toEqual([]);
    });

    it('reads a real tree, the workflows and the repository hooks included', () => {
        const files = actingFiles();

        expect(files).toContain('.github/workflows/_ci.yml');
        expect(files).toContain('.claude/settings.json');
    });
});
