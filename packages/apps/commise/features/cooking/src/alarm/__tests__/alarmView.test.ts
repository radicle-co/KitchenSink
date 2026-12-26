/**
 * What the alarm says, worked out from the ringing timer, the open recipe and the clock. Mutation lens: a range note
 * for a single time or for a timer the cook added, a body for another recipe's step, a minute boundary off by one, and
 * a headline that names the typed label each fail a row here.
 */
import { stepDigestsOf } from '@kitchensink/cooking-core';
import type { RingingTimer } from '@kitchensink/cooking-core';
import { resolveMessages } from '@commise/i18n';
import { describe, expect, it } from 'vitest';

import { makeCookingRecipe } from '../../__fixtures__/makeCookingRecipe.js';
import { cookingMessages } from '../../messages.js';
import { alarmView, spokenLine } from '../alarmView.js';

const copy = cookingMessages.en;
const ENDED = 1_000_000;
const steps = (...instructions: string[]) => instructions.map((instruction, i) => ({ stepNumber: i + 1, instruction }));
const recipeOf = (...instructions: string[]) => makeCookingRecipe({ steps: steps(...instructions) });

const ringing = (instruction: string, over: Partial<RingingTimer> = {}): RingingTimer => ({
    kind: 'ringing',
    id: 't1',
    run: 1,
    recipeId: 'r1',
    stepIndex: 0,
    stepDigest: stepDigestsOf([{ stepNumber: 1, instruction }])[0] ?? '',
    ordinal: 1,
    label: undefined,
    origin: { kind: 'offer', lineIndex: 0 },
    durationMs: 1_500_000,
    endedAt: ENDED,
    ...over,
});

const viewOf = (timer: RingingTimer, recipe = recipeOf('Roast 25 minutes.'), nowMs = ENDED) =>
    alarmView({ timer, recipe, nowMs, copy, language: 'en' });
/** A one-step recipe whose step stores its own timer length, as every offered timer's step does. */
const timed = (instruction: string, timerSeconds: number) =>
    makeCookingRecipe({ steps: [{ stepNumber: 1, instruction, timerSeconds }] });
/** An offer as the dock starts one: no stored line. */
const offered = (instruction: string, over: Partial<RingingTimer> = {}): RingingTimer =>
    ringing(instruction, { origin: { kind: 'offer', lineIndex: null }, ...over });

