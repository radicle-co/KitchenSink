import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import { MARKER, makeRecipe, makeSetFolder } from '../scripts/bakeOff/__tests__/makeSet.js';
import { PROBES_FILE, readProbes } from '../scripts/bakeOff/asked.js';
import { CANDIDATES } from '../scripts/bakeOff/candidates.js';
import { NOVA_PRO } from '../scripts/bakeOff/__fixtures__/makePaidRequest.js';
import { probeModels, writeAnswers, type WriteOptions } from '../scripts/bakeOff/writeAnswers.js';
import { createBedrockTransport, type ConverseTransport } from '../src/BedrockConverseClient.js';
import { converseResponseWith } from '../src/__fixtures__/converseResponse.js';

const IDS = Array.from({ length: 10 }, (_, index) => `e${String(index + 1).padStart(3, '0')}`);
const NAME = `${MARKER} water`;
const LOSING = 'e002';

const minutesOf = (id: string) => String(Number(id.slice(1)) + 10);
const sourceStep = (id: string) =>
    `Pour 2 cups ${NAME} into the biggest pot and bring it to a hard boil for ${minutesOf(id)} minutes.`;
const honestStep = (id: string) => `Heat 2 cups ${NAME} until bubbling, ${minutesOf(id)} minutes.`;

const answer = (text: string) => converseResponseWith(JSON.stringify({ steps: [{ text, covers: [0] }] }));

/** Writes an honest step for the recipe it is sent, and loses the amount of one at its first attempt. */
function fakeSend() {
    const asked: string[] = [];
    const send = vi.fn<ConverseTransport>((input) => {
        const message = input.messages?.at(0)?.content?.at(0)?.text ?? '';
        const minutes = /for (\d+) minutes/.exec(message)?.at(1);
        const id = IDS.find((candidate) => minutesOf(candidate) === minutes);

        if (id === undefined) {
            return Promise.resolve(answer('Boil 2 cups water, 10 minutes.'));
        }

        asked.push(id);

        const lost = id === LOSING && asked.filter((entry) => entry === id).length === 1;

        return Promise.resolve(answer(lost ? `Heat the ${NAME}, ${minutesOf(id)} minutes.` : honestStep(id)));
    });

    return { send, asked };
}

const namesLine = (id: string) => JSON.stringify({ id, lines: [{ line: `2 cups ${NAME}`, name: NAME }] });

function makeFolder({ choosing = IDS, judging = [] as readonly string[] } = {}): string {
    const recipes = [...IDS, 'e900'].map((id) => makeRecipe(id, { steps: [sourceStep(id)] }));
    const folder = makeSetFolder({
        recipes,
        written: [],
        cut: { choosing, judging, planting: [], reserve: [], held: ['e900'] },
    });

    writeFileSync(join(folder, 'names.jsonl'), IDS.map(namesLine).join('\n') + '\n');

    return folder;
}

const printed: string[] = [];
const contextOf = (send: ConverseTransport) => ({
    env: { AWS_PROFILE: 'kitchensink-agent-bedrock' },
    print: (line: string) => printed.push(line),
    transportOf: (config: Parameters<typeof createBedrockTransport>[0]) => ({
        ...createBedrockTransport(config),
        send,
    }),
});

const base = { limitDollars: '18', loggingChecked: '2026-12-31', newLedger: false };

const optionsOf = (folder: string, over: Partial<WriteOptions> = {}): WriteOptions => ({
    ...base,
    folder,
    model: NOVA_PRO.invocationId,
    part: 'choosing',
    withLimits: false,
    secondJudgement: false,
    ...over,
});

const probe = (folder: string, send: ConverseTransport) =>
    probeModels(
        { ...base, folder, newLedger: true, alreadySpentDollars: '0', modelIds: [NOVA_PRO.invocationId] },
        contextOf(send),
    );

