/**
 * "The baseline only falls" means: no file's count is ever above the LOWEST count any version of the baseline in this
 * history recorded for it. Comparing only with the first version, or only with main, lets a count that fell be raised
 * back on a long-lived branch. A file absent from a version counts 0 there, so a file absent from the first version can
 * never appear, and a file that fell to zero can never come back.
 *
 * One rise is allowed: a recount. The current detector reads the file as it stood at the version that holds the lowest
 * count; if that source already holds the new count, the detector learned a shape and no styling was added. A file
 * absent there, or a rise beyond what its old source holds, is new styling.
 */
import { describe, expect, it } from 'vitest';

import { raisedAgainst, type BaselineVersion } from './ratchetBaseline.js';

interface Baseline {
    readonly files: Readonly<Record<string, number>>;
}

/** Newest first, as `git log` lists them. */
const history: readonly BaselineVersion<Baseline>[] = [
    { revision: 'r2', baseline: { files: { 'a.tsx': 2, 'b.tsx': 3, 'd.tsx': 1 } } },
    { revision: 'r1', baseline: { files: { 'a.tsx': 2, 'b.tsx': 3, 'c.tsx': 1, 'd.tsx': 4 } } },
];

/** The detector counts one use per line that says `use`. */
const recount = (_file: string, source: string): number => source.split('\n').filter((line) => line === 'use').length;

const sources: Readonly<Record<string, string>> = {
    'r2:a.tsx': 'use\nuse\nuse\nuse',
    'r2:b.tsx': 'use\nuse\nuse',
    'r2:d.tsx': 'use',
    // The same files on origin/main, which caps a recount. d.tsx holds its old count there, so only the lowest-version
    // recount refuses the test that raises it back.
    'origin/main:a.tsx': 'use\nuse\nuse\nuse',
    'origin/main:b.tsx': 'use\nuse\nuse',
    'origin/main:d.tsx': 'use\nuse\nuse\nuse',
};

const sourceAt = (revision: string, file: string): string | undefined => sources[`${revision}:${file}`];

function raised(files: Readonly<Record<string, number>>): string[] {
    return raisedAgainst(history, [[files, (baseline) => baseline.files, recount]], sourceAt);
}