describe('alarmView', () => {
    it('says the fallback headline from the length the timer ran, never the typed label', () => {
        const view = viewOf(ringing('Roast 25 minutes.', { label: { kind: 'typed', text: 'Pasta' } }));

        expect(view.headline).toBe('25 min timer done');
    });

    it('names the timer in the overline: the typed label, else the step', () => {
        expect(viewOf(ringing('Roast 25 minutes.', { label: { kind: 'typed', text: 'Pasta' } })).overline).toBe(
            'Pasta timer · rang just now',
        );
        expect(viewOf(ringing('Roast 25 minutes.', { origin: { kind: 'added' } })).overline).toBe(
            'Step 1 timer · rang just now',
        );
    });

    it('says "rang just now" at 59 s and "rang 1 min ago" at 60 s', () => {
        const timer = ringing('Roast 25 minutes.', { origin: { kind: 'added' } });

        expect(viewOf(timer, undefined, ENDED + 59_999).overline).toContain('rang just now');
        expect(viewOf(timer, undefined, ENDED + 60_000).overline).toBe('Step 1 timer · rang 1 min ago');
    });

    it('gives the step and its first line as the body', () => {
        expect(viewOf(ringing('Roast 25 minutes.')).body).toBe('Step 1: Roast 25 minutes.');
    });

    it('gives no body for another recipe, nor for a step edited away', () => {
        expect(viewOf(ringing('Roast 25 minutes.', { recipeId: 'other' })).body).toBeUndefined();
        expect(viewOf(ringing('Roast 25 minutes.'), recipeOf('Roast longer.')).body).toBeUndefined();
        expect(
            alarmView({ timer: ringing('Roast 25 minutes.'), recipe: undefined, nowMs: ENDED, copy, language: 'en' })
                .body,
        ).toBeUndefined();
    });

    it('names the three actions and the "not yet" line from the copy', () => {
        const view = viewOf(ringing('Roast 25 minutes.'));

        expect(view.stopLabel).toBe('Stop alarm');
        expect(view.add5Label).toBe('+ 5 min');
        expect(view.add10Label).toBe('+ 10 min');
        expect(view.notYet).toBe('Not yet? Add time. The oven sets the pace.');
    });

    describe('the quoted cue', () => {
        const JUICES = 'Roast for 40 minutes, until the juices run clear.';
        const QUOTE = `From the step: “${JUICES}”`;

        it('quotes the line an offered timer came from', () => {
            const view = viewOf(offered(JUICES), timed(JUICES, 2_400));

            expect(view.body).toBe(QUOTE);
        });

        it('quotes the line that states the time, not the first line of the step', () => {
            const sentence = 'Bake for 20 to 25 minutes, until golden.';
            const text = `Heat the oven.\n${sentence}`;
            const view = viewOf(offered(text), timed(text, 1_200));

            expect(view.body).toBe(`From the step: \u201c${sentence}\u201d`);
            expect(view.rangeNote).toBe('The recipe says 20 min to 25 min. Check it now.');
        });

        it('takes the quote marks from the message, not from code', () => {
            const view = alarmView({
                timer: offered(JUICES),
                recipe: timed(JUICES, 2_400),
                nowMs: ENDED,
                language: 'en',
                copy: { ...copy, alarm: { ...copy.alarm, cueFromStep: '« {line} »' } },
            });

            expect(view.body).toBe(`« ${JUICES} »`);
        });

        it('keeps the quote on the next ring after adding time', () => {
            const view = viewOf(offered(JUICES, { run: 2, durationMs: 300_000 }), timed(JUICES, 2_400));

            expect(view.headline).toBe('5 min timer done');
            expect(view.body).toBe(QUOTE);
        });

        it.each([
            ['a process phrase, not a cue', 'Simmer for 10 minutes until combined.', 600],
            ['a cue before the time', 'Bake until golden, about 25 minutes.', 1_500],
            ['a line in another language', "Cuire 40 minutes, jusqu'à ce que le jus soit clair.", 2_400],
        ])("says today's body for %s", (_case, text, seconds) => {
            expect(viewOf(offered(text), timed(text, seconds)).body).toBe(`Step\u00a01: ${text}`);
        });

        it("says today's body when two lines read the stored length", () => {
            const text = 'Roast 20 minutes. Rest 20 minutes, until the juices run clear.';

            expect(viewOf(offered(text), timed(text, 1_200)).body).toBe('Step\u00a01: Roast 20 minutes.');
        });

        it("says today's body when a stored line index disagrees with the derived line", () => {
            const view = viewOf(ringing(JUICES, { origin: { kind: 'offer', lineIndex: 1 } }), timed(JUICES, 2_400));

            expect(view.body).toBe(`Step\u00a01: ${JUICES}`);
        });

        it.each([
            ['a timer the cook added', { origin: { kind: 'added' } }],
            ['a timer the cook typed', { origin: { kind: 'added' }, label: { kind: 'typed', text: 'Pasta' } }],
        ] as const)("says today's body for %s", (_case, over) => {
            expect(viewOf(offered(JUICES, over), timed(JUICES, 2_400)).body).toBe(`Step\u00a01: ${JUICES}`);
        });

        it('says no body for a timer of another recipe', () => {
            expect(viewOf(offered(JUICES, { recipeId: 'other' }), timed(JUICES, 2_400)).body).toBeUndefined();
        });

        it('quotes when a stored line index agrees with the derived line', () => {
            const view = viewOf(ringing(JUICES, { origin: { kind: 'offer', lineIndex: 0 } }), timed(JUICES, 2_400));

            expect(view.body).toBe(QUOTE);
        });

        it('says no body, and no cue, for a step edited since the timer started', () => {
            const edited = 'Roast for 40 minutes, until golden.';

            expect(viewOf(offered(JUICES), timed(edited, 2_400)).body).toBeUndefined();
        });

        it("says today's body when the served copy is in no catalog language", () => {
            const view = alarmView({
                timer: offered(JUICES),
                recipe: timed(JUICES, 2_400),
                nowMs: ENDED,
                copy,
                language: undefined,
            });

            expect(view.body).toBe(`Step\u00a01: ${JUICES}`);
        });
    });

    describe('range note', () => {
        const NOTE = 'The recipe says 20 min to 25 min. Check it now.';
        const RANGE = 'Roast 20 to 25 minutes.';

        it('shows for an offered timer whose step states one range', () => {
            expect(viewOf(ringing(RANGE), timed(RANGE, 1_200)).rangeNote).toBe(NOTE);
        });

        it('shows beside the quoted cue', () => {
            const text = 'Bake for 20 to 25 minutes, until golden.';
            const view = viewOf(offered(text), timed(text, 1_200));

            expect(view.body).toBe(`From the step: “${text}”`);
            expect(view.rangeNote).toBe(NOTE);
        });

        it('stays on the next ring after adding time', () => {
            const view = viewOf(offered(RANGE, { run: 2, durationMs: 300_000 }), timed(RANGE, 1_200));

            expect(view.rangeNote).toBe(NOTE);
        });

        it('shows the range of the line the stored length matches, among other waits', () => {
            const text = 'Roast 20 to 25 minutes.\nRest 10 minutes.';

            expect(viewOf(offered(text), timed(text, 1_200)).rangeNote).toBe(NOTE);
        });

        it('is absent when two lines read the stored length, because either may be the source', () => {
            const text = 'Roast 20 to 25 minutes.\nRest 20 minutes.';

            expect(viewOf(offered(text), timed(text, 1_200)).rangeNote).toBeUndefined();
        });

        it('is absent when a stored line index disagrees with the derived line', () => {
            const timer = offered(RANGE, { origin: { kind: 'offer', lineIndex: 1 } });

            expect(viewOf(timer, timed(RANGE, 1_200)).rangeNote).toBeUndefined();
        });

        it('is absent for a single time', () => {
            expect(viewOf(offered('Roast 25 minutes.'), timed('Roast 25 minutes.', 1_500)).rangeNote).toBeUndefined();
        });

        it('is absent for a range that is for each repeat', () => {
            const text = 'Fry for 3 to 4 minutes per side.';

            expect(viewOf(offered(text), timed(text, 180)).rangeNote).toBeUndefined();
        });

        it.each([
            ['the cook added', { origin: { kind: 'added' } }],
            ['the cook typed', { origin: { kind: 'added' }, label: { kind: 'typed', text: 'Pasta' } }],
        ] as const)('is absent for a timer %s', (_case, over) => {
            expect(viewOf(offered(RANGE, over), timed(RANGE, 1_200)).rangeNote).toBeUndefined();
        });

        it('is absent for another recipe, and when no line reads the stored length', () => {
            expect(viewOf(offered(RANGE, { recipeId: 'other' }), timed(RANGE, 1_200)).rangeNote).toBeUndefined();
            expect(viewOf(offered(RANGE), timed(RANGE, 1_380)).rangeNote).toBeUndefined();
        });
    });
});

