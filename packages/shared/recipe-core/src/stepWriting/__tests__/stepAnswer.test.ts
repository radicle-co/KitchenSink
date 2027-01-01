/**
 * The writer's answer is data: each refusal has a row that is refused for that reason and no other, and the nearest
 * good answer is read beside it.
 */
import { describe, expect, it } from 'vitest';

import { parseStepAnswer } from '../stepAnswer.js';

/** An answer as the writer sends it. */
const answer = (steps: unknown): string => JSON.stringify({ steps });

/** An answer of one step that covers the one source step. */
const oneStep = (text: string): string => answer([{ text, covers: [0] }]);

/** `count` good steps over `sources` source steps, every source step covered. */
const manySteps = (count: number, sources: number): string =>
    answer(
        Array.from({ length: count }, (_, index) => ({ text: `Step ${String(index)}.`, covers: [index % sources] })),
    );

describe('parseStepAnswer, a good answer', () => {
    it('gives the steps in order with what each covers', () => {
        const steps = [
            { text: 'Melt the butter.', covers: [0] },
            { text: 'Roast until done.', covers: [1, 2] },
        ];

        expect(parseStepAnswer(`\n  ${answer(steps)}  \n`, 3)).toEqual({ ok: true, steps });
    });

    it.each([
        ['German with abbreviations', 'z.B. 5 Min. ruhen lassen.'],
        ['Japanese', '塩を加える。0.5cmに切る。'],
        ['Arabic', 'أضف الملح.'],
        ['Persian with its joiner', 'مخلوط می\u200cکنیم.'],
        ['a decomposed letter, handed back as it came', 'Fry the jalapen\u0303o.'],
        ['a soft hyphen, handed back as it came', 'Knead the dou\u00adgh.'],
        ['only a number', '2'],
        ['a line break and a tab', 'Stir.\nThen\tserve.'],
        ['a picture, a fraction and degrees', '食べる \u{1f373} ½ 350°F'],
    ])('reads %s', (_what, text) => {
        expect(parseStepAnswer(oneStep(text), 1)).toEqual({ ok: true, steps: [{ text, covers: [0] }] });
    });

    it('reads a step of 2,000 characters and refuses 2,001', () => {
        expect(parseStepAnswer(oneStep('x'.repeat(2_000)), 1)).toMatchObject({ ok: true });
        expect(parseStepAnswer(oneStep('x'.repeat(2_001)), 1)).toEqual({ ok: false, refused: 'unreadable' });
    });
});

describe('parseStepAnswer, the length of the answer', () => {
    /** A good answer filled with white space to `length` characters. */
    const padded = (length: number): string => oneStep('Melt.').padEnd(length, ' ');

    it('reads 200,000 characters and refuses one more', () => {
        expect(parseStepAnswer(padded(200_000), 1)).toMatchObject({ ok: true });
        expect(parseStepAnswer(padded(200_001), 1)).toEqual({ ok: false, refused: 'unreadable' });
    });

    // Read in full, a list this long overflows the stack inside the shape check.
    it('refuses a very long list of bad entries without reading it', () => {
        const raw = answer([{ text: 'Melt.', covers: Array.from({ length: 130_000 }, () => '') }]);

        expect(parseStepAnswer(raw, 1)).toEqual({ ok: false, refused: 'unreadable' });
    });
});

describe('parseStepAnswer, the number of steps', () => {
    // The smaller of 2n + 1 and 80.
    it.each([
        [3, 7],
        [39, 79],
        [40, 80],
        [41, 80],
    ])('for %i source steps reads %i and refuses one more', (sources, cap) => {
        expect(parseStepAnswer(manySteps(cap, sources), sources)).toMatchObject({ ok: true });
        expect(parseStepAnswer(manySteps(cap + 1, sources), sources)).toEqual({ ok: false, refused: 'overCap' });
    });

    it('counts the steps before it reads them', () => {
        expect(parseStepAnswer(answer([{}, {}, {}, {}]), 1)).toEqual({ ok: false, refused: 'overCap' });
    });

    it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])('throws for %s source steps', (count) => {
        expect(() => parseStepAnswer(oneStep('Serve.'), count)).toThrow(RangeError);
    });
});

describe('parseStepAnswer, one code fence around the answer', () => {
    const good = oneStep('Melt.');
    /** The answer between two lines of three backticks. */
    const fence = (body: string, word = ''): string => `\`\`\`${word}\n${body}\n\`\`\``;
    const read = { ok: true, steps: [{ text: 'Melt.', covers: [0] }] };

    it.each([
        ['with a word after the backticks', fence(good, 'json')],
        ['without a word', fence(good)],
        ['with blank lines around the fence and inside it', `\n\n${fence(`\n${good}\n`)}\n\n`],
    ])('reads the answer %s', (_what, raw) => {
        expect(parseStepAnswer(raw, 1)).toEqual(read);
    });

    it('reads an answer with a byte order mark before it', () => {
        expect(parseStepAnswer(`\ufeff${good}`, 1)).toEqual(read);
    });

    it('leaves the backticks inside a step unchanged', () => {
        const text = 'Write ``` on the lid.';

        expect(parseStepAnswer(oneStep(text), 1)).toEqual({ ok: true, steps: [{ text, covers: [0] }] });
        expect(parseStepAnswer(fence(oneStep(text)), 1)).toEqual({ ok: true, steps: [{ text, covers: [0] }] });
    });

    it.each([
        [
            'another field beside the steps',
            '{"steps":[{"text":"Melt.","covers":[0]}],"note":"I changed the oven"}',
            'outsideList',
        ],
        ['a source step that does not exist', answer([{ text: 'Melt.', covers: [5] }]), 'badCovers'],
        ['an address', oneStep('See evil.cooking.'), 'unsafeText'],
    ])('refuses %s inside a fence for the same reason as outside', (_what, body, refused) => {
        expect(parseStepAnswer(fence(body), 1)).toEqual({ ok: false, refused });
    });

    it.each([
        ['a sentence before the fence', `Here are your steps:\n${fence(good)}`],
        ['a sentence after the fence', `${fence(good)}\nEnjoy!`],
        ['a fence without an end', `\`\`\`json\n${good}`],
        ['a fence without a beginning', `${good}\n\`\`\``],
        ['a Windows line end after the opening line', `\`\`\`json\r\n${good}\n\`\`\``],
    ])('refuses %s as text outside the list', (_what, raw) => {
        expect(parseStepAnswer(raw, 1)).toEqual({ ok: false, refused: 'outsideList' });
    });

    it('refuses two fenced answers', () => {
        expect(parseStepAnswer(`${fence(good)}\n${fence(good)}`, 1)).toEqual({ ok: false, refused: 'unreadable' });
    });

    it.each([
        ['before', `\u202e${fence(good)}`],
        ['after', `${fence(good)}\u202e`],
    ])('refuses a direction control %s the fence', (_what, raw) => {
        expect(parseStepAnswer(raw, 1)).toEqual({ ok: false, refused: 'unsafeText' });
    });
});

