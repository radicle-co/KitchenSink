/**
 * The codemod that declares every leaf's kind. Written FROM the T3k test list (rev 3), red first: each row names the
 * way the codemod could go wrong in a tree of 700 leaves, not the way it already works.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { REPO_ROOT } from '../../src/config.js';
import { makeImplementation } from '../../src/__fixtures__/implementation.js';
import {
    cleanLayerProse,
    declareKindsIn,
    HAND_RESOLVED,
    planKindDeclarations,
    proseKindOf,
    rewriteLayerProse,
} from '../declareComponentKinds.js';

const leaf = (overrides: Parameters<typeof makeImplementation>[0]) => makeImplementation({ kind: null, ...overrides });

describe('proseKindOf', () => {
    it.each([
        ['Presentational: props → JSX.', 'render'],
        ['Orchestration: owns the toggle.', 'orchestration'],
        ['the orchestrating container mounts it, and it is presentational', 'both'],
        ['draws a row', null],
    ] as const)('reads %j as %s', (moduleDoc, expected) => {
        expect(proseKindOf({ moduleDoc, description: '' })).toBe(expected);
    });

    // A word that merely CONTAINS a layer term is not that layer ("does not fire on a word that merely contains the
    // term", moved here from the deleted classifier test).
    it.each(['it is orchestrated by the route', 'many orchestrations exist', 'a presentationalism of sorts'])(
        'does not read %j as a layer',
        (moduleDoc) => {
            expect(proseKindOf({ moduleDoc, description: '' })).toBeNull();
        },
    );

    it('reads the component description as well as the module docblock', () => {
        expect(proseKindOf({ moduleDoc: '', description: 'Orchestration: reads the route.' })).toBe('orchestration');
    });
});

describe('planKindDeclarations', () => {
    it('gives each untagged leaf the kind its OWN prose stated', () => {
        const plan = planKindDeclarations([
            leaf({ name: 'A', moduleDoc: 'Presentational.' }),
            leaf({ name: 'B', moduleDoc: 'Orchestration: it owns state.' }),
        ]);

        expect(plan.map((item) => [item.name, item.kind])).toEqual([
            ['A', 'render'],
            ['B', 'orchestration'],
        ]);
    });

    it('leaves a silent leaf silent', () => {
        expect(planKindDeclarations([leaf({ moduleDoc: 'draws a row', description: '' })])).toEqual([]);
    });

    // Idempotence and "a tag wins": a leaf tagged before the run keeps its tag even when its prose says the other.
    it('never touches a leaf that already declares a kind, even when its prose says the other kind', () => {
        expect(planKindDeclarations([leaf({ kind: 'render', moduleDoc: 'Orchestration: owns state.' })])).toEqual([]);
    });

    it('refuses to guess a leaf whose docblock names both layers, and names every such leaf at once', () => {
        const both = (name: string) => leaf({ name, moduleDoc: 'the orchestrating parent; presentational itself' });

        expect(() => planKindDeclarations([both('One'), both('Two')], {})).toThrow(/One[\s\S]*Two/u);
    });

    it('takes a hand verdict for a leaf that names both layers', () => {
        const mixed = leaf({ name: 'Mixed', moduleDoc: 'the orchestrating parent; presentational itself' });
        const key = `${mixed.sourcePath}#Mixed`;

        expect(planKindDeclarations([mixed], { [key]: 'render' }).map((item) => item.kind)).toEqual(['render']);
    });

    it('holds a hand verdict for exactly the nine mixed leaves of rev 3, each one orchestration', () => {
        expect(Object.keys(HAND_RESOLVED)).toHaveLength(9);
        expect(new Set(Object.values(HAND_RESOLVED))).toEqual(new Set(['orchestration']));
    });
});

describe('declareKindsIn', () => {
    it('keeps the blank line between two paragraphs of an existing docblock', () => {
        const before = '/**\n * First paragraph.\n *\n * Second paragraph.\n */\nexport const Row = () => <a />;\n';

        expect(declareKindsIn(before, [{ name: 'Row', kind: 'render' }])).toBe(
            '/**\n * First paragraph.\n *\n * Second paragraph.\n *\n * @componentKind render\n */\nexport const Row = () => <a />;\n',
        );
    });

    it('adds the tag as the last tag of an existing block, after the @pattern tag', () => {
        const before = `/**\n * @module m — x.\n */\nimport a from 'a';\n\n/**\n * Draws the row.\n *\n * @pattern Adapter\n */\nexport const Row = () => <a />;\n`;
        const after = declareKindsIn(before, [{ name: 'Row', kind: 'render' }]);

        expect(after).toContain(' * @pattern Adapter\n * @componentKind render\n */\nexport const Row');
        expect(after.startsWith('/**\n * @module m — x.\n */')).toBe(true);
    });

    it('opens a tag section under a one-line summary', () => {
        const after = declareKindsIn(`/** Draws the row. */\nexport const Row = () => <a />;\n`, [
            { name: 'Row', kind: 'render' },
        ]);

        expect(after).toBe(
            `/**\n * Draws the row.\n *\n * @componentKind render\n */\nexport const Row = () => <a />;\n`,
        );
    });

    it('reads a block that closes with several stars, and a blank star line that ends in a tab', () => {
        const before = `/**\n * Draws a row.\n *\t\n ***/\nexport const Row = () => <a />;\n`;

        expect(declareKindsIn(before, [{ name: 'Row', kind: 'render' }])).toBe(
            `/**\n * Draws a row.\n *\n * @componentKind render\n */\nexport const Row = () => <a />;\n`,
        );
    });

    it('drops the tab before the closer of a one-line block', () => {
        const before = '/** Draws a row.\t*/\nexport function Row() {\n    return <a />;\n}\n';

        expect(declareKindsIn(before, [{ name: 'Row', kind: 'render' }])).toBe(
            '/**\n * Draws a row.\n *\n * @componentKind render\n */\nexport function Row() {\n    return <a />;\n}\n',
        );
    });

    it('makes a block for a component that has none, and does not use the module docblock', () => {
        const before = `/**\n * @module m — x.\n */\nimport a from 'a';\nexport function Row() {\n    return <a />;\n}\n`;
        const after = declareKindsIn(before, [{ name: 'Row', kind: 'orchestration' }]);

        expect(after).toContain(`import a from 'a';\n/**\n * @componentKind orchestration\n */\nexport function Row()`);
        expect(after).not.toContain('@module m — x.\n *\n * @componentKind');
    });

    it("puts the tag in the component's own block when both docblocks lead the first statement", () => {
        const before = `/**\n * @module m — x.\n */\n/**\n * Draws a row.\n */\nexport function Row() {\n    return <a />;\n}\n`;
        const after = declareKindsIn(before, [{ name: 'Row', kind: 'render' }]);

        expect(after).toBe(
            `/**\n * @module m — x.\n */\n/**\n * Draws a row.\n *\n * @componentKind render\n */\nexport function Row() {\n    return <a />;\n}\n`,
        );
    });

    // QR3-6: each tag goes above ITS OWN declaration, and only on the leaves it was asked for.
    it('tags only the named component of a file holding two, each above its own declaration', () => {
        const before = `/** One. */\nexport const One = () => <a />;\n\n/** Two. */\nexport const Two = () => <b />;\n`;
        const after = declareKindsIn(before, [{ name: 'Two', kind: 'render' }]);

        expect(after).toBe(
            `/** One. */\nexport const One = () => <a />;\n\n/**\n * Two.\n *\n * @componentKind render\n */\nexport const Two = () => <b />;\n`,
        );
    });

    it('tags two components of one file, each above its own declaration', () => {
        const before = `/** One. */\nexport const One = () => <a />;\n\n/** Two. */\nexport const Two = () => <b />;\n`;
        const after = declareKindsIn(before, [
            { name: 'One', kind: 'render' },
            { name: 'Two', kind: 'orchestration' },
        ]);

        expect(after.indexOf('@componentKind render')).toBeLessThan(after.indexOf('export const One'));
        expect(after.indexOf('export const One')).toBeLessThan(after.indexOf('@componentKind orchestration'));
        expect(after.indexOf('@componentKind orchestration')).toBeLessThan(after.indexOf('export const Two'));
    });

    it('throws for a name that is not declared at the top level of the file', () => {
        expect(() => declareKindsIn('export const A = () => null;\n', [{ name: 'B', kind: 'render' }])).toThrow(/B/u);
    });
});