describe('a test call judged again', () => {
    it('reads a stored fenced answer without a new call, and still refuses an unknown field', async () => {
        const folder = makeFolder();
        const fenced = NOVA_PRO.invocationId;
        const extra = CANDIDATES.at(0)?.invocationId ?? expect.fail('no first candidate');
        const good = JSON.stringify({ steps: [{ text: 'Boil water.', covers: [0] }] });
        const send = vi.fn<ConverseTransport>((input) =>
            Promise.resolve(
                converseResponseWith(
                    input.modelId === fenced
                        ? `\`\`\`json\n${good}\n\`\`\``
                        : JSON.stringify({ steps: [{ text: 'Boil water.', covers: [0] }], note: 'changed' }),
                ),
            ),
        );
        const options = { ...base, folder, modelIds: [fenced, extra] };
        const ledger = () => readFileSync(join(folder, 'ledger.jsonl'), 'utf8');

        await probeModels({ ...options, newLedger: true, alreadySpentDollars: '0' }, contextOf(send));
        // A later line wins, so the second call has a refusal to overturn.
        appendFileSync(
            join(folder, PROBES_FILE),
            `${JSON.stringify({ model: fenced, usable: false, serviceTier: true })}\n`,
        );
        send.mockClear();
        const before = ledger();

        await probeModels(options, contextOf(send));

        expect(send).not.toHaveBeenCalled();
        expect(ledger()).toBe(before);
        expect(readProbes(folder).get(fenced)?.usable).toBe(true);
        expect(readProbes(folder).get(extra)?.usable).toBe(false);
    });
});

describe('writing the answers', () => {
    it('asks each recipe once, again for a lost fact, and nothing at a second start', async () => {
        const folder = makeFolder();
        const first = fakeSend();

        await probe(folder, first.send);
        await writeAnswers(optionsOf(folder), contextOf(first.send), '2027-01-02');

        expect(first.asked).toEqual(['e001', LOSING, LOSING, ...IDS.slice(2)]);

        const second = fakeSend();

        await writeAnswers(optionsOf(folder), contextOf(second.send), '2027-01-02');
        expect(second.send).not.toHaveBeenCalled();
        // Every recipe is shown, so nothing is left to pay for.
        expect(printed.join('\n')).toContain('worst case of what is asked: 0 micro-dollars');
        expect(printed.join('\n')).not.toContain(MARKER);
    });

    it('refuses before a call: no test call, a held id, and a line of the set that does not parse', async () => {
        const folder = makeFolder();
        const { send } = fakeSend();

        await probe(folder, send);
        send.mockClear();

        const fresh = makeFolder();

        await expect(
            writeAnswers(
                optionsOf(fresh, { newLedger: true, alreadySpentDollars: '0' }),
                contextOf(send),
                '2027-01-02',
            ),
        ).rejects.toThrow(/test call/);
        await expect(writeAnswers(optionsOf(folder, { ids: ['e900'] }), contextOf(send), '2027-01-02')).rejects.toThrow(
            /e900 is held/,
        );

        appendFileSync(join(folder, 'recipes.jsonl'), `{"title":"${MARKER}\n`);
        await expect(writeAnswers(optionsOf(folder), contextOf(send), '2027-01-02')).rejects.toThrow(
            /recipes\.jsonl line 12 does not read/,
        );
        expect(send).not.toHaveBeenCalled();
    });

    it('stops the run after five errors in a row', async () => {
        const folder = makeFolder();

        await probe(folder, fakeSend().send);

        const send = vi.fn<ConverseTransport>(() =>
            Promise.reject(Object.assign(new Error('boom'), { name: 'ExpiredTokenException' })),
        );

        await writeAnswers(optionsOf(folder), contextOf(send), '2027-01-02');

        expect(send).toHaveBeenCalledTimes(5);
        expect(printed.at(-2)).toContain('five errors in a row');

        // Those five left no answer, so the next run asks the same five again.
        await writeAnswers(optionsOf(folder), contextOf(send), '2027-01-02');

        expect(printed.at(-1)).toContain('calls: 5; asked again: 5;');
    });

    it('keeps the judging part closed without measured limits', async () => {
        const folder = makeFolder();

        await probe(folder, fakeSend().send);

        const { send } = fakeSend();

        await expect(
            writeAnswers(optionsOf(folder, { part: 'judging' }), contextOf(send), '2027-01-02'),
        ).rejects.toThrow(/limits/);
        expect(send).not.toHaveBeenCalled();
    });

    it('marks the opening of the judging part, and asks for the flag when the limits change', async () => {
        const folder = makeFolder({ choosing: IDS.slice(0, 9), judging: IDS.slice(9) });

        const limits = (whole: number) => {
            writeFileSync(join(folder, 'limits.json'), JSON.stringify({ measured: true, size: 5, whole, step: 1 }));
        };

        await probe(folder, fakeSend().send);
        limits(0);
        await writeAnswers(optionsOf(folder, { part: 'judging' }), contextOf(fakeSend().send), '2027-01-02');
        limits(0.5);

        const { send } = fakeSend();

        await expect(
            writeAnswers(optionsOf(folder, { part: 'judging' }), contextOf(send), '2027-01-03'),
        ).rejects.toThrow(/--second-judgement/);
        expect(send).not.toHaveBeenCalled();
    });
});
