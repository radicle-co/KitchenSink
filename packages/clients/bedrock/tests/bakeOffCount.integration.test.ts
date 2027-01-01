import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { MARKER, makeRecipe, makeSetFolder } from '../scripts/bakeOff/__tests__/makeSet.js';
import { NOVA_PRO } from '../scripts/bakeOff/__fixtures__/makePaidRequest.js';
import { runWriting } from '../scripts/bakeOff/writingCommands.js';
import { createBedrockTransport, type ConverseTransport } from '../src/BedrockConverseClient.js';
import { converseResponseWith } from '../src/__fixtures__/converseResponse.js';

const IDS = Array.from({ length: 10 }, (_, index) => `e${String(index + 1).padStart(3, '0')}`);
const NAME = `${MARKER} water`;

const minutesOf = (id: string) => String(Number(id.slice(1)) + 10);
const sourceStep = (id: string) =>
    `Pour 2 cups ${NAME} into the biggest pot we own and set it on the stove and bring it to a hard rolling boil for ${minutesOf(id)} minutes.`;
const honestStep = (id: string) => `Heat 2 cups ${NAME} until bubbling, ${minutesOf(id)} minutes.`;

const send = vi.fn<ConverseTransport>((input) => {
    const minutes = /for (\d+) minutes/.exec(input.messages?.at(0)?.content?.at(0)?.text ?? '')?.at(1);
    const id = IDS.find((candidate) => minutesOf(candidate) === minutes);
    const text = id === undefined ? 'Boil 2 cups water, 10 minutes.' : honestStep(id);

    return Promise.resolve(converseResponseWith(JSON.stringify({ steps: [{ text, covers: [0] }] })));
});

const printed: string[] = [];

beforeEach(() => {
    printed.length = 0;
    send.mockReset();
});

/** The files that a reading of the pairs leaves: what its reader got, and what that reader marked. */
const pairsResult = (folder: string, marked: readonly unknown[] = []) => {
    const items = linesOf(folder, 'pairs.jsonl').map((line, index) => {
        const { recipeId, model, attempt } = pairShape.parse(JSON.parse(line));

        return { label: `abcdef-${String(index).padStart(3, '0')}`, recipeId, model, attempt, planted: null };
    });
    const target = join(folder, 'readings', 'pairs');

    mkdirSync(target, { recursive: true });
    writeFileSync(join(target, 'key.json'), JSON.stringify({ kind: 'pairs', items }));
    writeFileSync(join(target, 'result.json'), JSON.stringify({ kind: 'counted', marked }));
};

const writeChoosing = (folder: string) =>
    run(['write', folder, ...money, '--model', NOVA_PRO.invocationId, '--part', 'choosing']);
const probeNova = (folder: string) =>
    run(['probe', folder, ...money, '--new-ledger', '--already-spent', '0', '--model', NOVA_PRO.invocationId]);

const run = (argv: readonly string[]) =>
    runWriting(
        argv,
        (line) => printed.push(line),
        { AWS_PROFILE: 'kitchensink-agent-bedrock' },
        (config) => ({ ...createBedrockTransport(config), send }),
    );

const money = ['--limit-dollars', '18', '--logging-checked', '2026-12-31'];

function makeFolder(judging: readonly string[] = []): string {
    const recipes = [...IDS, ...judging].map((id) =>
        makeRecipe(id, { steps: [sourceStep(id)], ingredients: [`2 cups ${NAME}`], tags: ['soup'] }),
    );

    return makeSetFolder({
        recipes,
        written: [],
        cut: { choosing: IDS, judging, planting: [], reserve: [], held: [] },
    });
}

const linesOf = (folder: string, file: string) =>
    readFileSync(join(folder, file), 'utf8')
        .split('\n')
        .filter((line) => line !== '');

const pairShape = z.object({ recipeId: z.string(), model: z.string(), attempt: z.number() });
const ratioShape = z.object({ characters: z.object({ most: z.number() }) });
const limitsShape = z.object({ measured: z.boolean(), size: z.number(), whole: z.number(), step: z.number() });

