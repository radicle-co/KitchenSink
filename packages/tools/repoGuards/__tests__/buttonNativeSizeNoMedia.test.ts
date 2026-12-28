/**
 * The native Button draws one height and one label size at every window size (`docs/CODING_STANDARDS.md` §11.3, rule 6).
 * Neither the native Button nor any module it reaches by a relative import may read the window or write a Tamagui
 * media prop (any `$`-prefixed property or attribute NAME; a `'$ink'` token VALUE is not one). An aliased import is not
 * followed. The web leaf's rule is `buttonWebSizeNoBreakpoint.test.ts`.
 *
 * @pattern Fitness Function over the source of the shared Button
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import ts from 'typescript';
import { describe, expect, it } from 'vitest';

import { importClosure, parseModule } from './appSources.js';
import { repoRoot } from './serviceSources.js';

const BUTTON_DIRECTORY = 'packages/apps/commise/ui/src/button';

const WINDOW_READS = new Set(['useMedia', 'useWindowDimensions', 'Dimensions']);

/** Every window read and media prop name in the modules the roots reach. */
function mediaReadsFrom(roots: readonly string[], root: string): readonly string[] {
    return importClosure(roots, 'native', root).flatMap((file) =>
        mediaReads(file, readFileSync(path.join(root, file), 'utf8')).map((read) => `${file}  ${read}`),
    );
}

/** Every window read and media prop name in a module. */
function mediaReads(fileName: string, source: string): readonly string[] {
    const found: string[] = [];

    const visit = (node: ts.Node): void => {
        if (ts.isIdentifier(node) && WINDOW_READS.has(node.text)) {
            found.push(node.text);
        }

        if (
            (ts.isJsxAttribute(node) || ts.isPropertyAssignment(node) || ts.isShorthandPropertyAssignment(node)) &&
            node.name.getText().replace(/^['"]/u, '').startsWith('$')
        ) {
            found.push(node.name.getText());
        }

        ts.forEachChild(node, visit);
    };

    visit(parseModule(fileName, source));

    return found;
}

describe('the media read reader', () => {
    it.each([
        ['a media prop on a component', `const e = <Label $sm={{ height: 40 }} />;`],
        ['a greater-than media key in a style', `const s = { $gtMd: { fontSize: 20 } };`],
        ['a quoted media key', `const s = { '$max-md': { height: 40 } };`],
        ['useMedia', `const media = useMedia();`],
        ['useWindowDimensions', `const { width } = useWindowDimensions();`],
        ['Dimensions', `const { width } = Dimensions.get('window');`],
    ])('refuses %s', (_shape, source) => {
        expect(mediaReads('fixture.tsx', source)).not.toEqual([]);
    });

    it.each([
        ['a token value', `const s = { color: '$ink' };`],
        ['a comment that names one', `// useMedia and $sm\nconst c = 1;`],
    ])('allows %s', (_shape, source) => {
        expect(mediaReads('fixture.tsx', source)).toEqual([]);
    });
});

describe('a read in an imported module', () => {
    it('is found through the import, on the native leaf', () => {
        const root = mkdtempSync(path.join(tmpdir(), 'buttonMedia-'));

        try {
            writeFileSync(path.join(root, 'Button.native.tsx'), `export { Label } from './Label.js';`);
            writeFileSync(path.join(root, 'Label.tsx'), `export const Label = 1;`);
            writeFileSync(path.join(root, 'Label.native.tsx'), `export const Label = useWindowDimensions();`);

            expect(mediaReadsFrom(['Button.native.tsx'], root)).toEqual(['Label.native.tsx  useWindowDimensions']);
        } finally {
            rmSync(root, { recursive: true, force: true });
        }
    });
});

describe('the shared Button reads no window size', () => {
    const ROOT = `${BUTTON_DIRECTORY}/Button.native.tsx`;

    it('reads the label and what sizes it (a vacuous pass would hide the rule)', () => {
        expect(importClosure([ROOT], 'native')).toEqual(
            expect.arrayContaining([
                `${BUTTON_DIRECTORY}/ButtonLabel.native.tsx`,
                'packages/apps/commise/ui/src/text/Text.native.tsx',
                'packages/apps/commise/ui/src/layout/touchFloor.native.ts',
            ]),
        );
    });

    it('writes no media prop and reads no window in any module it reaches', () => {
        expect(mediaReadsFrom([ROOT], repoRoot)).toEqual([]);
    });
});