describe('rewriteLayerProse', () => {
    it('removes a line that only restates the layer, with no blank line left behind', () => {
        const before = `/**\n * @module m — x.\n *\n * Presentational: props → JSX.\n */`;

        expect(rewriteLayerProse(before)).toBe(`/**\n * @module m — x.\n */`);
    });

    it.each([
        ['Presentational: `props → JSX`.'],
        ['Presentational: props to JSX.'],
        ['Presentational: props in, markup out.'],
    ])('removes the closed-list restatement %j', (line) => {
        expect(rewriteLayerProse(`/**\n * Draws it.\n *\n * ${line}\n */`)).toBe('/**\n * Draws it.\n */');
    });

    it('drops the token and keeps what the sentence adds, starting it with a capital', () => {
        expect(rewriteLayerProse('/**\n * Presentational: it sends nothing; the host decides.\n */')).toBe(
            '/**\n * It sends nothing; the host decides.\n */',
        );
        expect(rewriteLayerProse('/** The rows. Presentational: props → JSX. */')).toBe('/** The rows. */');
    });

    it('keeps a restatement that is followed by more sentences', () => {
        expect(rewriteLayerProse('/**\n * Presentational: props → JSX. The one effect it owns is focus.\n */')).toBe(
            '/**\n * The one effect it owns is focus.\n */',
        );
    });

    it('joins a sentence the token ended a line in, starting the next line with a capital', () => {
        expect(rewriteLayerProse('/**\n * The menu. Presentational:\n * the caller supplies every item.\n */')).toBe(
            '/**\n * The menu.\n * The caller supplies every item.\n */',
        );
    });

    it('leaves no space after a line-comment marker that held only the token', () => {
        expect(rewriteLayerProse('//Presentational:')).toBe('//');
    });

    it('removes a token-only line whose token follows a tab after the star', () => {
        const before = '/**\n * Intro.\n *\tPresentational:\n * More words.\n */';

        expect(rewriteLayerProse(before)).toBe('/**\n * Intro.\n * More words.\n */');
    });

    it('removes an Orchestration: lead token the same way', () => {
        expect(rewriteLayerProse('/**\n * Orchestration: it owns the toggle.\n */')).toBe(
            '/**\n * It owns the toggle.\n */',
        );
    });

    it('reads every other kind-sense "presentational" as "render"', () => {
        expect(rewriteLayerProse('/** A presentational component: controlled by `open`. */')).toBe(
            '/** A render component: controlled by `open`. */',
        );
        expect(rewriteLayerProse('/** @module m — web FRAME (presentational, T076). */')).toBe(
            '/** @module m — web FRAME (render, T076). */',
        );
    });
});