describe('the writing half, from the names to the limits', () => {
    it('names, writes, counts, picks pairs and sets the limits, and never prints a text', async () => {
        const folder = makeFolder();

        await run(['names', folder]);
        await run([
            'probe',
            folder,
            ...money,
            '--new-ledger',
            '--already-spent',
            '0',
            '--model',
            NOVA_PRO.invocationId,
        ]);
        await run(['write', folder, ...money, '--model', NOVA_PRO.invocationId, '--part', 'choosing']);
        await run(['count', folder]);

        expect(linesOf(folder, 'judged.jsonl')).toHaveLength(IDS.length);
        expect(printed).toContain('shown within 1, 2, 3 attempts of 10: 10, 10, 10');
        expect(printed).toContain('tag soup: 10 of 10 shown');
        expect(printed).toContain('refused only for a name too often, at most: 0 of 10 readable');
        expect(printed).toContain('floor 90 in 100: met; floor 30 seconds for 95 in 100: met');

        await run(['pairs', folder]);
        expect(linesOf(folder, 'pairs.jsonl')).toHaveLength(IDS.length);

        pairsResult(folder);
        await run(['limits', folder, '--reading', 'pairs']);

        const limits = limitsShape.parse(JSON.parse(readFileSync(join(folder, 'limits.json'), 'utf8')));

        expect(limits.measured).toBe(true);
        expect(printed).toContain(
            'en: honest refused 0 of 10; recipes with a refused answer: 0 of 10; holds on this set',
        );

        writeFileSync(
            join(folder, 'plants-choice.json'),
            JSON.stringify(
                [honestStep('e001'), sourceStep('e002')].map((step, index) => ({
                    recipeId: IDS.at(index),
                    model: 'm1',
                    steps: [step],
                    kind: 'lost',
                    where: 'step 1',
                })),
            ),
        );
        await run(['plants', folder, '--reading', 'choice']);

        expect(printed.slice(-2)).toEqual(['e001 m1: passes', 'e002 m1: refused, wording']);
        expect(printed.join('\n')).not.toContain(MARKER);
    });

    it('leaves the reader’s not honest pair out of the count, and never overwrites the names', async () => {
        const folder = makeFolder();

        await run(['names', folder]);
        await expect(run(['names', folder])).rejects.toThrow(/may hold repairs/);
        await run([
            'probe',
            folder,
            ...money,
            '--new-ledger',
            '--already-spent',
            '0',
            '--model',
            NOVA_PRO.invocationId,
        ]);
        await run(['write', folder, ...money, '--model', NOVA_PRO.invocationId, '--part', 'choosing']);
        await run(['pairs', folder]);

        pairsResult(folder, [{ recipeId: 'e001', model: NOVA_PRO.invocationId, attempt: 1 }]);
        await run(['limits', folder, '--reading', 'pairs']);

        expect(printed).toContain('left out, not honest: 1');
    });

    it('names its commands when it gets none', async () => {
        await expect(run(['nothing'])).rejects.toThrow(/names, probe, write/);
    });

    it('calls a model that refuses the service tier without it, then and at every later start', async () => {
        const folder = makeFolder();
        const honest = send.getMockImplementation() ?? expect.fail('no fake');

        send.mockImplementation((input) =>
            input.serviceTier === undefined
                ? honest(input)
                : Promise.reject(Object.assign(new Error('boom'), { name: 'ValidationException' })),
        );
        await run(['names', folder]);
        await probeNova(folder);
        await writeChoosing(folder);
        send.mockClear();
        await writeChoosing(folder);
        await run(['count', folder]);

        expect(printed).toContain(`${NOVA_PRO.invocationId}: usable, without the service tier`);
        expect(send).not.toHaveBeenCalled();
        expect(printed).toContain('shown within 1, 2, 3 attempts of 10: 10, 10, 10');
        send.mockImplementation(honest);
    });

    it('asks a next attempt for five shared words only, and counts what stricter limits leave open as missing', async () => {
        const folder = makeFolder();

        await run(['names', folder]);
        writeFileSync(join(folder, 'limits.json'), JSON.stringify({ measured: true, size: 3, whole: 0, step: 0 }));
        await probeNova(folder);
        send.mockClear();
        await writeChoosing(folder);
        await run(['count', folder]);

        expect(send).toHaveBeenCalledTimes(IDS.length);
        expect(printed).toContain(`missing an attempt: ${IDS.join(' ')}`);
    });

    it('refuses a text by hand for a recipe of the judging part, and counts what was refused before', async () => {
        const folder = makeFolder(['e011']);

        await run(['names', folder]);
        await probeNova(folder);
        const honest = send.getMockImplementation() ?? expect.fail('no fake');
        let calls = 0;

        send.mockImplementation((input) => {
            calls += 1;

            return calls === 1
                ? Promise.resolve(
                      converseResponseWith(JSON.stringify({ steps: [{ text: 'Wait a while.', covers: [0] }] })),
                  )
                : honest(input);
        });
        await writeChoosing(folder);
        send.mockImplementation(honest);
        await run(['pairs', folder]);
        pairsResult(folder);
        await run(['limits', folder, '--reading', 'pairs']);

        expect(printed).toContain('answers refused before the wording: facts 1');
        expect(printed).toContain(
            'en: honest refused 0 of 10; recipes with a refused answer: 0 of 10; holds on this set',
        );

        writeFileSync(
            join(folder, 'hand.jsonl'),
            `${JSON.stringify({ recipeId: 'e011', kind: 'honest', steps: ['Boil.'] })}\n`,
        );
        await expect(run(['limits', folder, '--reading', 'pairs'])).rejects.toThrow(/e011 is not in the choosing part/);
    });

    it('refuses a reading of texts that moved since, and a broken line by hand without its text', async () => {
        const folder = makeFolder();
        const byHand = (step: string) => JSON.stringify({ recipeId: 'e001', kind: 'honest', steps: [step] });

        await run(['names', folder]);
        await probeNova(folder);
        await writeChoosing(folder);
        writeFileSync(join(folder, 'hand.jsonl'), `${byHand(honestStep('e001'))}\n`);
        await run(['pairs', folder]);
        pairsResult(folder);
        const another = byHand('Then ' + honestStep('e001'));

        writeFileSync(join(folder, 'hand.jsonl'), `${another}\n`);
        await expect(run(['limits', folder, '--reading', 'pairs'])).rejects.toThrow(/does not fit the pairs/);

        writeFileSync(join(folder, 'hand.jsonl'), `{"recipeId":"e001",${MARKER}\n`);
        await expect(run(['limits', folder, '--reading', 'pairs'])).rejects.toThrow('hand.jsonl line 1 does not read');
    });

    it('writes the interim limits over measured ones when nothing holds, and the judging part stays shut', async () => {
        const folder = makeFolder(['e011']);
        const copied = { recipeId: 'e001', kind: 'honest', steps: [sourceStep('e001')] };
        const measured = { measured: true, size: 5, whole: 0, step: 0 };

        await run(['names', folder]);
        await probeNova(folder);
        await writeChoosing(folder);
        writeFileSync(join(folder, 'limits.json'), JSON.stringify(measured));
        writeFileSync(join(folder, 'hand.jsonl'), `${JSON.stringify(copied)}\n`);
        await run(['pairs', folder]);
        pairsResult(folder);
        await run(['limits', folder, '--reading', 'pairs']);

        expect(limitsShape.parse(JSON.parse(readFileSync(join(folder, 'limits.json'), 'utf8'))).measured).toBe(false);
        await expect(
            run(['write', folder, ...money, '--model', NOVA_PRO.invocationId, '--part', 'judging']),
        ).rejects.toThrow(/stays closed/);

        pairsResult(folder, [{ recipeId: 'e001', model: 'hand', attempt: 1 }]);
        await run(['limits', folder, '--reading', 'pairs']);
        expect(limitsShape.parse(JSON.parse(readFileSync(join(folder, 'limits.json'), 'utf8'))).measured).toBe(true);
    });

    it('calls a count of the judging part under other limits not independent', async () => {
        const folder = makeFolder(['e011']);
        const limits = (whole: number) => JSON.stringify({ measured: true, size: 5, whole, step: whole });
        const judging = ['write', folder, ...money, '--model', NOVA_PRO.invocationId, '--part', 'judging'];
        const heading = `${NOVA_PRO.invocationId}, judging`;

        await run(['names', folder]);
        await probeNova(folder);
        writeFileSync(join(folder, 'limits.json'), limits(0));
        await run(judging);
        await run(['count', folder]);
        expect(printed).toContain(heading);

        writeFileSync(join(folder, 'limits.json'), limits(0.5));
        await run(['count', folder]);
        expect(printed).toContain(`${heading}, not independent`);

        printed.length = 0;
        await run([...judging, '--second-judgement']);
        await run(['count', folder]);
        expect(printed).toContain(`${heading}, not independent`);
    });

    it('refuses a cut that moved an id after a paid run, in every command', async () => {
        const folder = makeFolder(['e011']);
        const cutFile = join(folder, 'cut.json');

        await run(['names', folder]);
        await probeNova(folder);
        await writeChoosing(folder);

        const cut = z.looseObject({ choosing: z.array(z.string()) }).parse(JSON.parse(readFileSync(cutFile, 'utf8')));

        writeFileSync(cutFile, JSON.stringify({ ...cut, choosing: [...cut.choosing, 'e011'], judging: [] }));

        for (const command of [['count'], ['pairs'], ['names'], ['plants', '--reading', 'choice']]) {
            const [verb = '', ...options] = command;

            await expect(run([verb, folder, ...options])).rejects.toThrow(/e011/);
        }

        await expect(writeChoosing(folder)).rejects.toThrow(/e011/);
    });

    it('goes on after a timeout of a test call, and writes no line for a call that ended the run', async () => {
        const folder = makeFolder();
        const broke = (target: string) =>
            run(['probe', target, ...money, '--limit-dollars', '0.000001', '--model', NOVA_PRO.invocationId]);

        send.mockImplementationOnce(() => Promise.reject(Object.assign(new Error('slow'), { name: 'TimeoutError' })));
        await probeNova(folder);
        expect(printed).toContain(`${NOVA_PRO.invocationId}: usable`);
        expect(send).toHaveBeenCalledTimes(2);

        const other = makeFolder();

        await run([
            'probe',
            other,
            ...money,
            '--new-ledger',
            '--already-spent',
            '18',
            '--model',
            NOVA_PRO.invocationId,
        ]);
        await broke(other);
        expect(printed).toContain(`${NOVA_PRO.invocationId}: not tested, money`);
        expect(() => readFileSync(join(other, 'probes.jsonl'))).toThrow();
    });

    it('pays only for the recipes that a stricter limit left open, and nothing over the money', async () => {
        const folder = makeFolder();
        const write = ['write', folder, ...money, '--model', NOVA_PRO.invocationId, '--part', 'choosing'];

        await run(['names', folder]);
        await probeNova(folder);
        await writeChoosing(folder);
        writeFileSync(join(folder, 'limits.json'), JSON.stringify({ measured: true, size: 3, whole: 0, step: 0 }));
        await run(['count', folder]);
        expect(printed).toContain(`missing an attempt: ${IDS.join(' ')}`);

        send.mockClear();
        await expect(run([...write, '--with-limits', '--limit-dollars', '0.000001'])).rejects.toThrow(
            /do not stay under/,
        );
        expect(send).not.toHaveBeenCalled();

        await run([...write, '--with-limits', '--id', 'e001']);
        expect(send).toHaveBeenCalledTimes(2);
    });

    it('lets four errors in a row pass, an answer, and four more, and names a half line by its number', async () => {
        const folder = makeFolder();
        const honest = send.getMockImplementation() ?? expect.fail('no fake');
        let calls = 0;

        await run(['names', folder]);
        await probeNova(folder);
        send.mockImplementation((input) => {
            calls += 1;

            return calls % 5 === 0 ? honest(input) : Promise.reject(new Error('lost'));
        });
        await writeChoosing(folder);
        send.mockImplementation(honest);
        expect(printed.filter((line) => line.startsWith('stopped'))).toEqual([]);

        appendFileSync(join(folder, 'answers.jsonl'), '{"model":');
        await writeChoosing(folder);
        await run(['count', folder]);
        const line = `answer lines that do not read: ${String(linesOf(folder, 'answers.jsonl').indexOf('{"model":') + 1)}`;

        expect(printed.filter((entry) => entry === line)).toHaveLength(2);
    });

    it('counts the names repaired by hand', async () => {
        const folder = makeFolder();
        const names = join(folder, 'names.jsonl');

        await run(['names', folder]);
        writeFileSync(
            names,
            readFileSync(names, 'utf8').replace(`"line":"2 cups ${NAME}"`, `"repaired":true,"line":"2 cups ${NAME}"`),
        );
        await probeNova(folder);
        await run(['count', folder]);
        expect(printed).toContain('ingredient names repaired by hand: 1');
    });

    it('asks once when the limits given pass an answer that shares five words', async () => {
        const folder = makeFolder();
        const honest = send.getMockImplementation() ?? expect.fail('no fake');

        await run(['names', folder]);
        await probeNova(folder);
        writeFileSync(join(folder, 'limits.json'), JSON.stringify({ measured: true, size: 5, whole: 0.5, step: 0.5 }));
        send.mockReset();
        send.mockImplementation(() =>
            Promise.resolve(
                converseResponseWith(
                    JSON.stringify({
                        steps: [{ text: `Set it on the stove, heat 2 cups ${NAME}, 11 minutes.`, covers: [0] }],
                    }),
                ),
            ),
        );
        await run([
            'write',
            folder,
            ...money,
            '--model',
            NOVA_PRO.invocationId,
            '--part',
            'choosing',
            '--id',
            'e001',
            '--with-limits',
        ]);
        expect(send).toHaveBeenCalledTimes(1);
        send.mockImplementation(honest);
    });

    it('keeps the last cut: an id that a later cut released cannot move on', async () => {
        const folder = makeFolder();
        const cutFile = join(folder, 'cut.json');
        const cut = z.looseObject({}).parse(JSON.parse(readFileSync(cutFile, 'utf8')));

        const write = (groups: Record<string, string[]>) => {
            writeFileSync(cutFile, JSON.stringify({ ...cut, choosing: IDS.slice(0, 9), ...groups }));
        };

        write({ held: ['e010'] });
        await run(['names', folder]);
        await probeNova(folder);
        await writeChoosing(folder);
        write({ held: [], planting: ['e010'] });
        await run(['names', makeFolder()]);
        await writeChoosing(folder);
        write({ held: [], planting: [], judging: ['e010'] });
        await expect(run(['count', folder])).rejects.toThrow(/moved e010/);
    });

    it('takes no reading of results for one of pairs, and no length from an answer nobody read', async () => {
        const folder = makeFolder();
        const long = { recipeId: 'e001', kind: 'honest', steps: ['Nothing shared here at all. '.repeat(20)] };

        await run(['names', folder]);
        await probeNova(folder);
        await writeChoosing(folder);
        writeFileSync(join(folder, 'hand.jsonl'), `${JSON.stringify(long)}\n`);
        await run(['pairs', folder]);
        pairsResult(folder);
        await run(['limits', folder, '--reading', 'pairs']);

        const limits = ratioShape.parse(JSON.parse(readFileSync(join(folder, 'limits.json'), 'utf8')));

        expect(limits.characters.most).toBeLessThan(2);

        writeFileSync(join(folder, 'readings', 'pairs', 'key.json'), JSON.stringify({ kind: 'reading', items: [] }));
        await expect(run(['limits', folder, '--reading', 'pairs'])).rejects.toThrow(/not a reading of pairs/);
    });

    it('takes no old key for pairs that were picked again', async () => {
        const folder = makeFolder();
        const byHand = { recipeId: 'e001', kind: 'honest', steps: [sourceStep('e001')] };

        await run(['names', folder]);
        await probeNova(folder);
        await writeChoosing(folder);
        await run(['pairs', folder]);
        pairsResult(folder);
        writeFileSync(join(folder, 'hand.jsonl'), `${JSON.stringify(byHand)}\n`);
        await run(['pairs', folder]);

        await expect(run(['limits', folder, '--reading', 'pairs'])).rejects.toThrow(/does not fit the pairs/);
    });
});
