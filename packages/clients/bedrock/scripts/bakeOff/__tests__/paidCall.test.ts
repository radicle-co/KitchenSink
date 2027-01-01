import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import { createBedrockConverseClient, type ConverseTransport } from '../../../src/BedrockConverseClient.js';
import { converseResponseWith } from '../../../src/__fixtures__/converseResponse.js';
import { ANSWERS_FILE, openStore } from '../answerStore.js';
import { CANDIDATES } from '../candidates.js';
import { ANSWER_MICROS, makePaidRequest, NOVA_PRO } from '../__fixtures__/makePaidRequest.js';
import { paidCall, worstCaseOf, type PaidRequest } from '../paidCall.js';
import { assertAffordable, openLedger } from '../spendLedger.js';
import { makeFolder } from './testFolder.js';

/**
 * The bound is 18 × 60 + 15 bytes, 32 for the request and 16 for each of the two turns: 1,159 tokens. That is 928
 * micro-dollars and 2 for rounding, and 4,096 tokens out at 3.20 dollars a million are 13,108.
 */
const WORST = 14_038;

const answering = (body: unknown = converseResponseWith('Heat the water.')) =>
    vi.fn<ConverseTransport>(() => Promise.resolve(body));
const failing = (name: string) => () => Promise.reject(Object.assign(new Error('boom'), { name }));

function setUp(send: ConverseTransport, { limitMicros = 25_000_000, folder = makeFolder(), newLedger = true } = {}) {
    const run = {
        client: createBedrockConverseClient(send),
        ledger: openLedger(folder, { newLedger, alreadySpentMicros: newLedger ? 0 : undefined }),
        store: openStore(folder),
        limitMicros,
        loggingChecked: '2026-12-31',
        modelIds: [NOVA_PRO.invocationId],
    };
    const clock = { now: () => 1_000, sleep: vi.fn<(ms: number) => Promise<void>>(() => Promise.resolve()) };

    return {
        folder,
        run,
        clock,
        call: (over: Partial<PaidRequest> = {}) => paidCall(run, makePaidRequest(over), clock),
        spent: () => run.ledger.spentMicros(0),
    };
}