describe('raisedAgainst', () => {
    it('passes a baseline that only fell', () => {
        expect(raised({ 'a.tsx': 1, 'b.tsx': 3, 'd.tsx': 1 })).toEqual([]);
    });

    it('allows a rise the current detector finds in the file at its lowest version (a recount)', () => {
        expect(raised({ 'a.tsx': 4, 'b.tsx': 3, 'd.tsx': 1 })).toEqual([]);
    });

    it('refuses a rise beyond what the old source holds (styling added)', () => {
        expect(raised({ 'a.tsx': 2, 'b.tsx': 4, 'd.tsx': 1 })).toEqual([
            'b.tsx: 4 > 3 (lowest at r2, where the current detector counts 3)',
        ]);
    });

    it('refuses a count raised back after it fell on the branch', () => {
        expect(raised({ 'a.tsx': 2, 'b.tsx': 3, 'd.tsx': 4 })).toEqual([
            'd.tsx: 4 > 1 (lowest at r2, where the current detector counts 1)',
        ]);
    });

    it('refuses a file that fell to zero coming back', () => {
        expect(raised({ 'a.tsx': 2, 'b.tsx': 3, 'c.tsx': 1, 'd.tsx': 1 })).toEqual([
            'c.tsx: 1 > 0 (lowest at r2, where the file did not exist)',
        ]);
    });

    it('refuses a path no version ever had', () => {
        expect(raised({ 'a.tsx': 2, 'b.tsx': 3, 'd.tsx': 1, 'e.tsx': 1 })).toEqual([
            'e.tsx: 1 > 0 (lowest at r2, where the file did not exist)',
        ]);
    });

    // A map may ADMIT a path no version recorded, under a rule the caller states (the design system's adapter
    // exemptions, `nativeStylingRatchet.test.ts`). From the version that first records it, the path only falls, and once
    // it is gone it cannot come back.
    describe('with an admission rule for new paths', () => {
        const admitE = (file: string): boolean => file === 'e.tsx';

        function admitted(files: Readonly<Record<string, number>>): string[] {
            return raisedAgainst(history, [[files, (baseline) => baseline.files, recount, admitE]], sourceAt);
        }

        it('admits a path no version recorded when the rule admits it', () => {
            expect(admitted({ 'a.tsx': 2, 'b.tsx': 3, 'd.tsx': 1, 'e.tsx': 1 })).toEqual([]);
        });

        it('still refuses a new path the rule does not admit', () => {
            expect(admitted({ 'a.tsx': 2, 'b.tsx': 3, 'd.tsx': 1, 'f.tsx': 1 })).toEqual([
                'f.tsx: 1 > 0 (lowest at r2, where the file did not exist)',
            ]);
        });

        // A merge joins two lanes' histories, and `git log` lists their versions in one line. A version from the OTHER
        // lane does not record the path, and that is not the path falling out: an admitted path is read from the
        // versions that record it. (The ADR register, not the history, is what keeps an unlisted path out.)
        it('reads an admitted path only from the versions that record it, so a sibling lane does not zero it', () => {
            const merged: readonly BaselineVersion<Baseline>[] = [
                { revision: 'm3', baseline: { files: { 'e.tsx': 1 } } },
                { revision: 'm2', baseline: { files: {} } },
                { revision: 'm1', baseline: { files: { 'e.tsx': 1 } } },
                ...history,
            ];

            expect(raisedAgainst(merged, [[{ 'e.tsx': 1 }, (b) => b.files, undefined, admitE]], sourceAt)).toEqual([]);
            expect(raisedAgainst(merged, [[{ 'e.tsx': 2 }, (b) => b.files, undefined, admitE]], sourceAt)).toEqual([
                'e.tsx: 2 > 1 (lowest at m3)',
            ]);
        });

        // f.tsx is listed in the NEWEST version and absent from an OLDER one, so only a read of the whole history sees
        // the older zero.
        it('still reads a path the rule does not admit from the whole history, so a sibling lane cannot add it', () => {
            const merged: readonly BaselineVersion<Baseline>[] = [
                { revision: 'm2', baseline: { files: { 'f.tsx': 1 } } },
                { revision: 'm1', baseline: { files: {} } },
                ...history,
            ];

            expect(raisedAgainst(merged, [[{ 'f.tsx': 1 }, (b) => b.files, undefined, admitE]], sourceAt)).toEqual([
                'f.tsx: 1 > 0 (lowest at m1)',
            ]);
        });

        it('refuses an unadmitted path that fell out of the newest version', () => {
            const merged: readonly BaselineVersion<Baseline>[] = [
                { revision: 'm2', baseline: { files: {} } },
                { revision: 'm1', baseline: { files: { 'f.tsx': 1 } } },
                ...history,
            ];

            expect(raisedAgainst(merged, [[{ 'f.tsx': 1 }, (b) => b.files, undefined, admitE]], sourceAt)).toEqual([
                'f.tsx: 1 > 0 (lowest at m2)',
            ]);
        });

        it('does not let the rule re-admit a path that fell to zero when it does not admit it', () => {
            expect(raisedAgainst(history, [[{ 'c.tsx': 1 }, (b) => b.files, recount, admitE]], sourceAt)).toEqual([
                'c.tsx: 1 > 0 (lowest at r2, where the file did not exist)',
            ]);
        });

        it('holds an admitted path to the lowest count recorded since it was admitted', () => {
            const since: readonly BaselineVersion<Baseline>[] = [
                { revision: 'r4', baseline: { files: { 'e.tsx': 1 } } },
                { revision: 'r3', baseline: { files: { 'e.tsx': 2 } } },
                ...history,
            ];

            expect(raisedAgainst(since, [[{ 'e.tsx': 1 }, (b) => b.files, undefined, admitE]], sourceAt)).toEqual([]);
            expect(raisedAgainst(since, [[{ 'e.tsx': 2 }, (b) => b.files, undefined, admitE]], sourceAt)).toEqual([
                'e.tsx: 2 > 1 (lowest at r4)',
            ]);
        });
    });

    it('refuses a rise when the map has no detector to recount with', () => {
        expect(raisedAgainst(history, [[{ 'a.tsx': 4 }, (baseline) => baseline.files]], sourceAt)).toEqual([
            'a.tsx: 4 > 2 (lowest at r2)',
        ]);
    });
});