describe('cleanLayerProse', () => {
    it('rewrites comments only: a string, a test title and JSX text keep their words', () => {
        const before = `const title = 'it is a pure presentational wrapper';\nconst node = <p>presentational // not a comment</p>;\n`;

        expect(cleanLayerProse(before)).toBe(before);
    });

    it('rewrites a line comment and a block comment in the same file', () => {
        const before = `// A presentational helper.\n/** Presentational: it draws. */\nexport const A = 1;\n`;

        expect(cleanLayerProse(before)).toBe(`// A render helper.\n/** It draws. */\nexport const A = 1;\n`);
    });
});

describe('idempotence', () => {
    it('a second run over its own output changes nothing', () => {
        const before = `/**\n * @module m — x.\n *\n * Presentational: props → JSX.\n */\nimport a from 'a';\n\n/** The row. */\nexport const Row = () => <a />;\n`;
        const once = cleanLayerProse(declareKindsIn(before, [{ name: 'Row', kind: 'render' }]));

        // The second run plans nothing, because the leaf now declares its kind; the prose pass is a no-op.
        expect(cleanLayerProse(once)).toBe(once);
        expect(planKindDeclarations([leaf({ name: 'Row', kind: 'render', moduleDoc: '' })])).toEqual([]);
    });
});

describe('the committed tree', () => {
    // eslint-disable-next-line sonarjs/no-os-command-from-path -- git is found on PATH; it is the developer's own
    const tracked = execFileSync('git', ['ls-files', 'packages/apps'], { cwd: REPO_ROOT, encoding: 'utf8' })
        .split('\n')
        .filter((file) => /\.tsx?$/u.test(file));

    // It parses every tracked component file with the compiler, which is slow on a loaded CI runner.
    it('has no comment under packages/apps that still says "presentational"', { timeout: 120_000 }, () => {
        const hits = tracked.filter((file) => {
            const text = readFileSync(join(REPO_ROOT, file), 'utf8');

            return cleanLayerProse(text) !== text;
        });

        expect(hits).toEqual([]);
    });
});
