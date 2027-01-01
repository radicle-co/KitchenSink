import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { sha256Hex } from '../digest.js';
import { runReading } from '../readingCommands.js';
import { pageSchema } from '../readingFiles.js';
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
const plant = { recipeId: 'e003', model: 'm1', steps: [`Boil ${MARKER}.`], kind: 'lost', where: 'step 1' };
const copy = { ...plant, recipeId: 'e004', kind: 'too close' };
const plants = [plant, copy, { ...plant, model: 'hand', kind: 'wrong order' }];

/** A folder with one real result in each of the two parts, one invented one, and the planted answers. */
function makeFolder(rows: readonly unknown[] = [judged('e001'), judged('e002'), judged('w001')]): string {
    const folder = makeSetFolder();

    writeFileSync(join(folder, 'judged.jsonl'), jsonLines(rows));
    writeFileSync(join(folder, 'plants-one.json'), JSON.stringify(plants));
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

    // `kind` is what he calls the planted `lost` one; the other planted ones he names rightly.
    writeFileSync(
        path,
        jsonLines(
            key.items.map(({ label, planted }) => ({
                label,
                answer: [planted === 'lost' ? kind : (planted ?? 'kept')],
            })),
        ),
    );

    return path;
}

describe('runReading', () => {
    it('packs the passed results of both parts with the planted one, the reader apart from the key', () => {
        const folder = makeFolder();

        expect(run('pack', folder, 'one', '--kind', 'reading', '--model', 'm1')).toBe('5 results to read');

        const pack = read(join(folder, 'readings/one/reader/pack.jsonl'));

        expect(pack).toHaveLength(5);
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
        run('score', folder, 'one', '--answers', answer(folder, 'a.jsonl', 'lost'));
        run('choose', folder, '--list', 'owner', '--model', 'm1');
        run('page', folder, '--list', 'owner', '--model', 'm1');
        writeFileSync(join(folder, 'spend-ledger.jsonl'), '');
        writeFileSync(join(folder, 'hand.jsonl'), '');

        const answers = join(folder, 'owner-answers.json');
        const { page } = pageSchema.parse(JSON.parse(readFileSync(join(folder, 'owner.json'), 'utf8')));

        expect(() => run('delete', folder, '--owner-answers', answers)).toThrow('does not read');
        writeFileSync(answers, JSON.stringify({ page: 'another', answers: [] }));
        expect(() => run('delete', folder, '--owner-answers', answers)).toThrow('another page');
        expect(existsSync(join(folder, 'owner.html'))).toBe(true);

        writeFileSync(answers, JSON.stringify({ page, answers: [{ id: 'e001', answer: 'Fine' }, { id: 'e002' }] }));
        expect(() => run('delete', folder, '--owner-answers', answers)).toThrow('e002 has no answer in the file');
        writeFileSync(
            answers,
            JSON.stringify({
                page,
                answers: [
                    { id: 'e001', answer: 'Fine' },
                    { id: 'e002', answer: '' },
                ],
            }),
        );
        expect(() => run('delete', folder, '--owner-answers', answers)).toThrow('e002 has no answer in the file');
        expect(existsSync(join(folder, 'owner.html'))).toBe(true);

        writeFileSync(
            answers,
            JSON.stringify({ page, answers: ['e001', 'e002'].map((id) => ({ id, answer: 'Fine' })) }),
        );
        run('delete', folder, '--owner-answers', answers);

        for (const gone of ['owner.html', 'judged.jsonl', 'hand.jsonl', 'plants-one.json', 'readings/one/reader']) {
            expect(existsSync(join(folder, gone)), gone).toBe(false);
        }

        for (const kept of [
            'recipes.jsonl',
            'cut.json',
            'names.jsonl',
            'spend-ledger.jsonl',
            'list-owner.json',
            'owner-answers.json',
            'readings/one/key.json',
            'readings/one/result.json',
        ]) {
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
        const [{ label } = { label: '' }] = keySchema.parse(
            JSON.parse(readFileSync(join(folder, 'readings/one/key.json'), 'utf8')),
        ).items;

        writeFileSync(join(folder, 'a.jsonl'), jsonLines([{ label, answer: ['too close'] }]));

        expect(run('score', folder, 'one', '--answers', join(folder, 'a.jsonl'))).toBe(
            'too close: 1\nmarked: e001 hand 3 too close',
        );
    });

    it.each([
        ['no planted fault', [], 'm1', 'no planted fault'],
        ['no planted copy', [plant], 'm1', 'too close'],
        ['no planted wrong order', [plant, copy], 'm1', 'wrong order'],
        ['a model without one result', plants, 'typo', 'typo has no result'],
        ['one planted answer twice', [...plants, plant], 'm1', 'e003 m1 stands twice'],
    ])('refuses a reading with %s', (_, planted, model, message) => {
        const folder = makeFolder();

        writeFileSync(join(folder, 'plants-one.json'), JSON.stringify(planted));

        expect(() => run('pack', folder, 'one', '--kind', 'reading', '--model', model)).toThrow(message);
    });

    it('refuses one result that stands twice', () => {
        const folder = makeFolder([judged('e001'), judged('e001')]);

        expect(() => run('pack', folder, 'one', '--kind', 'reading', '--model', 'm1')).toThrow('e001 m1 stands twice');
    });

    it('refuses the answers to another pack, and a label that is none', () => {
        const folder = makeFolder();

        run('pack', folder, 'one', '--kind', 'reading', '--model', 'm1');

        const path = answer(folder, 'a.jsonl', 'lost');

        writeFileSync(path, readFileSync(path, 'utf8').replace(/"[0-9a-f]{6}-001"/u, '"000000-001"'));
        expect(() => run('score', folder, 'one', '--answers', path)).toThrow('000000-001 is unknown');

        writeFileSync(path, jsonLines([{ label: `${MARKER} soup`, answer: ['kept'] }]));
        expect(() => run('score', folder, 'one', '--answers', path)).toThrow('line 1 does not read');
    });

    it.each(['../../x', 'a/b', '..'])('refuses the reading name %s', (name) => {
        expect(() => run('pack', makeFolder(), name, '--kind', 'reading', '--model', 'm1')).toThrow(
            'name of the reading',
        );
    });

    it('takes no list but the two, and none that is empty', () => {
        const folder = makeFolder([]);

        expect(() => run('page', folder, '--list', '../x', '--model', 'm1')).toThrow('--list');
        expect(() => run('choose', folder, '--list', 'owner', '--model', 'm1')).toThrow('empty');
        expect(existsSync(join(folder, 'list-owner.json'))).toBe(false);
    });

    it('refuses a list that was changed after it was written', () => {
        const folder = makeFolder();

        run('choose', folder, '--list', 'owner', '--model', 'm1');

        const path = join(folder, 'list-owner.json');

        writeFileSync(path, readFileSync(path, 'utf8').replace('e002', 'e001'));
        expect(() => run('page', folder, '--list', 'owner', '--model', 'm1')).toThrow('digest');
    });

    it('builds the page once, since his answers belong to it', () => {
        const folder = makeFolder();

        run('choose', folder, '--list', 'owner', '--model', 'm1');
        run('page', folder, '--list', 'owner', '--model', 'm1');

        expect(() => run('page', folder, '--list', 'owner', '--model', 'm1')).toThrow('stands already');
    });

    it('does not delete when his answer file lies among what it removes', () => {
        const folder = makeFolder();

        run('pack', folder, 'one', '--kind', 'reading', '--model', 'm1');
        run('choose', folder, '--list', 'owner', '--model', 'm1');
        run('page', folder, '--list', 'owner', '--model', 'm1');

        const { page } = pageSchema.parse(JSON.parse(readFileSync(join(folder, 'owner.json'), 'utf8')));
        const path = join(folder, 'readings/one/reader/answers.json');

        writeFileSync(path, JSON.stringify({ page, answers: ['e001', 'e002'].map((id) => ({ id, answer: 'Fine' })) }));

        expect(() => run('delete', folder, '--owner-answers', path)).toThrow('lies among what is removed');
        expect(existsSync(join(folder, 'owner.html'))).toBe(true);
    });

    it('looks at the step difference both ways, the nearness and the facts for the owner list, in English only', () => {
        const ids = Array.from({ length: 16 }, (_, index) => `e${String(index + 1).padStart(3, '0')}`);
        const step = `Stir the ${MARKER}.`;
        const sources: Record<string, Record<string, unknown>> = {
            e012: { language: 'de', steps: ['9 min, 8 min, 7 min.'] },
            e013: { steps: [step, step, step, step, step] },
            e014: { steps: ['Bake 9 min.'] },
            e016: { steps: [step, step, step] },
        };
        const versions: Record<string, Record<string, unknown>> = {
            e013: { steps: [step, step, step, step, step] },
            e015: { nearness: 0.9 },
        };
        const folder = makeSetFolder({
            recipes: ids.map((id) => makeRecipe(id, sources[id])),
            cut: { choosing: ids, judging: [], planting: [], reserve: [], held: [] },
        });

        writeFileSync(join(folder, 'judged.jsonl'), jsonLines(ids.map((id) => judged(id, versions[id]))));

        // The version of e016 lost two steps, e015 is nearest to the limit, and e014 has the one fact.
        expect(run('choose', folder, '--list', 'owner', '--model', 'm1').split('\n')[0]).toBe(
            'e016 e001 e002 e003 e004 e005 e006 e015 e007 e008 e009 e010 e011 e014 e013',
        );
    });

    it('takes only recipes that every named model wrote', () => {
        const folder = makeFolder([judged('e001'), judged('e002'), judged('e002', { model: 'm2' })]);

        expect(run('choose', folder, '--list', 'owner', '--model', 'm1', '--model', 'm2')).toMatch(/^e002\n/u);
    });

    it('packs no refused result and no other model, and with a list only what it names', () => {
        const folder = makeFolder([
            judged('e001'),
            judged('e001', { attempt: 2, verdict: 'refused', why: 'facts' }),
            judged('e001', { model: 'm2' }),
            judged('e002'),
            judged('w001'),
        ]);

        writeFileSync(join(folder, 'plants-two.json'), JSON.stringify(plants));
        run('choose', folder, '--list', 'choice', '--model', 'm1');

        // Each pack holds the planted ones too.
        expect(run('pack', folder, 'one', '--kind', 'reading', '--model', 'm1')).toBe('5 results to read');
        expect(run('pack', folder, 'two', '--kind', 'reading', '--model', 'm1', '--list', 'choice')).toBe(
            '5 results to read',
        );

        const listed = readFileSync(join(folder, 'readings/two/key.json'), 'utf8');

        expect(listed).toContain('w001');
        expect(listed).not.toContain('e002');
    });

    it.each([
        ['none', /\nclean$/u],
        ['fault', /\nfault: e00\d m1 1 added\nfault: e00\d m1 1 added\nnot clean$/u],
    ])('ends a second reading once each first mark is settled as %s', (verdict, told) => {
        const folder = makeFolder();

        run('pack', folder, 'one', '--kind', 'reading', '--model', 'm1');

        const first = answer(folder, 'first.jsonl', 'changed');

        writeFileSync(first, readFileSync(first, 'utf8').replaceAll('["kept"]', '["added"]'));
        run('score', folder, 'one', '--answers', first);

        const second = answer(folder, 'second.jsonl', 'lost');
        const settled = join(folder, 'settled.json');
        const entry = { model: 'm1', attempt: 1, verdict, reason: 'read again' };

        writeFileSync(settled, JSON.stringify(['e001', 'e002'].map((recipeId) => ({ recipeId, ...entry }))));

        expect(run('score', folder, 'one', '--answers', second, '--settled', settled)).toMatch(told);
        expect(() => run('score', folder, 'one', '--answers', second)).toThrow('read already');
    });

    it('ends the reading when the second reader misses a planted fault too', () => {
        const folder = makeFolder();

        run('pack', folder, 'one', '--kind', 'reading', '--model', 'm1');
        run('score', folder, 'one', '--answers', answer(folder, 'first.jsonl', 'added'));

        expect(run('score', folder, 'one', '--answers', answer(folder, 'second.jsonl', 'changed'))).toContain(
            'The second reader missed one too',
        );
        expect(() => run('score', folder, 'one', '--answers', answer(folder, 'third.jsonl', 'lost'))).toThrow(
            'read already',
        );
    });

    it('refuses a held recipe in the refused results, the pairs and the page', () => {
        const folder = makeFolder([judged('e005', { verdict: 'refused', why: 'facts' })]);

        writeFileSync(
            join(folder, 'pairs.jsonl'),
            jsonLines([{ recipeId: 'e005', model: 'hand', attempt: 1, steps: ['a'] }]),
        );
        writeFileSync(join(folder, 'list-owner.json'), JSON.stringify({ ids: ['e005'], digest: sha256Hex('e005') }));

        expect(() => run('pack', folder, 'r', '--kind', 'refused', '--model', 'm1')).toThrow('e005 is held');
        expect(() => run('pack', folder, 'p', '--kind', 'pairs')).toThrow('e005 is held');
        expect(() => run('page', folder, '--list', 'owner', '--model', 'm1')).toThrow('e005 is held');
    });
});

/** Six controls, each on a recipe of its own, none of them in the choice. */
const controls = ['e002', 'e003', 'e004', 'e006', 'e007', 'e008'].map((recipeId, index) => ({
    recipeId,
    model: 'hand',
    steps: [`Boil ${MARKER}.`],
    kind: index < 3 ? 'harder' : 'reworded',
    where: 'step 1',
}));
const comparisonKeySchema = z.object({
    items: z.array(z.object({ label: z.string(), planted: z.string().nullable(), ours: z.enum(['A', 'B']) })),
});

/** A folder with the controls of a comparison and the choice list. */
function makeComparisonFolder(planted: readonly unknown[] = controls): string {
    const folder = makeSetFolder({
        recipes: Array.from({ length: 8 }, (_, index) => makeRecipe(`e00${String(index + 1)}`)),
        cut: {
            choosing: ['e001'],
            judging: ['e002'],
            planting: ['e003', 'e006', 'e007', 'e008'],
            reserve: ['e004'],
            held: ['e005'],
        },
    });
    const rows = [judged('e001'), judged('w001'), judged('w001', { model: 'm2' })];

    writeFileSync(join(folder, 'judged.jsonl'), jsonLines(rows));
    writeFileSync(join(folder, 'plants-one.json'), JSON.stringify(planted));
    run('choose', folder, '--list', 'choice', '--model', 'm1');

    return folder;
}

const compare = (folder: string, ...more: string[]) =>
    run('pack', folder, 'one', '--kind', 'compare', '--list', 'choice', '--model', 'm1', ...more);

/** A reader who finds each harder control harder, unless he misses them, and everything else the same. */
function compared(folder: string, file: string, missed = false): string {
    const { items } = comparisonKeySchema.parse(
        JSON.parse(readFileSync(join(folder, 'readings/one/key.json'), 'utf8')),
    );
    const path = join(folder, file);

    writeFileSync(
        path,
        jsonLines(
            items.map(({ label, planted, ours }) => {
                const theirs = ours === 'A' ? 'B' : 'A';

                return { label, answer: [planted === 'harder' && !missed ? `${theirs} easier` : 'same'] };
            }),
        ),
    );

    return path;
}

describe('runReading, the comparison with the source', () => {
    it('packs two lists of steps under no name that tells which is ours', () => {
        const folder = makeComparisonFolder();

        expect(compare(folder)).toBe('8 results to read');

        const pack = read(join(folder, 'readings/one/reader/pack.jsonl'));

        expect(Object.keys(pack[0] ?? {})).toStrictEqual(['label', 'title', 'ingredients', 'A', 'B']);
        expect(JSON.stringify(pack)).not.toMatch(/e00\d|"m1"|harder|reworded|source|version/u);
    });

    it('scores one reading once, in numbers and ids only', () => {
        const folder = makeComparisonFolder();

        compare(folder);

        expect(run('score', folder, 'one', '--answers', compared(folder, 'a.jsonl'))).toBe(
            'easier: 0\nsame: 2\nharder: 0\nno conclusion',
        );
        expect(() => run('score', folder, 'one', '--answers', compared(folder, 'b.jsonl', true))).toThrow(
            'read already',
        );
    });

    it('takes one more reader after a missed control, not the same answers', () => {
        const folder = makeComparisonFolder();

        compare(folder);

        const first = compared(folder, 'first.jsonl', true);

        expect(run('score', folder, 'one', '--answers', first)).toBe('The reading does not count.');
        expect(() => run('score', folder, 'one', '--answers', first)).toThrow('same answers');

        const second = compared(folder, 'second.jsonl');
        const numbers = 'easier: 0\nsame: 2\nharder: 0\nno conclusion';

        expect(run('score', folder, 'one', '--answers', second)).toBe(numbers);
        // Without the result, only the first reading still says that a second reader has answered.
        rmSync(join(folder, 'readings/one/result.json'));

        const third = compared(folder, 'third.jsonl');

        writeFileSync(third, readFileSync(third, 'utf8').trim().split('\n').reverse().join('\n') + '\n');
        expect(() => run('score', folder, 'one', '--answers', third)).toThrow('no third one');
        expect(run('score', folder, 'one', '--answers', second)).toBe(numbers);
    });

    it('ends without a number when the second reader misses a control too', () => {
        const folder = makeComparisonFolder();

        compare(folder);
        run('score', folder, 'one', '--answers', compared(folder, 'first.jsonl', true));

        const second = compared(folder, 'second.jsonl', true);

        writeFileSync(second, readFileSync(second, 'utf8').split('\n').reverse().join('\n'));

        expect(run('score', folder, 'one', '--answers', second)).toBe(
            'The reading does not count. The second reader missed one too: tell the product owner.',
        );
        expect(() => run('score', folder, 'one', '--answers', compared(folder, 'third.jsonl'))).toThrow('read already');
    });

    it.each([
        ['two harder controls', controls.slice(1)],
        ['four harder controls', [...controls, { ...controls.at(0), model: 'another' }]],
        ['a fault kind', [...controls, { ...plant, model: 'fault' }]],
    ])('refuses a comparison with %s', (_, planted) => {
        expect(() => compare(makeComparisonFolder(planted))).toThrow('planted ones of each kind');
    });

    it('refuses two models, and another list than the choice', () => {
        const folder = makeComparisonFolder();

        expect(() => compare(folder, '--model', 'm2')).toThrow('one model');
        expect(() => run('pack', folder, 'one', '--kind', 'compare', '--model', 'm1')).toThrow('--list choice');
    });

    it('refuses the controls of a comparison in a reading of faults', () => {
        const folder = makeFolder();

        writeFileSync(join(folder, 'plants-one.json'), JSON.stringify([...plants, controls.at(0)]));

        expect(() => run('pack', folder, 'one', '--kind', 'reading', '--model', 'm1')).toThrow(
            'harder belongs to a comparison',
        );
    });
});
