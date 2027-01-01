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

const run = (argv: readonly string[]) =>
    runWriting(
        argv,
        (line) => printed.push(line),
        { AWS_PROFILE: 'kitchensink-agent-bedrock' },
        (config) => ({ ...createBedrockTransport(config), send }),
    );

const money = ['--limit-dollars', '18', '--logging-checked', '2026-12-31'];

function makeFolder(): string {
    const recipes = IDS.map((id) =>
        makeRecipe(id, { steps: [sourceStep(id)], ingredients: [`2 cups ${NAME}`], tags: ['soup'] }),
    );

    return makeSetFolder({
        recipes,
        written: [],
        cut: { choosing: IDS, judging: [], planting: [], reserve: [], held: [] },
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

        expect(printed.slice(-2)).toEqual(['e001 m1: passes', 'e002 m1: refused']);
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
});