describe('spokenLine', () => {
    it('joins the parts with a full stop, leaves the last part as it is, and skips an undefined one', () => {
        expect(spokenLine(['25 min timer done', 'Pasta timer · rang just now', undefined, 'Check it now.'])).toBe(
            '25 min timer done. Pasta timer · rang just now. Check it now.',
        );
    });

    it('does not double a full stop that a part already ends with', () => {
        expect(spokenLine(['Headline', 'Step 2: Roast 25 minutes.', 'Range'])).toBe(
            'Headline. Step 2: Roast 25 minutes. Range',
        );
    });

    it('leaves a full stop inside a part alone and adds none after one that ends it', () => {
        expect(spokenLine(['Bake 2.5 h.', 'Next'])).toBe('Bake 2.5 h. Next');
    });

    it.each([
        ['curly quotes', 'From the step: \u201cRoast until golden.\u201d'],
        ['guillemets with spaces inside', '\u00ab\u00a0Roast until golden.\u00a0\u00bb'],
        ['an exclamation mark', 'Do not open the oven!'],
    ])("adds no full stop after a sentence that ends inside %s, and keeps the cook's own", (_case, part) => {
        expect(spokenLine(['Headline', part, 'Range'])).toBe(`Headline. ${part} Range`);
    });

    it('adds a full stop after a part that ends in a quote with no end punctuation', () => {
        expect(spokenLine(['\u201cGolden\u201d', 'Range'])).toBe('\u201cGolden\u201d. Range');
    });

    it('adds a full stop after a part that has a full stop only inside it', () => {
        expect(spokenLine(['Bake 2.5 h', 'Next'])).toBe('Bake 2.5 h. Next');
    });

    it.each([
        ['a question mark', 'Is it done?'],
        ['a straight quote', '"Golden."'],
    ])('adds no full stop after a part that ends in %s', (_case, part) => {
        expect(spokenLine([part, 'Next'])).toBe(`${part} Next`);
    });
});

describe('alarmView: the overline in two parts (the short alarm draws them apart)', () => {
    const timer = ringing('Roast 25 minutes.', { origin: { kind: 'added' } });

    // One pinned line per locale: a locale added without its own line here fails.
    const OVERLINE: Readonly<Record<keyof typeof cookingMessages, string>> = {
        en: 'Step\u00a01 timer \u00b7 rang 1 min ago',
    };

    it.each(Object.entries(OVERLINE))('joins the name and the rang part into the %s overline', (locale, expected) => {
        const localeCopy = resolveMessages(cookingMessages, locale);
        const view = alarmView({
            timer,
            recipe: recipeOf('Roast 25 minutes.'),
            nowMs: ENDED + 60_000,
            copy: localeCopy,
            language: 'en',
        });

        expect(view.overline).toBe(expected);
    });

    it('gives the timer name and when it rang as their own words', () => {
        const view = viewOf(timer, undefined, ENDED + 60_000);

        expect(view.timerName).toBe('Step\u00a01 timer');
        expect(view.rang).toBe('rang 1 min ago');
    });

    it('lists a locale for every one the catalogue holds', () => {
        expect(Object.keys(OVERLINE).sort((a, b) => a.localeCompare(b))).toEqual(
            Object.keys(cookingMessages).sort((a, b) => a.localeCompare(b)),
        );
    });
});
