import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { sha256Hex } from '../digest.js';
import { loadSet, readNames, recipesFor, type SetPart } from '../evaluationSet.js';
import { MARKER, makeRecipe, makeSetFolder } from './makeSet.js';

const PARTS: readonly SetPart[] = ['choosing', 'judging', 'planting', 'reserve', 'written'];
const idsOf = (recipes: readonly { id: string }[]) => recipes.map((recipe) => recipe.id);

/** The message of what `run` throws. */
function refusalOf(run: () => unknown): string {
    try {
        run();
    } catch (error) {
        return String(error);
    }

    throw new Error('nothing was refused');
}

describe('loadSet', () => {
    it('starts with a held group and the small cut, and keeps no held recipe', () => {
        const set = loadSet(makeSetFolder());

        expect(PARTS.map((part) => idsOf(recipesFor(set, part)))).toEqual([
            ['e001'],
            ['e002'],
            ['e003'],
            ['e004'],
            ['w001'],
        ]);
        expect(JSON.stringify([...set.parts.values()])).not.toContain('e005');
    });

    it('leaves a written recipe without steps out, and takes servings and times', () => {
        const set = loadSet(
            makeSetFolder({
                written: [makeRecipe('w001', { servings: '4', times: '1 h' }), makeRecipe('w002', { steps: [] })],
            }),
        );

        expect(idsOf(recipesFor(set, 'written'))).toEqual(['w001']);
    });

    it.each(PARTS)('refuses a held id asked of the %s part, before it gives any recipe', (part) => {
        const set = loadSet(makeSetFolder());

        expect(() => recipesFor(set, part, ['e005'])).toThrow(/held/);
    });

    it('refuses an id that is not in the part asked', () => {
        const set = loadSet(makeSetFolder());

        expect(() => recipesFor(set, 'judging', ['e001'])).toThrow(/e001/);
        expect(idsOf(recipesFor(set, 'judging', ['e002']))).toEqual(['e002']);
    });

    it.each([
        { name: 'an id in two groups', cut: { judging: ['e002', 'e001'] }, message: /e001/ },
        { name: 'an id in no group', cut: { reserve: [] }, message: /e004/ },
        { name: 'an id that the set does not have', cut: { reserve: ['e004', 'e999'] }, message: /e999/ },
        { name: 'a written id in a group', cut: { reserve: ['e004', 'w001'] }, message: /w001/ },
        { name: 'another digest of the set', cut: { setDigest: 'abc' }, message: /digest/ },
        { name: 'a group that is missing', cut: { held: undefined }, message: /cut\.json/ },
    ])('refuses a cut with $name', ({ cut, message }) => {
        expect(() => loadSet(makeSetFolder({ cut }))).toThrow(message);
    });

    it('refuses the same id twice', () => {
        const recipes = ['e001', 'e001'].map((id) => makeRecipe(id));

        expect(() => loadSet(makeSetFolder({ recipes }))).toThrow(/e001/);
    });

    it.each([
        { name: 'is not JSON', bad: `{"id":"e002","title":"${MARKER}` },
        { name: 'has a field that nobody knows', bad: makeRecipe('e002', { [MARKER]: 'x' }) },
        { name: 'has no step', bad: makeRecipe('e002', { steps: [] }) },
    ])('names a line that $name by its number only', ({ bad }) => {
        const message = refusalOf(() => loadSet(makeSetFolder({ recipes: [makeRecipe('e001'), bad] })));

        expect(message).toContain('recipes.jsonl line 2');
        expect(message).not.toContain(MARKER);
    });

    it('records the digest of each file', () => {
        const folder = makeSetFolder();
        const hashed = (file: string) => sha256Hex(readFileSync(join(folder, file)));

        expect(loadSet(folder).digests).toEqual({
            set: hashed('recipes.jsonl'),
            written: hashed('written.jsonl'),
            cut: hashed('cut.json'),
        });
    });
});

describe('readNames', () => {
    const withNames = (...rows: unknown[]) => {
        const folder = makeSetFolder();

        writeFileSync(join(folder, 'names.jsonl'), rows.map((row) => JSON.stringify(row)).join('\n'));

        return { folder, set: loadSet(folder) };
    };

    const entry = (id: string, line: Record<string, unknown>) => ({ id, lines: [{ line: '2 cups water', ...line }] });

    it('reads the names, a repaired one and a line that has none', () => {
        const { folder, set } = withNames(
            entry('e001', { name: 'water', repaired: true }),
            entry('e002', { name: null, hasNone: true }),
        );

        const names = readNames(folder, set);

        expect([...names.byId.keys()]).toEqual(['e001', 'e002']);
        expect(names.digest).toBe(sha256Hex(readFileSync(join(folder, 'names.jsonl'))));
    });

    it.each([
        { name: 'neither a name nor the mark', line: { name: null } },
        { name: 'both a name and the mark', line: { name: 'water', hasNone: true } },
    ])('refuses a line with $name', ({ line }) => {
        const { folder, set } = withNames(entry('e001', line));

        expect(() => readNames(folder, set)).toThrow('names.jsonl line 1');
    });

    it('refuses one id twice', () => {
        const { folder, set } = withNames(entry('e001', { name: 'water' }), entry('e001', { name: 'salt' }));

        expect(() => readNames(folder, set)).toThrow(/e001 stands twice/);
    });

    it('refuses names for a held recipe', () => {
        const { folder, set } = withNames(entry('e005', { name: 'water' }));

        expect(() => readNames(folder, set)).toThrow(/e005.*held/);
    });
});
