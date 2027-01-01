/** `rewriteSteps`: one call of the writer, and what is refused of its answer. */
import { describe, expect, it, vi } from 'vitest';

import { makeFactsSheet } from '../__fixtures__/makeFactsSheet.js';
import { digitTimesOf } from '../digitTimes.js';
import type { FactsSheet, TimeReader } from '../factsSheet.js';
import { rewriteSteps, type RewriteOutcome } from '../rewriteSteps.js';
import { isStepPromptTooLargeError, StepPromptTooLargeError, type StepPrompt } from '../stepPrompt.js';

const SOURCE = ['Sift 250 g flour.', 'Bake at 180 °C for 25 min.', 'Dust with sugar.'];
const NAMES = ['flour', 'sugar', 'salt'];

/** An answer whose step `n` stands for source step `n`. */
const answerOf = (...texts: readonly string[]): string =>
    JSON.stringify({ steps: texts.map((text, index) => ({ text, covers: [index] })) });

const oneStepAnswer = (text: string, sources = SOURCE.length): string =>
    JSON.stringify({ steps: [{ text, covers: Array.from({ length: sources }, (_, index) => index) }] });

interface Doubles {
    readonly answer: string;
    readonly steps?: readonly string[];
    readonly sheet?: FactsSheet;
    readonly verdict?: 'passes' | 'tooSimilar';
}

const call = ({ answer, steps = SOURCE, sheet = makeFactsSheet(steps, NAMES), verdict = 'passes' }: Doubles) => {
    const writer = vi.fn<(prompt: StepPrompt) => Promise<string>>(() => Promise.resolve(answer));
    const wording = vi.fn<(resultSteps: readonly string[]) => 'passes' | 'tooSimilar'>(() => verdict);

    return {
        writer,
        wording,
        outcome: rewriteSteps({ sheet, sourceSteps: steps, readTimes: digitTimesOf, writer, wording }),
    };
};

const GOOD = ['Sift 250 g flour into a bowl.', 'Bake it for 25 min at 180 °C.', 'Finish with sugar on top.'];

const factsRefusal = (missing: readonly string[], added: readonly string[]) => ({
    kind: 'checkRefused',
    refusal: { category: 'facts', missing, added },
});

describe('rewriteSteps, a good answer', () => {
    it('gives the steps as the writer wrote them, and asks the wording check about their texts', async () => {
        const written = [
            { text: 'Sift 250 g flour, then bake it at 180 °C for 25 min.', covers: [0, 1] },
            { text: '  Finish with sugar on top.  ', covers: [2] },
        ];
        const { writer, wording, outcome } = call({ answer: JSON.stringify({ steps: written }) });

        await expect(outcome).resolves.toEqual({ kind: 'ok', steps: written });
        expect(writer).toHaveBeenCalledTimes(1);
        expect(wording.mock.calls).toEqual([[written.map(({ text }) => text)]]);
    });
});

describe('rewriteSteps, a refused answer', () => {
    it.each<{ name: string; answer: string; expected: unknown }>([
        {
            name: 'a changed time',
            answer: answerOf(GOOD[0], 'Bake it for 35 min at 180 °C.', GOOD[2]),
            expected: factsRefusal(['time'], ['time']),
        },
        {
            name: 'a changed time and a new name',
            answer: answerOf(GOOD[0], 'Bake it for 35 min at 180 °C with salt.', GOOD[2]),
            expected: factsRefusal(['time'], ['time', 'ingredient']),
        },
        {
            // The time is added in an earlier step than the amount, and the list is by kind.
            name: 'all four kinds, in more than one step',
            answer: answerOf('Bake it for 1 h.', 'Sift 300 g flour at 200 °C.', 'Finish it.'),
            expected: factsRefusal(['amount', 'temperature', 'time', 'ingredient'], ['amount', 'temperature', 'time']),
        },
        {
            name: 'two lost names, as one kind',
            answer: answerOf('Sift 250 g.', GOOD[1], 'Finish it.'),
            expected: factsRefusal(['amount', 'ingredient'], ['amount']),
        },
        {
            name: 'a lost fact in a result of too few steps',
            answer: oneStepAnswer('Sift 250 g flour, bake at 180 °C, add sugar.'),
            expected: factsRefusal(['time'], []),
        },
        {
            name: 'every fact in too few steps',
            answer: oneStepAnswer('Sift 250 g flour, bake at 180 °C for 25 min, add sugar.'),
            expected: { kind: 'checkRefused', refusal: { category: 'stepCount' } },
        },
        {
            name: 'prose around the answer',
            answer: `Here: ${answerOf(...GOOD)}`,
            expected: { kind: 'unreadable', refused: 'outsideList' },
        },
        {
            name: 'an answer that was cut off',
            answer: answerOf(...GOOD).slice(0, 40),
            expected: { kind: 'unreadable', refused: 'unreadable' },
        },
        { name: 'no answer', answer: '', expected: { kind: 'unreadable', refused: 'unreadable' } },
    ])('refuses $name, after one call and with no wording check', async ({ answer, expected }) => {
        const { writer, wording, outcome } = call({ answer });

        await expect(outcome).resolves.toEqual(expected);
        expect(writer).toHaveBeenCalledTimes(1);
        expect(wording).not.toHaveBeenCalled();
    });

    it('refuses steps that the wording check finds too close', async () => {
        const { writer, outcome } = call({ answer: answerOf(...GOOD), verdict: 'tooSimilar' });

        await expect(outcome).resolves.toEqual({ kind: 'checkRefused', refusal: { category: 'wording' } });
        expect(writer).toHaveBeenCalledTimes(1);
    });

    it.each<{ name: string; doubles: Doubles }>([
        { name: 'facts', doubles: { answer: answerOf('Keep the secretword out.') } },
        { name: 'wording', doubles: { answer: answerOf(...GOOD), verdict: 'tooSimilar' } },
    ])('keeps the steps out of a refusal for $name', async ({ doubles }) => {
        const outcome: RewriteOutcome = await call(doubles).outcome;

        expect(outcome.kind).not.toBe('ok');
        expect(JSON.stringify(outcome)).not.toMatch(/secretword|bowl/);
    });
});

