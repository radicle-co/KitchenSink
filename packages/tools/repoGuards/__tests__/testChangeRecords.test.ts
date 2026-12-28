/**
 * A change that deletes, skips, loosens or narrows a test needs a record whose blob matches the head
 * (`docs/CODING_STANDARDS.md` section 7.1b). Each case runs real git in a throwaway repository.
 */

import { afterEach, describe, expect, it } from 'vitest';

import {
    commit,
    repoWith,
    blob,
    line,
    refused,
    lost,
    removeRepos,
    TEST,
    OTHER,
    FLOWS,
    SPECS,
    NARROWINGS,
    FLOW,
    SPEC,
    RECORD,
    FIELDS,
    SKIPS,
    X_SKIPS,
    PYTHON_SKIPS,
    TWO,
    ONE,
    ROWS,
} from './__fixtures__/testChangeRepo.js';
import { testChangeProblems } from './testChangeRecords.js';

interface Change {
    readonly name: string;
    readonly before: Readonly<Record<string, string>>;
    readonly after: Readonly<Record<string, string | null>>;
    readonly path: string;
    readonly problem: RegExp;
}

const deleted = (name: string, path: string): Change => ({
    name,
    before: { [path]: TWO },
    after: { [path]: null },
    path,
    problem: /: deleted: /u,
});

const CHANGES: readonly Change[] = [
    deleted('a deleted test file', TEST),
    deleted('a deleted Maestro flow', FLOW),
    deleted('a deleted Playwright spec', SPEC),
    {
        name: 'a test renamed out of the test paths',
        before: { [TEST]: TWO },
        after: { [TEST]: null, 'pkg/src/a.ts': TWO },
        path: TEST,
        problem: /: deleted: /u,
    },
    // mutant: knows only `.skip`
    ...[...SKIPS, ...X_SKIPS].map((skip) => ({
        name: `an added ${skip}`,
        before: { [TEST]: ONE },
        after: { [TEST]: `${ONE}${skip}'x', () => {});\n` },
        path: TEST,
        problem: /: skip: /u,
    })),
    ...PYTHON_SKIPS.map(([path, skip]) => ({
        name: `an added ${skip} in ${path}`,
        before: { [path]: 'def test_a():\n    assert a\n' },
        after: { [path]: `${skip}\ndef test_a():\n    assert a\n` },
        path,
        problem: /: skip: /u,
    })),
    {
        name: 'an assertion that is commented out',
        before: { [TEST]: TWO },
        after: { [TEST]: `${ONE}// expect(b).toBe(2);\n` },
        path: TEST,
        problem: /: assertions: /u,
    },
    {
        name: 'a narrowing entry file renamed away',
        before: { [NARROWINGS]: '[]\n' },
        after: { [NARROWINGS]: null, 'packages/apps/commise/mobile/tests/e2e/narrowings.old.json': '[]\n' },
        path: NARROWINGS,
        problem: /: narrowing: /u,
    },
    {
        name: 'a net loss of assertions',
        before: { [TEST]: TWO },
        after: { [TEST]: ONE },
        path: TEST,
        problem: /: assertions: /u,
    },
    {
        name: 'a flow row that loses a screen',
        before: { [FLOWS]: ROWS },
        after: { [FLOWS]: ROWS.replace(',ListScreen', '') },
        path: FLOWS,
        problem: /: narrowing: .*flowA/u,
    },
    {
        name: 'a spec row that disappears',
        before: { [SPECS]: ROWS },
        after: { [SPECS]: ROWS.replace('flowB\tHomeScreen\n', '') },
        path: SPECS,
        problem: /: narrowing: .*flowB/u,
    },
    {
        name: 'a narrowing entry file that changes',
        before: { [NARROWINGS]: '[]\n' },
        after: { [NARROWINGS]: '[{}]\n' },
        path: NARROWINGS,
        problem: /: narrowing: /u,
    },
];

afterEach(removeRepos);

