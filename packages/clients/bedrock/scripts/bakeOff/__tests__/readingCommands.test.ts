import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { runReading } from '../readingCommands.js';
import { MARKER, makeRecipe, makeSetFolder } from './makeSet.js';

const jsonLines = (rows: readonly unknown[]): string => rows.map((row) => JSON.stringify(row)).join('\n') + '\n';
const judged = (recipeId: string, over: Record<string, unknown> = {}) => ({
    recipeId,
    model: 'm1',
    attempt: 1,
    steps: [`Boil the ${MARKER} water for 9 min.`],
    verdict: 'passed',
    ...over,
});
const rowSchema = z.record(z.string(), z.unknown());
const keySchema = z.object({ items: z.array(z.object({ label: z.string(), planted: z.string().nullable() })) });
const pageSchema = z.object({ page: z.string() });
const plant = { recipeId: 'e003', model: 'm1', steps: [`Boil ${MARKER}.`], kind: 'lost', where: 'step 1' };

/** A folder with one real result in each of the two parts, one invented one, and one planted answer. */
function makeFolder(rows: readonly unknown[] = [judged('e001'), judged('e002'), judged('w001')]): string {
    const folder = makeSetFolder();

    writeFileSync(join(folder, 'judged.jsonl'), jsonLines(rows));
    writeFileSync(join(folder, 'plants-one.json'), JSON.stringify([plant]));
    writeFileSync(
        join(folder, 'names.jsonl'),
        jsonLines(
            ['e001', 'e002'].map((id) => ({
                id,
                lines: [{ line: `2 cups ${MARKER} water`, name: `${MARKER} water` }],
            })),
        ),
    );

    return folder;
}

function run(...args: string[]): string {
    const printed: string[] = [];

    runReading(args, (line) => printed.push(line));

    const text = printed.join('\n');

    expect(text).not.toContain(MARKER);

    return text;
}

const read = (path: string) =>
    readFileSync(path, 'utf8')
        .trim()
        .split('\n')
        .map((line) => rowSchema.parse(JSON.parse(line)));

/** The answers of a reader who marks the planted one by `kind`. */
function answer(folder: string, file: string, kind: string): string {
    const key = keySchema.parse(JSON.parse(readFileSync(join(folder, 'readings/one/key.json'), 'utf8')));
    const path = join(folder, file);

    writeFileSync(
        path,
        jsonLines(key.items.map(({ label, planted }) => ({ label, answer: [planted === null ? 'kept' : kind] }))),
    );

    return path;
}