// A recount re-records only code that is ON MAIN, in a path the baseline LISTS (ADR-0080). CI runs on a PR's head, not
// on its intermediate commits, so a baseline version can record a count below what its own source holds; the recount
// must not trust that source alone. `origin/main:<file>` is the source on main.
describe('raisedAgainst: a recount re-records only code on main, in a listed path', () => {
    const code = 'use\nuse\nuse';

    function refused(
        versions: readonly BaselineVersion<Baseline>[],
        committed: Readonly<Record<string, number>>,
        held: Readonly<Record<string, string>>,
    ): string[] {
        return raisedAgainst(
            versions,
            [[committed, (baseline) => baseline.files, recount]],
            (revision, file) => held[`${revision}:${file}`],
        );
    }

    const version = (revision: string, files: Readonly<Record<string, number>>): BaselineVersion<Baseline> => ({
        revision,
        baseline: { files },
    });

    // the code is on main and at the older revision (a widened detector found it), so only the listed rule
    // refuses a path the newest version lists and the older one does not.
    it('refuses a path the lowest version does not list, even when its code is on main', () => {
        const versions = [version('r2', { 'e.tsx': 3 }), version('r1', {})];

        expect(refused(versions, { 'e.tsx': 3 }, { 'r1:e.tsx': code, 'origin/main:e.tsx': code })).toEqual([
            'e.tsx: 3 > 0 (lowest at r1, where the baseline does not list it: fix the code)',
        ]);
    });

    // listed in r1, fell out of r2, and r2's source still holds the code.
    it('refuses a path that fell out of the baseline and is raised back', () => {
        const versions = [version('r2', {}), version('r1', { 'e.tsx': 3 })];

        expect(refused(versions, { 'e.tsx': 3 }, { 'r2:e.tsx': code, 'origin/main:e.tsx': code })).toEqual([
            'e.tsx: 3 > 0 (lowest at r2, where the baseline does not list it: fix the code)',
        ]);
    });

    // shape 2. `y.tsx` is listed at 2 in both versions, an unchecked intermediate commit already holds 3, and main
    // holds 2.
    it('refuses a listed path raised past what origin/main holds', () => {
        const versions = [version('r2', { 'y.tsx': 2 }), version('r1', { 'y.tsx': 2 })];

        expect(refused(versions, { 'y.tsx': 3 }, { 'r2:y.tsx': code, 'origin/main:y.tsx': 'use\nuse' })).toEqual([
            'y.tsx: 3 > 2 (lowest at r2; origin/main holds 2: fix the code)',
        ]);
    });

    it('refuses a rise whose file is absent from origin/main, so the cap fails closed', () => {
        const versions = [version('r2', { 'x.tsx': 1 })];

        expect(refused(versions, { 'x.tsx': 3 }, { 'r2:x.tsx': code })).toEqual([
            'x.tsx: 3 > 1 (lowest at r2; origin/main holds 0: fix the code)',
        ]);
    });

    // two versions hold the lowest count, one without the path and one listing it at 0. The answer must not depend
    // on history order, and the line names the version that does not list the path.
    it.each([
        ['absent version newest', ['r3', 'r2'] as const],
        ['absent version oldest', ['r2', 'r3'] as const],
    ])('refuses on a tie when any version at the lowest count does not list the path (%s)', (_name, order) => {
        const byRevision = { r3: version('r3', {}), r2: version('r2', { 't.tsx': 0 }) };
        const held = { 'r3:t.tsx': code, 'r2:t.tsx': code, 'origin/main:t.tsx': code };

        expect(
            refused(
                order.map((revision) => byRevision[revision]),
                { 't.tsx': 3 },
                held,
            ),
        ).toEqual(['t.tsx: 3 > 0 (lowest at r3, where the baseline does not list it: fix the code)']);
    });

    // shape 3. On a map with an admission rule, a path the rule does not admit is read from the whole history, so
    // a path listed first at HEAD enters with no rise to refuse unless the older versions count it 0.
    it.each([
        ['newest first', ['v2', 'v1'] as const],
        ['oldest first', ['v1', 'v2'] as const],
    ])('reads a path the rule does not admit from the whole history (%s)', (_name, order) => {
        const byRevision = { v2: version('v2', { 'q.tsx': 3 }), v1: version('v1', {}) };
        const held: Readonly<Record<string, string>> = {
            'v1:q.tsx': code,
            'v2:q.tsx': code,
            'origin/main:q.tsx': code,
        };

        expect(
            raisedAgainst(
                order.map((revision) => byRevision[revision]),
                [[{ 'q.tsx': 3 }, (baseline) => baseline.files, recount, () => false]],
                (revision, file) => held[`${revision}:${file}`],
            ),
        ).toEqual(['q.tsx: 3 > 0 (lowest at v1, where the baseline does not list it: fix the code)']);
    });

    // Only the newest tied version lacks the file. Both orders refuse; the line depends on which version is newest.
    it.each([
        ['file absent from the newest tied version', ['r3', 'r2'] as const, 'r3, where the file did not exist)'],
        [
            'file absent from the older tied version',
            ['r2', 'r3'] as const,
            'r3, where the baseline does not list it: fix the code)',
        ],
    ])('refuses a tie in both orders (%s)', (_name, order, tail) => {
        const byRevision = { r3: version('r3', {}), r2: version('r2', { 't.tsx': 0 }) };
        const held = { 'r2:t.tsx': code, 'origin/main:t.tsx': code };

        expect(
            refused(
                order.map((revision) => byRevision[revision]),
                { 't.tsx': 3 },
                held,
            ),
        ).toEqual([`t.tsx: 3 > 0 (lowest at ${tail}`]);
    });

    it('applies the main cap to a rise on an admitted path that is listed', () => {
        const versions = [version('r2', { 'y.tsx': 2 })];
        const held: Readonly<Record<string, string>> = { 'r2:y.tsx': code, 'origin/main:y.tsx': 'use\nuse' };

        expect(
            raisedAgainst(
                versions,
                [[{ 'y.tsx': 3 }, (baseline) => baseline.files, recount, () => true]],
                (revision, file) => held[`${revision}:${file}`],
            ),
        ).toEqual(['y.tsx: 3 > 2 (lowest at r2; origin/main holds 2: fix the code)']);
    });

    it('still recounts a path the lowest version lists at 0, when main holds the code', () => {
        expect(
            refused([version('r2', { 'z.tsx': 0 })], { 'z.tsx': 3 }, { 'r2:z.tsx': code, 'origin/main:z.tsx': code }),
        ).toEqual([]);
    });

    it('still recounts after a branch lowered the count and then widened the detector', () => {
        const versions = [version('r2', { 'y.tsx': 1 }), version('r1', { 'y.tsx': 3 })];

        expect(refused(versions, { 'y.tsx': 3 }, { 'r2:y.tsx': code, 'origin/main:y.tsx': code })).toEqual([]);
    });
});
