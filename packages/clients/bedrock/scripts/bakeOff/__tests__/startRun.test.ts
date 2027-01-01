import { mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import {
    createBedrockTransport,
    type BedrockTransport,
    type BedrockTransportConfig,
} from '../../../src/BedrockConverseClient.js';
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

const transports = () => vi.fn<(config: BedrockTransportConfig) => BedrockTransport>();

describe('startRun', () => {
    it.each([
        { name: 'no profile', env: {}, over: {}, message: /AWS_PROFILE/ },
        { name: 'the default profile', env: { AWS_PROFILE: 'default' }, over: {}, message: /AWS_PROFILE/ },
        {
            name: 'another profile',
            env: { AWS_PROFILE: 'kitchensink-agent-readonly' },
            over: {},
            message: /AWS_PROFILE/,
        },
        { name: 'an access key', env: { ...GOOD_ENV, AWS_ACCESS_KEY_ID: 'x' }, over: {}, message: /AWS_ACCESS_KEY_ID/ },
        {
            name: 'a secret key',
            env: { ...GOOD_ENV, AWS_SECRET_ACCESS_KEY: 'x' },
            over: {},
            message: /AWS_SECRET_ACCESS_KEY/,
        },
        {
            name: 'a bearer key',
            env: { ...GOOD_ENV, AWS_BEARER_TOKEN_BEDROCK: 'x' },
            over: {},
            message: /AWS_BEARER_TOKEN_BEDROCK/,
        },
        { name: 'an endpoint', env: { ...GOOD_ENV, AWS_ENDPOINT_URL: 'x' }, over: {}, message: /AWS_ENDPOINT_URL/ },
        {
            name: 'a service endpoint',
            env: { ...GOOD_ENV, AWS_ENDPOINT_URL_BEDROCK_RUNTIME: 'x' },
            over: {},
            message: /AWS_ENDPOINT_URL_BEDROCK_RUNTIME/,
        },
        { name: 'a config file', env: { ...GOOD_ENV, AWS_CONFIG_FILE: 'x' }, over: {}, message: /AWS_CONFIG_FILE/ },
        {
            name: 'a web identity file',
            env: { ...GOOD_ENV, AWS_WEB_IDENTITY_TOKEN_FILE: 'x' },
            over: {},
            message: /AWS_WEB_IDENTITY_TOKEN_FILE/,
        },
        {
            name: 'no date of the look at the log setting',
            env: GOOD_ENV,
            over: { loggingChecked: undefined },
            message: /--logging-checked/,
        },
        {
            name: 'a date that is no date',
            env: GOOD_ENV,
            over: { loggingChecked: 'yesterday' },
            message: /--logging-checked/,
        },
        {
            name: 'an Anthropic id',
            env: GOOD_ENV,
            over: { modelIds: ['us.anthropic.claude-x'] },
            message: /us\.anthropic\.claude-x/,
        },
        { name: 'no model', env: GOOD_ENV, over: { modelIds: [] }, message: /models/ },
        {
            name: 'an Anthropic id behind an honest one',
            env: GOOD_ENV,
            over: { modelIds: ['amazon.nova-pro-v1:0', 'anthropic.claude-x'] },
            message: /anthropic\.claude-x/,
        },
        { name: 'a limit of 26', env: GOOD_ENV, over: { limitDollars: '26' }, message: /limit/ },
    ])('refuses $name before a client exists, and writes nothing', ({ env, over, message }) => {
        const transportOf = transports();
        const asked = options(over);

        expect(() => startRun(asked, env, transportOf)).toThrow(message);
        expect(transportOf).not.toHaveBeenCalled();
        expect(readdirSync(asked.folder)).toEqual([]);
    });

    it('starts with other variables beside the profile', () => {
        const env = { ...GOOD_ENV, PATH: '/usr/bin', HOME: '/nonexistent' };
        const transportOf = transports().mockImplementation(createBedrockTransport);

        startRun(options(), env, transportOf).close();

        expect(transportOf).toHaveBeenCalledTimes(1);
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

    it('gives the client the pinned region, whatever the environment names', () => {
        const transportOf = transports().mockImplementation(createBedrockTransport);

        startRun(options(), { ...GOOD_ENV, AWS_REGION: 'eu-west-1' }, transportOf).close();

        expect(transportOf).toHaveBeenCalledWith({ region: 'us-east-1', requestTimeoutMs: 60_000 });
    });

    it('carries the money, the limit, the day and the models into the run', () => {
        const run = startRun(
            options({ alreadySpentDollars: '1.5' }),
            GOOD_ENV,
            transports().mockImplementation(createBedrockTransport),
        );

        run.close();

        expect(run).toMatchObject({
            limitMicros: 18_000_000,
            loggingChecked: '2026-12-31',
            modelIds: ['amazon.nova-pro-v1:0'],
        });
        expect(run.ledger.spentMicros(0)).toBe(1_500_000);
    });

    it('lets one run at a time start, and gives the lock back on close', () => {
        const first = options();
        const next = { ...first, newLedger: false, alreadySpentDollars: undefined };
        const run = startRun(first, GOOD_ENV, transports().mockImplementation(createBedrockTransport));

        expect(() => startRun(next, GOOD_ENV, transports())).toThrow(/run\.lock/);

        run.close();
        startRun(next, GOOD_ENV, transports().mockImplementation(createBedrockTransport)).close();
    });

    it('gives the lock back when the ledger refuses the start', () => {
        const asked = options({ newLedger: false, alreadySpentDollars: undefined });

        expect(() => startRun(asked, GOOD_ENV, transports())).toThrow(/--new-ledger/);
        expect(readdirSync(asked.folder)).toEqual([]);
    });
});