describe('paidCall', () => {
    it('sends the settings, the tier among them', async () => {
        const send = answering();

        await setUp(send).call();

        expect(send.mock.calls.at(0)?.at(0)).toMatchObject({
            modelId: 'amazon.nova-pro-v1:0',
            inferenceConfig: { temperature: 0.3, maxTokens: 4096 },
            serviceTier: { type: 'default' },
        });
    });

    it('calls only what is missing at a second start, and again for the one recipe whose prompt changed', async () => {
        const first = answering();
        const { folder, call } = setUp(first);

        await call();
        await call({ recipeId: 'e002' });

        const second = answering();
        const again = setUp(second, { folder, newLedger: false });

        await again.call();
        await again.call({ recipeId: 'e002' });

        expect(second).not.toHaveBeenCalled();

        await again.call({ recipeId: 'e002', userMessage: 'Boil the salted water.' });

        expect(second).toHaveBeenCalledTimes(1);
        expect(again.spent()).toBe(3 * ANSWER_MICROS);
    });

    it('reserves for both turns at the last token', () => {
        expect(worstCaseOf(makePaidRequest())).toBe(WORST);
    });

    it.each([
        { name: 'under the limit', room: 1, kind: 'attempt', calls: 1 },
        { name: 'exactly at the limit', room: 0, kind: 'stopRun', calls: 0 },
        { name: 'over the limit', room: -1, kind: 'stopRun', calls: 0 },
    ])('with the worst case $name', async ({ room, kind, calls }) => {
        const send = answering();
        const result = await setUp(send, { limitMicros: WORST + room }).call();

        expect(result.kind).toBe(kind);
        expect(send).toHaveBeenCalledTimes(calls);
    });

    it.each([
        ['AccessDeniedException', 'BedrockAccessDeniedError'],
        ['ValidationException', 'BedrockInvalidRequestError'],
    ])('stops the model at once on %s, and gives the money back', async (name, why) => {
        const send = vi.fn<ConverseTransport>(failing(name));
        const { call, spent, folder } = setUp(send);

        await expect(call()).resolves.toEqual({ kind: 'stopModel', why });
        expect(send).toHaveBeenCalledTimes(1);
        expect(spent()).toBe(0);
        expect(existsSync(join(folder, 'answers.jsonl'))).toBe(false);
    });

    it.each([
        ['ThrottlingException', 0],
        ['ServiceQuotaExceededException', 0],
        ['ServiceUnavailableException', 5 * WORST],
    ])('ends the run at the fifth %s in a row, with no attempt', async (name, money) => {
        const send = vi.fn<ConverseTransport>(failing(name));
        const { call, spent, clock, folder } = setUp(send);

        await expect(call()).resolves.toEqual({ kind: 'stopRun', why: 'fiveRefusals' });
        expect(send).toHaveBeenCalledTimes(5);
        expect(spent()).toBe(money);
        expect(existsSync(join(folder, 'answers.jsonl'))).toBe(false);
        expect(clock.sleep.mock.calls).toEqual([[1_000], [2_000], [4_000], [8_000]]);
    });

    it('calls no model that the run was not started with', async () => {
        const send = answering();
        const { call, spent } = setUp(send);

        await expect(call({ candidate: CANDIDATES.at(0) ?? expect.fail('no candidate') })).rejects.toThrow(/started/);
        expect(send).not.toHaveBeenCalled();
        expect(spent()).toBe(0);
    });

    it('calls again when only the instructions changed', async () => {
        const send = answering();
        const { call } = setUp(send);

        await call();
        await call({ systemPrompt: 'Rewrite them.' });

        expect(send).toHaveBeenCalledTimes(2);
    });

    it('asks the limit again before each new call', async () => {
        const send = vi.fn<ConverseTransport>(failing('ServiceUnavailableException'));

        await expect(setUp(send, { limitMicros: 2 * WORST + 1 }).call()).resolves.toEqual({
            kind: 'stopRun',
            why: 'money',
        });
        expect(send).toHaveBeenCalledTimes(2);
    });

    it('counts a torn reservation before a call and before a run', async () => {
        const send = answering();
        const { call, run, folder } = setUp(send, { limitMicros: 2 * WORST });

        appendFileSync(join(folder, 'ledger.jsonl'), '{"type":"reser');

        await expect(call()).resolves.toEqual({ kind: 'stopRun', why: 'money' });
        expect(send).not.toHaveBeenCalled();
        expect(() => assertAffordable(run.ledger, 2 * WORST, [WORST])).toThrow(/stay under/);
    });

    /** The bound of the usual request, as counted for {@link WORST}. */
    const BOUND = 1_159;

    it.each([
        { name: 'exactly the reserved bound', inputTokens: BOUND, kind: 'attempt' },
        { name: 'one token over it', inputTokens: BOUND + 1, kind: 'stopRun' },
    ])('with $name counted', async ({ inputTokens, kind }) => {
        const usage = { inputTokens, outputTokens: 1, totalTokens: inputTokens + 1 };

        await expect(setUp(answering(converseResponseWith('Heat.', { usage }))).call()).resolves.toMatchObject({
            kind,
        });
    });

    it('settles input that came from the cache at its real cost', async () => {
        const usage = { inputTokens: 0, cacheReadInputTokens: 500, outputTokens: 10, totalTokens: 510 };
        const { call, spent } = setUp(answering(converseResponseWith('Heat.', { usage })));

        await call();

        // 500 at 0.20 and 10 at 3.20 dollars a million.
        expect(spent()).toBe(100 + 32);
    });

    it('counts throttled and unavailable replies toward the same five', async () => {
        const send = vi
            .fn<ConverseTransport>(failing('ServiceUnavailableException'))
            .mockImplementationOnce(failing('ThrottlingException'))
            .mockImplementationOnce(failing('ThrottlingException'))
            .mockImplementationOnce(failing('ThrottlingException'));
        const { call, spent } = setUp(send);

        await expect(call()).resolves.toEqual({ kind: 'stopRun', why: 'fiveRefusals' });
        expect(send).toHaveBeenCalledTimes(5);
        expect(spent()).toBe(2 * WORST);
    });

    it.each([
        { name: 'a text and no output token', usage: { inputTokens: 660, outputTokens: 0, totalTokens: 660 } },
        { name: 'no input token at all', usage: { inputTokens: 0, outputTokens: 42, totalTokens: 42 } },
    ])('charges the worst case for a count with $name', async ({ usage }) => {
        const { call, spent } = setUp(answering(converseResponseWith('Heat.', { usage })));

        await expect(call()).resolves.toMatchObject({ attempt: { micros: WORST } });
        expect(spent()).toBe(WORST);
    });

    it('records the wait that the account caused, apart from the time of the call', async () => {
        const send = answering().mockImplementationOnce(failing('ThrottlingException'));

        await expect(setUp(send).call()).resolves.toMatchObject({
            attempt: { waitedMilliseconds: 1_000, milliseconds: 0, attempt: 1 },
        });
    });

    it('does not count an outage as the account’s wait', async () => {
        const send = answering().mockImplementationOnce(failing('InternalServerException'));

        await expect(setUp(send).call()).resolves.toMatchObject({ attempt: { waitedMilliseconds: 0 } });
    });

    it.each([['ModelTimeoutException'], ['TimeoutError'], ['SomethingNobodyListed']])(
        'counts %s as an attempt, charged in full',
        async (name) => {
            const { call, spent } = setUp(failing(name));

            await expect(call()).resolves.toMatchObject({
                kind: 'attempt',
                attempt: { answer: { kind: 'none' }, micros: WORST, inputTokens: null },
            });
            expect(spent()).toBe(WORST);
        },
    );

    it('keeps the client’s own message of an error it cannot place, and nothing else of it', async () => {
        const { folder, call } = setUp(() =>
            Promise.reject(Object.assign(new Error('zebra-secret'), { name: 'SomethingNobodyListed' })),
        );

        await call();

        const line = readFileSync(join(folder, ANSWERS_FILE), 'utf8');

        expect(openStore(folder).all().at(0)?.answer).toEqual({
            kind: 'none',
            why: 'BedrockClientError',
            unplaced: 'bedrock: unrecognised failure (SomethingNobodyListed)',
        });
        expect(line).not.toContain('zebra-secret');
    });

    it('adds no such message to a timeout', async () => {
        const { run, call } = setUp(failing('TimeoutError'));

        await call();

        expect(run.store.all().at(0)?.answer).not.toHaveProperty('unplaced');
    });

    it('charges an answer without a token count in full', async () => {
        const { call, spent } = setUp(answering(converseResponseWith('Heat.', { usage: undefined })));

        await expect(call()).resolves.toMatchObject({ attempt: { answer: { kind: 'none' }, micros: WORST } });
        expect(spent()).toBe(WORST);
    });

    it('keeps no text of an answer that did not end normally, and settles what it cost', async () => {
        const { call, spent } = setUp(answering(converseResponseWith('Heat the', { stopReason: 'max_tokens' })));

        await expect(call()).resolves.toMatchObject({
            attempt: { answer: { kind: 'none', why: 'stopped: max_tokens' }, micros: ANSWER_MICROS },
        });
        expect(spent()).toBe(ANSWER_MICROS);
    });

    it('stops the run when more input was counted than was reserved, after it stored and settled', async () => {
        const usage = { inputTokens: 100_000, outputTokens: 1, totalTokens: 100_001 };
        const { call, spent } = setUp(answering(converseResponseWith('Heat.', { usage })));

        await expect(call()).resolves.toMatchObject({
            kind: 'stopRun',
            why: 'inputBeyondBound',
            attempt: { inputTokens: 100_000 },
        });
        expect(spent()).toBe(80_004);
    });
});

