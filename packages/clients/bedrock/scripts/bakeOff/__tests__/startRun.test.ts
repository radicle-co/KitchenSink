import { mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { createBedrockTransport, type BedrockTransport } from '../../../src/BedrockConverseClient.js';
import { startRun, type RunOptions } from '../startRun.js';
import { makeFolder } from './testFolder.js';

const GOOD_ENV = { AWS_PROFILE: 'kitchensink-agent-bedrock' };

const options = (over: Partial<RunOptions> = {}): RunOptions => ({
    folder: makeFolder(),
    limitDollars: '18',
    loggingChecked: '2026-12-31',
    newLedger: true,
    alreadySpentDollars: '0',
    modelIds: ['amazon.nova-pro-v1:0'],
    ...over,
});

const transports = () => vi.fn<(config: { region: string; requestTimeoutMs?: number }) => BedrockTransport>();

afterEach(() => {
    vi.unstubAllEnvs();
});

describe('startRun', () => {
    it.each([
        ['no profile', {}, {}, /AWS_PROFILE/],
        ['the default profile', { AWS_PROFILE: 'default' }, {}, /AWS_PROFILE/],
        ['another profile', { AWS_PROFILE: 'kitchensink-agent-readonly' }, {}, /AWS_PROFILE/],
        ['an access key', { ...GOOD_ENV, AWS_ACCESS_KEY_ID: 'x' }, {}, /AWS_ACCESS_KEY_ID/],
        ['a secret key', { ...GOOD_ENV, AWS_SECRET_ACCESS_KEY: 'x' }, {}, /AWS_SECRET_ACCESS_KEY/],
        ['a bearer key', { ...GOOD_ENV, AWS_BEARER_TOKEN_BEDROCK: 'x' }, {}, /AWS_BEARER_TOKEN_BEDROCK/],
        ['no date of the look at the log setting', GOOD_ENV, { loggingChecked: undefined }, /--logging-checked/],
        ['a date that is no date', GOOD_ENV, { loggingChecked: 'yesterday' }, /--logging-checked/],
        ['an Anthropic id', GOOD_ENV, { modelIds: ['us.anthropic.claude-x'] }, /us\.anthropic\.claude-x/],
        ['a limit of 26', GOOD_ENV, { limitDollars: '26' }, /limit/],
    ])('refuses %s before a client exists, and writes nothing', (_name, env, over, message) => {
        const transportOf = transports();
        const asked = options(over);

        expect(() => startRun(asked, env, transportOf)).toThrow(message);
        expect(transportOf).not.toHaveBeenCalled();
        expect(readdirSync(asked.folder)).toEqual([]);
    });

    it('refuses a data folder inside a git work tree', () => {
        const transportOf = transports();
        const asked = options();
        const folder = join(asked.folder, 'set');

        mkdirSync(folder, { mode: 0o700 });
        mkdirSync(join(asked.folder, '.git'));

        expect(() => startRun({ ...asked, folder }, GOOD_ENV, transportOf)).toThrow(/git/);
        expect(transportOf).not.toHaveBeenCalled();
    });

    it('gives the client the pinned region, whatever the environment names', async () => {
        vi.stubEnv('AWS_REGION', 'eu-west-1');
        const transportOf = transports().mockImplementation(createBedrockTransport);

        startRun(options(), GOOD_ENV, transportOf).close();

        expect(transportOf).toHaveBeenCalledWith({ region: 'us-east-1', requestTimeoutMs: 60_000 });
        await expect(transportOf.mock.results.at(0)?.value.client.config.region()).resolves.toBe('us-east-1');
    });

    it('lets one run at a time start, and gives the lock back on close', () => {
        const first = options();
        const next = { ...first, newLedger: false };
        const run = startRun(first, GOOD_ENV, transports().mockImplementation(createBedrockTransport));

        expect(() => startRun(next, GOOD_ENV, transports())).toThrow(/run\.lock/);

        run.close();
        startRun(next, GOOD_ENV, transports().mockImplementation(createBedrockTransport)).close();
    });

    it('gives the lock back when the ledger refuses the start', () => {
        const asked = options({ newLedger: false });

        expect(() => startRun(asked, GOOD_ENV, transports())).toThrow(/--new-ledger/);
        expect(readdirSync(asked.folder)).toEqual([]);
    });
});
