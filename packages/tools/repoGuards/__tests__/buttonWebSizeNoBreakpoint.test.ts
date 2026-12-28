/**
 * The web Button draws one height and one label size at every viewport width (`docs/CODING_STANDARDS.md` §11.3, rule 6).
 *
 * Read: every string of the Button's web modules and of everything they import relatively, so a class composed from
 * another module is read too. A height or text utility may carry a state variant only: every other variant (a
 * breakpoint, a container query, a media query) is refused, so a form nobody listed here fails closed. Horizontal
 * padding may vary: width is not covered. The native leaf's rule is `buttonNativeSizeNoMedia.test.ts`.
 *
 * @pattern Fitness Function over the source of the shared Button
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

import ts from 'typescript';
import { describe, expect, it } from 'vitest';

import { classTokensOf, splitToken, stringLikeTexts } from './appSources.js';
import { repoRoot } from './serviceSources.js';

const BUTTON_DIRECTORY = 'packages/apps/commise/ui/src/button';

const ROOTS = [`${BUTTON_DIRECTORY}/Button.tsx`, `${BUTTON_DIRECTORY}/surfaceClass.ts`];

const SIZE_UTILITY = /^-?(?:min-h|max-h|h|size|p|py|pt|pb|text|leading)-/u;

const STATE_VARIANT = /^(?:hover|active|focus|focus-visible|disabled|before|after|(?:aria|data)-.+)$/u;

/** Whether a class token changes height or text on anything but a state. Pure. */
function variesByViewport(token: string): boolean {
    const { variants, base } = splitToken(token);

    return SIZE_UTILITY.test(base) && variants.some((variant) => !STATE_VARIANT.test(variant));
}

/** The `.ts` or `.tsx` file a relative `.js` specifier names. */
function resolveImport(from: string, specifier: string): string {
    const stem = path.posix.join(path.posix.dirname(from), specifier.replace(/\.jsx?$/u, ''));
    const found = [`${stem}.ts`, `${stem}.tsx`].find((file) => existsSync(path.join(repoRoot, file)));

    if (found === undefined) {
        throw new Error(`${from} imports ${specifier}, which names no file`);
    }

    return found;
}

/** The roots and every module they reach by a relative import. */
function importClosure(roots: readonly string[]): readonly string[] {
    const seen = new Set(roots);

    // A Set's iterator also visits what is added while it runs.
    for (const file of seen) {
        const { importedFiles } = ts.preProcessFile(readFileSync(path.join(repoRoot, file), 'utf8'));

        for (const { fileName } of importedFiles.filter((imported) => imported.fileName.startsWith('.'))) {
            seen.add(resolveImport(file, fileName));
        }
    }

    return [...seen].sort();
}

const tokensIn = (file: string): readonly string[] =>
    stringLikeTexts(file, readFileSync(path.join(repoRoot, file), 'utf8')).flatMap(({ text, openEnded }) =>
        classTokensOf(text, openEnded),
    );

describe('the viewport-variant reader', () => {
    it.each([
        'sm:min-h-9',
        'md:h-11',
        'lg:py-2',
        'xl:pt-1',
        '2xl:pb-1',
        'max-md:min-h-13',
        'min-[900px]:p-2',
        '@md:text-body',
        '@max-[20rem]:leading-5',
        '[@media(pointer:fine)]:min-h-10',
        'pointer-fine:size-9',
        'md:hover:max-h-10',
        'md:!py-1',
    ])('refuses %s', (token) => {
        expect(variesByViewport(token)).toBe(true);
    });

    it.each([
        'min-h-11',
        'text-card-title',
        'md:px-5',
        'md:-ms-5',
        'hover:text-ink',
        'disabled:text-ink',
        'aria-disabled:text-ink',
        'data-[state=on]:py-1',
    ])('allows %s', (token) => {
        expect(variesByViewport(token)).toBe(false);
    });
});

describe('the web Button', () => {
    const modules = importClosure(ROOTS);

    it('reads the recipe and what it composes (a vacuous pass would hide the rule)', () => {
        expect(modules).toContain('packages/apps/commise/ui/src/focusRing/focusRingClass.ts');
        expect(modules.flatMap(tokensIn)).toEqual(
            expect.arrayContaining(['min-h-9', 'min-h-11', 'min-h-13', 'text-card-title']),
        );
    });

    it('writes no height or text class that changes with the viewport', () => {
        const offenders = modules.flatMap((file) =>
            tokensIn(file)
                .filter(variesByViewport)
                .map((token) => `${file}  ${token}`),
        );

        expect(offenders).toEqual([]);
    });
});
