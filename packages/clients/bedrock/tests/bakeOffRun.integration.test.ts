import { chmodSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { isRefusedModelId } from '@kitchensink/bedrock-client';

import { CALL_SETTINGS } from '../scripts/bakeOff/callSettings.js';
import { CANDIDATES } from '../scripts/bakeOff/candidates.js';
import { paidCall, type PaidRequest } from '../scripts/bakeOff/paidCall.js';
import { startRun, type RunOptions } from '../scripts/bakeOff/startRun.js';
import { createBedrockTransport, type ConverseTransport } from '../src/BedrockConverseClient.js';
import { converseResponseWith } from '../src/__fixtures__/converseResponse.js';

const NOVA_PRO = CANDIDATES.at(1) ?? expect.fail('no second candidate');
/** 660 input tokens at 0.80 and 42 output tokens at 3.20 dollars a million. */
const ANSWER_MICROS = 528 + 135;

const request = (recipeId: string): PaidRequest => ({
    candidate: NOVA_PRO,
    // Long enough that the counted input stays under the reserved bound.
    systemPrompt: 'Rewrite the steps.'.repeat(60),
    userMessage: 'Boil the water.',
    templateDigest: 'template',
    recipeId,
    attempt: 1,
    settings: CALL_SETTINGS,
    digests: { set: 's', written: 'w', cut: 'c', names: 'n' },
});

const made: string[] = [];

afterEach(() => {
    made.splice(0).forEach((folder) => {
        rmSync(folder, { recursive: true, force: true });
    });
});

/** The first start of a new private folder; `over` makes it any other start. */
function options(over: Partial<RunOptions> = {}): RunOptions {
    const folder = over.folder ?? mkdtempSync(join(tmpdir(), 'bakeoff-run-'));

    made.push(folder);

    return {
        folder,
        limitDollars: '18',
        loggingChecked: '2026-12-31',
        newLedger: true,
        alreadySpentDollars: '0',
        modelIds: [NOVA_PRO.invocationId],
        ...over,
    };
}

const later = (folder: string): RunOptions => options({ folder, newLedger: false, alreadySpentDollars: undefined });

/** The real start with only the send faked. */
const start = (asked: RunOptions, send: ConverseTransport) =>
    startRun(asked, { AWS_PROFILE: 'kitchensink-agent-bedrock' }, (config) => ({
        ...createBedrockTransport(config),
        send,
    }));

const answering = () => vi.fn<ConverseTransport>(() => Promise.resolve(converseResponseWith('Heat the water.')));

describe('a paid run', () => {
    it('calls each recipe once, and a second start on the folder calls nothing again', async () => {
        const asked = options();
        const first = start(asked, answering());

        await paidCall(first, request('e001'));
        await paidCall(first, request('e002'));
        first.close();

        const send = answering();
        const second = start(later(asked.folder), send);

        await expect(paidCall(second, request('e001'))).resolves.toMatchObject({ kind: 'attempt' });
        await paidCall(second, request('e002'));
        second.close();

        expect(send).not.toHaveBeenCalled();
        expect(second.ledger.spentMicros(0)).toBe(2 * ANSWER_MICROS);
    });

    it('has the reservation on the disk before the call goes out, then settles the real cost', async () => {
        const asked = options();
        let ledgerAtTheCall = '';
        const run = start(asked, () => {
            ledgerAtTheCall = readFileSync(join(asked.folder, 'ledger.jsonl'), 'utf8');

            return Promise.resolve(converseResponseWith('Heat the water.'));
        });

        const result = await paidCall(run, request('e001'));

        run.close();

        expect(ledgerAtTheCall).toContain(`"reserved"`);
        expect(ledgerAtTheCall).not.toContain(`"settled"`);
        expect(run.ledger.spentMicros(0)).toBe(ANSWER_MICROS);
        expect(result).toMatchObject({
            kind: 'attempt',
            attempt: {
                answer: { kind: 'text', text: 'Heat the water.' },
                micros: ANSWER_MICROS,
                loggingChecked: '2026-12-31',
                digests: { set: 's', written: 'w', cut: 'c', names: 'n' },
            },
        });
    });

    it('has the answer in the store before the money is settled', async () => {
        const asked = options();
        // The ledger takes no more lines once the call is out, so the settlement fails where it is written.
        const run = start(asked, () => {
            chmodSync(join(asked.folder, 'ledger.jsonl'), 0o400);

            return Promise.resolve(converseResponseWith('Heat the water.'));
        });

        await expect(paidCall(run, request('e001'))).rejects.toThrow(/EACCES/);
        run.close();

        expect(readFileSync(join(asked.folder, 'answers.jsonl'), 'utf8')).toContain('Heat the water.');
    });

    it('leaves no lock behind a start that the ledger refused', () => {
        const asked = options({ newLedger: false, alreadySpentDollars: undefined });

        expect(() => start(asked, answering())).toThrow(/--new-ledger/);

        start(options({ folder: asked.folder }), answering()).close();
    });

    it('has the provider rule on the package’s own entry', () => {
        expect(isRefusedModelId('us.anthropic.claude-x')).toBe(true);
        expect(isRefusedModelId(NOVA_PRO.invocationId)).toBe(false);
    });
});