describe('paidCall on a stored attempt', () => {
    const second = (folder: string, send = answering()) => ({ send, ...setUp(send, { folder, newLedger: false }) });

    it('asks a bare client error again, keeps one attempt for the key, and charges both', async () => {
        const first = setUp(failing('ExpiredTokenException'));

        await expect(first.call()).resolves.toMatchObject({ kind: 'attempt', fresh: true, failed: true });

        const again = second(first.folder);

        await expect(again.call()).resolves.toMatchObject({ kind: 'attempt', fresh: true, failed: false });
        expect(again.send).toHaveBeenCalledTimes(1);
        expect(again.run.store.all()).toHaveLength(1);
        expect(again.spent()).toBe(WORST + ANSWER_MICROS);
    });

    it('asks a bare client error again when its line holds no message of the client', async () => {
        const first = setUp(failing('ExpiredTokenException'));

        await first.call();

        const path = join(first.folder, ANSWERS_FILE);

        writeFileSync(path, readFileSync(path, 'utf8').replace(/,"unplaced":"[^"]*"/u, ''));

        const again = second(first.folder);

        await expect(again.call()).resolves.toMatchObject({ kind: 'attempt', fresh: true, failed: false });
        expect(again.send).toHaveBeenCalledTimes(1);
    });

    it('does not ask a timeout or a stopped answer again', async () => {
        const first = setUp(failing('TimeoutError'));

        await first.call();
        await setUp(answering(converseResponseWith('cut', { stopReason: 'max_tokens' })), {
            folder: first.folder,
            newLedger: false,
        }).call({ recipeId: 'e002' });

        const again = second(first.folder);

        await expect(again.call()).resolves.toMatchObject({ kind: 'attempt', fresh: false, failed: false });
        await again.call({ recipeId: 'e002' });
        expect(again.send).not.toHaveBeenCalled();
    });

    it('stops the run again when it replays more input than was reserved', async () => {
        const usage = { inputTokens: 5_000, outputTokens: 42, totalTokens: 5_042 };
        const first = setUp(answering(converseResponseWith('Heat.', { usage })));

        await first.call();

        const again = second(first.folder);

        await expect(again.call()).resolves.toMatchObject({ kind: 'stopRun', why: 'inputBeyondBound' });
        expect(again.send).not.toHaveBeenCalled();
    });
});