describe('runReading', () => {
    it('packs the passed results of both parts with the planted one, the reader apart from the key', () => {
        const folder = makeFolder();

        expect(run('pack', folder, 'one', '--kind', 'reading', '--model', 'm1')).toBe('3 results to read');

        const pack = read(join(folder, 'readings/one/reader/pack.jsonl'));

        expect(pack).toHaveLength(3);
        expect(Object.keys(pack[0] ?? {})).toStrictEqual(['label', 'source', 'version']);
        expect(JSON.stringify(pack)).not.toMatch(/e00\d|"m1"|lost/u);
    });

    it('refuses a result of a held recipe', () => {
        const folder = makeFolder([judged('e005')]);

        expect(() => run('pack', folder, 'one', '--kind', 'reading', '--model', 'm1')).toThrow('e005 is held');
        expect(existsSync(join(folder, 'readings/one'))).toBe(false);
    });

    it('refuses a line that does not read by its number only', () => {
        const folder = makeFolder([judged('e001', { verdict: 'refused' })]);

        expect(() => run('pack', folder, 'one', '--kind', 'reading', '--model', 'm1')).toThrow(
            'judged.jsonl line 1 does not read',
        );
    });

    it('prints nothing but that a reading with a missed plant does not count, then takes one more reader', () => {
        const folder = makeFolder();

        run('pack', folder, 'one', '--kind', 'reading', '--model', 'm1');

        expect(run('score', folder, 'one', '--answers', answer(folder, 'first.jsonl', 'added'))).toBe(
            'The reading does not count.',
        );
        expect(JSON.parse(readFileSync(join(folder, 'readings/one/missed.json'), 'utf8'))).toStrictEqual([
            { recipeId: 'e003', model: 'm1', attempt: null },
        ]);
        expect(() => run('score', folder, 'one', '--answers', join(folder, 'first.jsonl'))).toThrow('same answers');
        expect(run('score', folder, 'one', '--answers', answer(folder, 'second.jsonl', 'lost'))).toBe(
            'kept: 2\nreaders: 2\nclean',
        );
    });

    it('writes the owner list once, with its digest, and builds the page from it', () => {
        const folder = makeFolder();

        expect(run('choose', folder, '--list', 'owner', '--model', 'm1')).toMatch(/^e001 e002\ndigest [0-9a-f]{64}$/u);
        expect(() => run('choose', folder, '--list', 'owner', '--model', 'm1')).toThrow('stands already');
        expect(run('page', folder, '--list', 'owner', '--model', 'm1')).toBe('owner.html holds 2 recipes');
        expect(readFileSync(join(folder, 'owner.html'), 'utf8')).toContain(MARKER);
    });

    it('takes the invented recipes into the choice and not into the owner list', () => {
        expect(run('choose', makeFolder(), '--list', 'choice', '--model', 'm1')).toContain('e001 w001');
    });

    it('deletes results, packs and page only against his answers to this page', () => {
        const folder = makeFolder();

        run('pack', folder, 'one', '--kind', 'reading', '--model', 'm1');
        run('choose', folder, '--list', 'owner', '--model', 'm1');
        run('page', folder, '--list', 'owner', '--model', 'm1');

        const answers = join(folder, 'owner-answers.json');
        const { page } = pageSchema.parse(JSON.parse(readFileSync(join(folder, 'owner.json'), 'utf8')));

        expect(() => run('delete', folder, '--owner-answers', answers)).toThrow('does not read');
        writeFileSync(answers, JSON.stringify({ page: 'another', answers: [] }));
        expect(() => run('delete', folder, '--owner-answers', answers)).toThrow('another page');
        expect(existsSync(join(folder, 'owner.html'))).toBe(true);

        writeFileSync(answers, JSON.stringify({ page, answers: [{ id: 'e001', answer: 'Fine' }, { id: 'e002' }] }));
        expect(() => run('delete', folder, '--owner-answers', answers)).toThrow('e002 has no answer in the file');
        writeFileSync(answers, JSON.stringify({ page, answers: [{ id: 'e001', answer: 'Fine' }] }));
        expect(() => run('delete', folder, '--owner-answers', answers)).toThrow('e002 has no answer in the file');
        expect(existsSync(join(folder, 'owner.html'))).toBe(true);

        writeFileSync(
            answers,
            JSON.stringify({ page, answers: ['e001', 'e002'].map((id) => ({ id, answer: 'Fine' })) }),
        );
        run('delete', folder, '--owner-answers', answers);

        for (const gone of ['owner.html', 'judged.jsonl', 'plants-one.json', 'readings/one/reader']) {
            expect(existsSync(join(folder, gone)), gone).toBe(false);
        }

        for (const kept of ['recipes.jsonl', 'cut.json', 'owner-answers.json', 'readings/one/key.json']) {
            expect(existsSync(join(folder, kept)), kept).toBe(true);
        }
    });

    it('refuses a folder inside a git work tree and an unknown command', () => {
        expect(() => run('pack', import.meta.dirname, 'one', '--kind', 'reading')).toThrow('git work tree');
        expect(() => run('tidy', makeFolder())).toThrow('choose, pack, score, page or delete');
    });

    it('packs the honest ones question for refused results, and the pairs', () => {
        const folder = makeFolder([
            judged('e001', { verdict: 'refused', why: 'wording' }),
            judged('e002', { verdict: 'refused', why: 'unreadable', steps: [] }),
        ]);

        writeFileSync(
            join(folder, 'pairs.jsonl'),
            jsonLines([{ recipeId: 'e001', model: 'hand', attempt: 1, steps: [`Boil ${MARKER}.`] }]),
        );

        expect(run('pack', folder, 'r', '--kind', 'refused', '--model', 'm1')).toBe(
            '1 refused answers could not be read and are left out\n1 results to read',
        );
        expect(run('pack', folder, 'p', '--kind', 'pairs')).toBe('1 results to read');
    });

    it('uses the marker in its invented recipes', () => {
        expect(makeRecipe('e001')['title']).toContain(MARKER);
    });

    it('takes one first reading and one second, and no third set of answers', () => {
        const folder = makeFolder();

        run('pack', folder, 'one', '--kind', 'reading', '--model', 'm1');
        run('score', folder, 'one', '--answers', answer(folder, 'first.jsonl', 'lost'));

        expect(() => run('score', folder, 'one', '--answers', answer(folder, 'again.jsonl', 'lost'))).toThrow(
            'read already',
        );
    });

    it('holds the second reader while a first mark is open', () => {
        const folder = makeFolder();

        run('pack', folder, 'one', '--kind', 'reading', '--model', 'm1');

        const marks = (file: string, kind: string): string => {
            const path = answer(folder, file, kind);

            writeFileSync(path, readFileSync(path, 'utf8').replace('["kept"]', '["added"]'));

            return path;
        };

        expect(run('score', folder, 'one', '--answers', marks('first.jsonl', 'changed'))).toContain(
            'Real results are marked too',
        );

        const second = answer(folder, 'second.jsonl', 'lost');

        expect(run('score', folder, 'one', '--answers', second)).toMatch(/open: e0\d\d m1 1\nnot clean$/u);
        expect(() => run('score', folder, 'one', '--answers', marks('third.jsonl', 'lost'))).toThrow('third');
        expect(run('score', folder, 'one', '--answers', second)).toContain('open: ');
    });

    it('refuses a page with a recipe that has no ingredient names', () => {
        const folder = makeFolder();

        writeFileSync(join(folder, 'names.jsonl'), '');
        run('choose', folder, '--list', 'owner', '--model', 'm1');

        expect(() => run('page', folder, '--list', 'owner', '--model', 'm1')).toThrow('e001 has no ingredient names');
    });

    it('marks the too close pairs by that word', () => {
        const folder = makeFolder();

        writeFileSync(
            join(folder, 'pairs.jsonl'),
            jsonLines([{ recipeId: 'e001', model: 'hand', attempt: 3, steps: [`Boil ${MARKER}.`] }]),
        );
        run('pack', folder, 'one', '--kind', 'pairs');
        writeFileSync(join(folder, 'a.jsonl'), jsonLines([{ label: 'r001', answer: ['too close'] }]));

        expect(run('score', folder, 'one', '--answers', join(folder, 'a.jsonl'))).toBe(
            'too close: 1\nmarked: e001 hand 3 too close',
        );
    });
});
