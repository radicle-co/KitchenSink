import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it, vi } from 'vitest';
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

const pairsResult = (folder: string) => {
    mkdirSync(join(folder, 'readings', 'pairs'), { recursive: true });
    writeFileSync(join(folder, 'readings', 'pairs', 'result.json'), JSON.stringify({ kind: 'counted', marked: [] }));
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
        expect(printed).toContain('floor 90 in 100: met; floor 30 seconds for 95 in 100: met');

        await run(['pairs', folder]);
        expect(linesOf(folder, 'pairs.jsonl')).toHaveLength(IDS.length);

        mkdirSync(join(folder, 'readings', 'pairs'), { recursive: true });
        writeFileSync(
            join(folder, 'readings', 'pairs', 'result.json'),
            JSON.stringify({ kind: 'counted', counts: {}, marked: [] }),
        );
        await run(['limits', folder, '--reading', 'pairs']);

        const limits = limitsShape.parse(JSON.parse(readFileSync(join(folder, 'limits.json'), 'utf8')));

        expect(limits.measured).toBe(true);
        expect(printed).toContain('holds on this set');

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

        mkdirSync(join(folder, 'readings', 'pairs'), { recursive: true });
        writeFileSync(
            join(folder, 'readings', 'pairs', 'result.json'),
            JSON.stringify({
                kind: 'counted',
                marked: [{ recipeId: 'e001', model: NOVA_PRO.invocationId, attempt: 1 }],
            }),
        );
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
        pairsResult(folder);
        await run(['limits', folder, '--reading', 'pairs']);

        expect(printed).toContain('answers refused before the wording: facts 1');
        expect(printed).toContain('recipes with a refused honest answer: 0 of 10');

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
        writeFileSync(join(folder, 'hand.jsonl'), `${byHand(`Then ${honestStep('e001')}`)}\n`);
        await expect(run(['limits', folder, '--reading', 'pairs'])).rejects.toThrow(
            'the reading does not fit the texts: e001',
        );

        writeFileSync(join(folder, 'hand.jsonl'), `{"recipeId":"e001",${MARKER}\n`);
        await expect(run(['limits', folder, '--reading', 'pairs'])).rejects.toThrow('hand.jsonl line 1 does not read');
    });
});