describe.each(CHANGES)('$name', ({ before, after, path, problem }) => {
    const changed = (): string => {
        const repo = repoWith(before);

        commit(repo, after);

        return repo;
    };

    it('is refused without a record', () => {
        expect(testChangeProblems(changed())).toEqual(refused(problem));
    });

    // mutant: path only, blob ignored
    it('is refused with a record at another blob', () => {
        const repo = changed();

        commit(repo, { [RECORD]: line(path, '0'.repeat(40)) });

        expect(testChangeProblems(repo)).toEqual(refused(problem));
    });

    it('passes with a record at the head blob', () => {
        const repo = changed();

        commit(repo, { [RECORD]: line(path, blob(repo, path)) });

        expect(testChangeProblems(repo)).toEqual([]);
    });
});

describe('what a record covers', () => {
    // mutant: absent matches a present file
    it('does not let `absent` cover a file that is present', () => {
        const repo = repoWith({ [TEST]: TWO });

        commit(repo, { [TEST]: ONE, [RECORD]: line(TEST, 'absent') });

        expect(testChangeProblems(repo)).toEqual(lost);
    });

    /** `main` already holds a record file with `already`; `work` weakens the test. */
    function withRecordOnMain(already: (id: string) => string): { repo: string; id: string } {
        const id = blob(repoWith({ [TEST]: ONE }), TEST);
        const repo = repoWith({ [TEST]: TWO, [RECORD]: already(id) });

        commit(repo, { [TEST]: ONE });

        return { repo, id };
    }

    it('takes nothing from a record line that was already on main', () => {
        const { repo } = withRecordOnMain((id) => line(TEST, id));

        expect(testChangeProblems(repo)).toEqual(lost);
    });

    // mutant: a modified record file counts
    it('takes nothing from a line appended to a record file that was on main', () => {
        const { repo, id } = withRecordOnMain(() => '# old\n');

        commit(repo, { [RECORD]: `# old\n\n${line(TEST, id)}` });

        expect(testChangeProblems(repo)).toEqual(lost);
    });

    it('takes a blob updated later in a record file this change added', () => {
        const repo = repoWith({ [TEST]: TWO });

        commit(repo, { [TEST]: 'expect(c);\n', [RECORD]: line(TEST, '0'.repeat(40)) });
        commit(repo, { [TEST]: ONE });
        commit(repo, { [RECORD]: line(TEST, blob(repo, TEST)) });

        expect(testChangeProblems(repo)).toEqual([]);
    });

    it('takes nothing from a record file that is not markdown', () => {
        const repo = repoWith({ [TEST]: TWO });

        commit(repo, { [TEST]: ONE });
        commit(repo, { [RECORD.replace('.md', '.txt')]: line(TEST, blob(repo, TEST)) });

        expect(testChangeProblems(repo)).toEqual(lost);
    });

    it('asks for no record when a file that is not a test is deleted', () => {
        const repo = repoWith({ 'pkg/src/a.ts': TWO });

        commit(repo, { 'pkg/src/a.ts': null });

        expect(testChangeProblems(repo)).toEqual([]);
    });

    it('takes a row widened to every screen as no loss', () => {
        const repo = repoWith({ [FLOWS]: ROWS });

        commit(repo, { [FLOWS]: ROWS.replace('HomeScreen,ListScreen', '*') });

        expect(testChangeProblems(repo)).toEqual([]);
    });

    it('does not name a file whose losses and gains balance', () => {
        const repo = repoWith({ [TEST]: TWO, [OTHER]: ONE });

        commit(repo, { [TEST]: '\n', [OTHER]: 'expect(c).toBe(3);\n' });

        expect(testChangeProblems(repo)).toEqual(refused(`^${TEST}: assertions: `));
    });

    it.each(Object.keys(FIELDS))('is no record without its %s', (field) => {
        const repo = repoWith({ [TEST]: TWO });

        commit(repo, { [TEST]: ONE });
        const rest = Object.fromEntries(Object.entries(FIELDS).filter(([name]) => name !== field));

        // A second, whole entry must not lend its fields to the first.
        commit(repo, { [RECORD]: `${line(TEST, blob(repo, TEST), rest)}${line(OTHER, 'absent')}` });

        expect(testChangeProblems(repo)).toEqual(lost);
    });

    it('is no record with an unknown kind', () => {
        const repo = repoWith({ [TEST]: TWO });

        commit(repo, { [TEST]: ONE });
        commit(repo, { [RECORD]: line(TEST, blob(repo, TEST), { ...FIELDS, kind: 'tidy' }) });

        expect(testChangeProblems(repo)).toEqual(lost);
    });

    it('passes a rename inside the test paths that keeps every assertion', () => {
        const repo = repoWith({ [TEST]: TWO });

        commit(repo, { [TEST]: null, [OTHER]: TWO });

        expect(testChangeProblems(repo)).toEqual([]);
    });

    it('pins the two output lines', () => {
        const repo = repoWith({ [TEST]: TWO });

        commit(repo, { [TEST]: ONE });
        expect(testChangeProblems(repo)[0]).toBe(`${TEST}: assertions: no record`);

        commit(repo, { [RECORD]: line(TEST, 'absent') });
        expect(testChangeProblems(repo)[0]).toBe(
            `${TEST}: assertions: record blob absent is not the head's ${blob(repo, TEST)}`,
        );
    });

    it('reads a bulleted line with a backticked path', () => {
        const repo = repoWith({ [TEST]: TWO });

        commit(repo, { [TEST]: ONE });
        const bulleted = line(TEST, blob(repo, TEST)).replace(`TEST-CHANGE: ${TEST}`, `- TEST-CHANGE: \`${TEST}\``);

        commit(repo, { [RECORD]: bulleted });

        expect(testChangeProblems(repo)).toEqual([]);
    });

    it('says in the last line how to write a record', () => {
        const repo = repoWith({ [TEST]: TWO });

        commit(repo, { [TEST]: ONE });

        expect(testChangeProblems(repo).at(-1)).toContain('TEST-CHANGE: <path> blob=');
    });

    it('counts an assertion moved to another test file as no loss', () => {
        const repo = repoWith({ [TEST]: TWO, [OTHER]: '\n' });

        commit(repo, { [TEST]: ONE, [OTHER]: 'expect(b).toBe(2);\n' });

        expect(testChangeProblems(repo)).toEqual([]);
    });

    it('takes a row that had no screens and gains one as widened', () => {
        const repo = repoWith({ [FLOWS]: 'helper\t\n' });

        commit(repo, { [FLOWS]: 'helper\tHomeScreen\n' });

        expect(testChangeProblems(repo)).toEqual([]);
    });

    it('does not let the record of a renamed file’s old name cover the new one', () => {
        const filler = 'const a = 1;\nconst b = 2;\nconst c = 3;\n';
        const repo = repoWith({ [TEST]: `${filler}${TWO}` });

        commit(repo, { [TEST]: null, [OTHER]: `${filler}${ONE}` });
        commit(repo, { [RECORD]: line(TEST, 'absent') });

        expect(testChangeProblems(repo)).toEqual(refused(`^${OTHER}: assertions: no record`));
    });

    it('does not let the gains of a recorded file hide the loss of another', () => {
        const repo = repoWith({ [TEST]: ONE, [OTHER]: TWO });

        commit(repo, { [TEST]: TWO, [OTHER]: ONE });
        commit(repo, { [RECORD]: line(TEST, blob(repo, TEST)) });

        expect(testChangeProblems(repo)).toEqual(refused(`^${OTHER}: assertions: `));
    });

    it.each([
        ['two rows for one flow', 'flowA\tHomeScreen\nflowA\tHomeScreen,ListScreen\n'],
        ['a row with no tab', 'flowA HomeScreen\n'],
        ['a row with a third column', 'flowA\tHomeScreen\tListScreen\n'],
    ])('throws on %s, which could hide a narrowing', (_name, table) => {
        const repo = repoWith({ [FLOWS]: ROWS });

        commit(repo, { [FLOWS]: table });

        expect(() => testChangeProblems(repo)).toThrow(/line \d/u);
    });

    it('takes a row that only moves to another line as unchanged', () => {
        const repo = repoWith({ [FLOWS]: ROWS });

        commit(repo, { [FLOWS]: '# rows\nflowB\tHomeScreen\nflowA\tListScreen,HomeScreen\n' });

        expect(testChangeProblems(repo)).toEqual([]);
    });
});