// The sentence of the prompt and the range that the answer is held to are one rule.
describe('rewriteSteps, the number of steps that the prompt asks for', () => {
    const source = ['Stir.', 'Stir.', 'Stir.', 'Stir.', 'Stir.'];
    const stirs = (count: number): string =>
        JSON.stringify({
            steps: Array.from({ length: count }, (_, index) => ({
                text: 'Stir.',
                covers: index === 0 ? [0, 1, 2, 3, 4] : [0],
            })),
        });

    it.each([
        [2, { kind: 'checkRefused', refusal: { category: 'stepCount' } }],
        [3, { kind: 'ok' }],
        [11, { kind: 'ok' }],
        [12, { kind: 'unreadable', refused: 'overCap' }],
    ])('answers %i steps for 5 source steps', async (count, expected) => {
        const { writer, outcome } = call({ answer: stirs(count), steps: source });

        await expect(outcome).resolves.toMatchObject(expected);
        expect(writer.mock.calls.at(0)?.at(0)).toHaveProperty(
            'systemPrompt',
            expect.stringContaining(
                'at least half as many steps as there are source steps (round up), at most twice as many plus one',
            ),
        );
    });
});

// A mark in the step, the name and the number: no message of the engine may hold one.
describe('rewriteSteps, a call that the caller got wrong', () => {
    const marked = 'Add 4711 g secretname to the secretword.';

    it.each<{ name: string; steps: readonly string[]; sheetSteps: readonly string[]; error: Error }>([
        {
            name: 'no source step',
            steps: [],
            sheetSteps: [],
            error: new RangeError('rewriteSteps takes at least one source step, and each must have text'),
        },
        {
            name: 'a blank source step',
            steps: [marked, '  '],
            sheetSteps: [marked, '  '],
            error: new RangeError('rewriteSteps takes at least one source step, and each must have text'),
        },
        {
            name: 'a sheet of fewer steps',
            steps: [marked, marked],
            sheetSteps: [marked],
            error: new RangeError('the sheet and the source steps must have the same length'),
        },
        {
            name: 'a sheet of more steps',
            steps: [marked],
            sheetSteps: [marked, marked],
            error: new RangeError('the sheet and the source steps must have the same length'),
        },
        {
            name: 'a sheet of other facts than the steps',
            steps: [marked, 'Bake the secretword at 200 °C.'],
            sheetSteps: [marked, 'Bake the secretword at 180 °C.'],
            error: new RangeError('the sheet is not the sheet of the source steps'),
        },
        {
            name: 'a recipe over the limit',
            steps: Array.from({ length: 61 }, () => marked),
            sheetSteps: Array.from({ length: 61 }, () => marked),
            error: new StepPromptTooLargeError('60 steps'),
        },
    ])('throws for $name and never calls the writer', async ({ steps, sheetSteps, error }) => {
        const { writer, outcome } = call({
            answer: '',
            steps,
            sheet: makeFactsSheet(sheetSteps, ['secretname']),
        });

        await expect(outcome).rejects.toThrow(error);
        expect(writer).not.toHaveBeenCalled();
    });

    it('throws the limit error of the prompt as it is', async () => {
        const { outcome } = call({ answer: '', steps: Array.from({ length: 61 }, () => 'Stir.') });

        await expect(outcome).rejects.toSatisfy(isStepPromptTooLargeError);
    });
});

describe('rewriteSteps, what a function of the caller throws', () => {
    const thrown = new Error('the caller’s own');

    const fail = (): never => {
        throw thrown;
    };

    const input = {
        sheet: makeFactsSheet(SOURCE, NAMES),
        sourceSteps: SOURCE,
        readTimes: digitTimesOf,
        writer: () => Promise.resolve(answerOf(...GOOD)),
        wording: () => 'passes' as const,
    };

    it.each<{ name: string; part: Partial<Parameters<typeof rewriteSteps>[0]> }>([
        { name: 'the writer rejects', part: { writer: () => Promise.reject(thrown) } },
        { name: 'the writer throws at once', part: { writer: fail } },
        { name: 'the wording check', part: { wording: fail } },
        { name: 'the time reader', part: { readTimes: fail satisfies TimeReader } },
    ])('comes out as the same object: $name', async ({ part }) => {
        await expect(rewriteSteps({ ...input, ...part })).rejects.toBe(thrown);
    });
});
