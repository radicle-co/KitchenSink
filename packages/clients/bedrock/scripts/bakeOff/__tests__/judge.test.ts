import { describe, expect, it } from 'vitest';

import { parseOutputLanguage } from '@kitchensink/recipe-core/step-writing/output-language';

import { judgeAnswer, prepareRecipe, type PreparedRecipe } from '../judge.js';
import { INTERIM_LIMITS, lengthRatiosOf, runHasher, type Limits } from '../limits.js';

const SOURCE = ['Pour 2 cups water into the big pot and bring it to a rolling boil.', 'Simmer for 10 minutes.'];
const OWN_WORDS = ['Heat 2 cups water until bubbles break.', 'Keep it low for 10 minutes.'];
const hasher = runHasher();

const prepared = (over: { steps?: string[]; language?: string } = {}): PreparedRecipe => {
    const made = prepareRecipe({ language: over.language ?? 'en', steps: over.steps ?? SOURCE }, ['water']);

    return made.kind === 'ready' ? made.recipe : expect.fail(made.why);
};

const reply = (texts: readonly string[]) => ({
    kind: 'text' as const,
    text: JSON.stringify({ steps: texts.map((text, index) => ({ text, covers: [index] })) }),
});

const verdictOf = async (texts: readonly string[], limits: Limits = INTERIM_LIMITS) =>
    (await judgeAnswer(prepared(), reply(texts), limits, hasher)).verdict;

const limits = (over: Partial<Limits> = {}): Limits => ({ measured: true, size: 5, whole: 1, step: 1, ...over });

describe('prepareRecipe', () => {
    it('sends only the steps that have text', () => {
        expect(prepared({ steps: ['Boil.', '  '] }).sourceSteps).toEqual(['Boil.']);
    });

    it('names a language it cannot take, and a recipe too large to send', () => {
        expect(prepareRecipe({ language: 'English', steps: SOURCE }, [])).toEqual({
            kind: 'unusable',
            why: 'language',
        });
        // A language that the detector does not list: the engine would throw only after the answers were paid.
        expect(prepareRecipe({ language: 'gl', steps: SOURCE }, [])).toEqual({ kind: 'unusable', why: 'language' });
        expect(prepareRecipe({ language: 'en', steps: Array<string>(61).fill('Stir.') }, [])).toEqual({
            kind: 'unusable',
            why: 'tooLarge',
        });
    });
});

describe('judgeAnswer', () => {
    it('shows an answer in other words, and refuses the source given back', async () => {
        expect(await verdictOf(OWN_WORDS)).toBe('shown');
        expect(await verdictOf(SOURCE)).toBe('wording');
    });

    it('calls an answer in another language unreadable, though it keeps every fact', async () => {
        const spanish = [
            'Calienta 2 cups water en una olla grande hasta que hierva con fuerza.',
            'Deja que todo se cocine despacio en la cocina durante 10 minutes.',
        ];

        expect(await verdictOf(spanish)).toBe('unreadable');
    });

    it('names the fact that was lost and added', async () => {
        const judged = await judgeAnswer(
            prepared(),
            reply(['Heat 3 cups water.', 'Wait 10 minutes.']),
            INTERIM_LIMITS,
            hasher,
        );

        expect(judged).toMatchObject({ verdict: 'facts', missing: ['amount'], added: ['amount'] });
    });

    it('calls no answer, and a text that is no answer, unreadable, and keeps no steps', async () => {
        const none = await judgeAnswer(prepared(), { kind: 'none', why: 'x' }, INTERIM_LIMITS, hasher);

        expect(none).toMatchObject({ verdict: 'unreadable', steps: [] });
    });

    it('refuses only what is over a limit: at the limit it passes', async () => {
        const over = await judgeAnswer(prepared(), reply(SOURCE), limits(), hasher);

        expect(over.verdict).toBe('shown');
        expect(over.whole).toBe(1);
        expect(await verdictOf(SOURCE, limits({ whole: 0.99 }))).toBe('wording');
        expect(await verdictOf(SOURCE, limits({ step: 0.99 }))).toBe('wording');
    });

    it('measures the highest single step and not the mean', async () => {
        const judged = await judgeAnswer(
            prepared(),
            reply([SOURCE.at(0) ?? '', 'Keep it low for 10 minutes.']),
            limits(),
            hasher,
        );

        expect(judged.step).toBe(1);
        expect(judged.whole).toBeLessThan(1);
    });

    it('takes the run size from the limits', async () => {
        const three = ['Heat 2 cups water, and bring it to the simmer.', 'Wait 10 minutes.'];

        expect(await verdictOf(three, limits({ whole: 0, step: 0 }))).toBe('shown');
        expect(await verdictOf(three, limits({ size: 3, whole: 0, step: 0 }))).toBe('wording');
    });

    it('never shows in silence a text that is too short to measure', async () => {
        const short = prepareRecipe({ language: 'en', steps: ['Stir well.'] }, []);
        const recipe = short.kind === 'ready' ? short.recipe : expect.fail(short.why);

        const judged = await judgeAnswer(recipe, reply(['Mix.']), INTERIM_LIMITS, hasher);

        expect(judged.verdict).toBe('unmeasured');
    });

    it('refuses a length outside the limits as a reason of its own, and no absent limit refuses', async () => {
        const long = ['Heat 2 cups water. Watch it. Wait.', 'Keep it low for 10 minutes. Then stop. Serve.'];

        expect(await verdictOf(long, limits({ sentences: { least: 0.5, most: 2 } }))).toBe('length');
        expect(await verdictOf(long, limits({ characters: { least: 0.9, most: 1.1 } }))).toBe('length');
        expect(await verdictOf(long, limits())).toBe('shown');
    });
});

describe('lengthRatiosOf', () => {
    const english = parseOutputLanguage('en') ?? expect.fail('no en');

    it('counts sentences step by step, so a step without a full stop is one', () => {
        expect(lengthRatiosOf(['Stir', 'Serve'], ['Stir. Serve.'], english).sentences).toBe(1);
    });

    it('gives no number for a language without a profile, or a source with nothing to count', () => {
        const unknown = parseOutputLanguage('qq') ?? expect.fail('no qq');

        expect(lengthRatiosOf(['a'], ['a'], unknown).sentences).toBeUndefined();
        expect(lengthRatiosOf(['a'], [], english)).toEqual({ sentences: undefined, characters: undefined });
    });
});