describe('parseStepAnswer, refusals', () => {
    const good = oneStep('Melt.');

    it.each([
        ['a sentence before the answer', `Here are your steps: ${good}`],
        ['a sentence after the answer', `${good}\nHope that helps!`],
        ['another field beside the steps', '{"steps":[{"text":"Melt.","covers":[0]}],"note":"I changed the oven"}'],
        ['another field on a step', answer([{ text: 'Melt.', covers: [0], title: 'Butter' }])],
    ])('refuses %s as text outside the list', (_what, raw) => {
        expect(parseStepAnswer(raw, 1)).toEqual({ ok: false, refused: 'outsideList' });
    });

    it.each([
        ['nothing', ''],
        ['prose', 'Melt the butter, then roast.'],
        ['an answer that stops in the middle', '{"steps":[{"text":"Melt","covers":[0]}'],
        ['prose around a bad answer', 'Sure: {"steps":1}'],
        ['braces that are not JSON', 'Mix {this} well'],
        ['a bare list', '[{"text":"Melt","covers":[0]}]'],
        ['null', 'null'],
        ['a bare number', '2'],
        ['a bare string', '"Melt"'],
        ['a bare truth value', 'true'],
        ['no steps', '{}'],
        ['steps that are no list', '{"steps":"Melt"}'],
        ['a step that is a string', answer(['Melt.'])],
        ['a step with no text', answer([{ covers: [0] }])],
        ['an empty step', oneStep('')],
        ['a step of spaces', oneStep('   ')],
        ['a step of signs', oneStep('—!')],
        ['a step of a blank filler', oneStep('\u3164')],
        ['a step with no covers', answer([{ text: 'Melt.' }])],
        ['a step that covers nothing', answer([{ text: 'Melt.', covers: [] }])],
        ['a source number as a string', answer([{ text: 'Melt.', covers: ['0'] }])],
        ['a source number that is not whole', answer([{ text: 'Melt.', covers: [0.5] }])],
        ['another field beside a bad step', answer([{ text: '', covers: [0], title: 'Butter' }])],
    ])('refuses %s as unreadable', (_what, raw) => {
        expect(parseStepAnswer(raw, 1)).toEqual({ ok: false, refused: 'unreadable' });
    });

    it.each([
        ['a source step that does not exist', [{ text: 'Melt.', covers: [0, 1, 2, 3] }]],
        ['a source number below zero', [{ text: 'Melt.', covers: [-1, 0, 1, 2] }]],
        // As many numbers as there are source steps, so only the range check can see these two.
        ['the number after the last one, in place of one', [{ text: 'Melt.', covers: [0, 1, 3] }]],
        ['a number below zero, in place of one', [{ text: 'Melt.', covers: [-1, 0, 1] }]],
        ['a last source step that nothing covers', [{ text: 'Melt.', covers: [0, 1] }]],
        ['no step at all', []],
    ])('refuses %s', (_what, steps) => {
        expect(parseStepAnswer(answer(steps), 3)).toEqual({ ok: false, refused: 'badCovers' });
    });

    it.each([
        ['a null character', oneStep('See evil.c\u0000om')],
        ['an escape character', oneStep('Melt\u001b.')],
        ['a next-line control', oneStep('Melt\u0085.')],
        ['half of a character', oneStep('Melt\ud800.')],
        ['a direction control in the raw answer', `\u200f${good}`],
        ['a direction control written as an escape', '{"steps":[{"text":"Melt\\u202e.","covers":[0]}]}'],
        ['a direction control around prose', `\u202e${good} done`],
        ['an address', oneStep('See evil.cooking.')],
        ['an address written with an escape', '{"steps":[{"text":"See evil\\u002ecom.","covers":[0]}]}'],
    ])('refuses %s', (_what, raw) => {
        expect(parseStepAnswer(raw, 1)).toEqual({ ok: false, refused: 'unsafeText' });
    });

    it('names the covers before the address', () => {
        expect(parseStepAnswer(answer([{ text: 'See evil.com', covers: [5] }]), 1)).toEqual({
            ok: false,
            refused: 'badCovers',
        });
    });

    it('checks every step for an address, not only the first', () => {
        const steps = [
            { text: 'Melt.', covers: [0] },
            { text: 'See evil.com now.', covers: [1] },
        ];

        expect(parseStepAnswer(answer(steps), 2)).toEqual({ ok: false, refused: 'unsafeText' });
    });
});
