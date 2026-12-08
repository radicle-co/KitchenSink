/**
 * FREE15 (KTD4, AE6): the free cook's private-slot limit has ONE definition, and nothing else states it.
 *
 *  - `FREE_PRIVATE_SLOT_LIMIT` is declared once, in recipe-service's `privateSlotPolicy.ts`.
 *  - The Playwright stub's `E2E_PRIVATE_SLOT_LIMIT` is an allowed copy (a double cannot import a service), and the Maestro
 *    flow `makePublicConfirm.yaml` states the number in its assertion tail (a real server's answer reaching the
 *    screen). A row holds each equal to the constant: without it a copy left at the old number passes every spec that
 *    fills slots from itself.
 *  - No slot message in the web, native or features catalogs states the limit: clients fill `{total}`, `{left}` and
 *    `{count}` from the server's answer. A standalone number equal to the limit, or to the retired 50, in a string that
 *    talks about slots is flagged; a sentence digit such as "uses 1 slot" is not.
 *
 * The convention it checks: a catalog is a `messages.ts(x)` file, and a message about slots says the word "slot", so a
 * string that names the limit without that word (or a catalog under another file name) is outside this guard.
 * It never searches the tree for "50": other rules use 50 (the collections cap, bulk-import units per day).
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { appSourceModules, stringLikeTexts } from './appSources.js';
import { presentFiles, repoRoot } from './serviceSources.js';

const POLICY = 'packages/services/recipe-service/src/recipes/domain/privateSlotPolicy.ts';
const MAESTRO_FLOW = 'packages/apps/commise/mobile/.maestro/recipes/makePublicConfirm.yaml';
const STUB = 'packages/apps/commise/web/tests/e2e/utils/recipeApi.ts';
const RETIRED_LIMIT = 50;

const CATALOG_ROOTS = {
    web: 'packages/apps/commise/web',
    native: 'packages/apps/commise/mobile',
    features: 'packages/apps/commise/features',
} as const;

const DECLARATION = /\b(?:export\s+)?const\s+FREE_PRIVATE_SLOT_LIMIT\s*(?::\s*number\s*)?=\s*(\d+)\s*;/gu;

const read = (file: string): string => readFileSync(path.join(repoRoot, file), 'utf8');

/** The declarations of the constant in a source: its values. Pure. */
const declarationsIn = (source: string): readonly number[] =>
    [...source.matchAll(DECLARATION)].map((m) => Number(m[1]));

/**
 * Whether a string talks about slots and states a limit: a standalone number equal to `limit` or to the retired 50.
 * Pure. A digit inside a placeholder (`{total}`) or a word is not standalone.
 */
export function statesTheLimit(text: string, limit: number): boolean {
    return (
        /\bslots?\b/iu.test(text) &&
        [...text.matchAll(/(?<![\w{.])(\d+)(?![\w}])/gu)].some(
            (m) => Number(m[1]) === limit || Number(m[1]) === RETIRED_LIMIT,
        )
    );
}

/** The lines of a catalog source that state the limit in a slot message. Pure. */
const findingsIn = (file: string, source: string, limit: number): readonly string[] =>
    stringLikeTexts(file, source)
        .filter(({ text }) => statesTheLimit(text, limit))
        .map(({ line, text }) => `${file}:${String(line)} ${text}`);

const catalogFiles = (root: string): readonly string[] =>
    appSourceModules([root]).filter((file) => /(?:^|\/)messages\.tsx?$/u.test(file));

/** Whether the stub source gives `E2E_PRIVATE_SLOT_LIMIT` exactly `limit`. Pure. */
const stubMatches = (source: string, limit: number): boolean => stubValueOf(source) === limit;

/** The value the stub source gives `E2E_PRIVATE_SLOT_LIMIT`. Pure. */
const stubValueOf = (source: string): number | undefined => {
    const match = /export const E2E_PRIVATE_SLOT_LIMIT\s*=\s*(\d+)/u.exec(source);

    return match?.[1] === undefined ? undefined : Number(match[1]);
};

const [LIMIT] = declarationsIn(read(POLICY));

describe('the free private slot limit is defined once', () => {
    it('is declared exactly once in the tracked tree, in privateSlotPolicy.ts', () => {
        const declared = presentFiles(['packages'])
            .filter((file) => /\.tsx?$/u.test(file) && !file.endsWith('.d.ts'))
            .filter((file) => declarationsIn(read(file)).length > 0);

        expect(declared).toEqual([POLICY]);
        expect(declarationsIn(read(POLICY))).toHaveLength(1);
        expect(LIMIT).toBeGreaterThan(0);
    });

    it('keeps the Playwright stub equal to the constant, its one allowed copy', () => {
        expect(stubMatches(read(STUB), LIMIT)).toBe(true);
    });

    it('keeps the Maestro flow\'s "of N private slots left" tail equal to the constant, its other allowed copy', () => {
        const tails = [...read(MAESTRO_FLOW).matchAll(/text: '[^']*of (\d+) private slots left'/gu)].map((m) =>
            Number(m[1]),
        );

        expect(tails.length).toBeGreaterThan(0);
        expect(tails.every((tail) => tail === LIMIT)).toBe(true);
    });

    it('flags a stub value that differs (mutation: the equality row can fail)', () => {
        expect(stubMatches('export const E2E_PRIVATE_SLOT_LIMIT = 50;', 15)).toBe(false);
        expect(stubMatches('export const E2E_PRIVATE_SLOT_LIMIT = 15;', 15)).toBe(true);
    });
});

describe('no slot message states the limit', () => {
    it('flags the limit and the retired 50, and allows sentence digits and placeholders', () => {
        expect(statesTheLimit('All 15 of your private slots are in use.', 15)).toBe(true);
        expect(statesTheLimit('All 50 of your private slots are in use.', 15)).toBe(true);
        expect(statesTheLimit('This recipe uses 1 slot. {left} of {total} left after it.', 15)).toBe(false);
        expect(statesTheLimit('Pick 15 photos', 15)).toBe(false);
    });

    it.each(Object.entries(CATALOG_ROOTS))(
        'reads at least one file of the %s catalogs, and flags a fixture in it',
        (_name, root) => {
            const files = catalogFiles(root);

            expect(files.length).toBeGreaterThan(0);
            expect(
                findingsIn(files[0] ?? root, "export const m = { a: 'All 15 of your private slots are in use.' };", 15),
            ).toHaveLength(1);
        },
    );

    it('finds none in the web, native and features catalogs', () => {
        const findings = Object.values(CATALOG_ROOTS)
            .flatMap(catalogFiles)
            .flatMap((file) => findingsIn(file, read(file), LIMIT));

        expect(findings).toEqual([]);
    });
});
