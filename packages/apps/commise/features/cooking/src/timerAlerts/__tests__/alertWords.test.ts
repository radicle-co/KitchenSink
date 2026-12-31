import { stepDigestsOf } from '@kitchensink/cooking-core';
import { describe, expect, it } from 'vitest';

import { cookingMessages } from '../../messages.js';
import { alertWords } from '../alertWords.js';
import { makeActiveTimer } from '../__fixtures__/makeAlertTimer.js';

const copy = cookingMessages.en;
const steps = [
    { stepNumber: 1, instruction: 'Heat the oven.' },
    { stepNumber: 2, instruction: 'Roast for 40 minutes.' },
];
const recipe = { title: 'Roast chicken', steps };
const running = { kind: 'running', endsAt: 1 } as const;
const offered = {
    ...makeActiveTimer({ ...running, origin: { kind: 'offer', lineIndex: 0 } }),
    stepDigest: stepDigestsOf(steps)[1] ?? '',
};

describe('alertWords', () => {
    it('names the food and the place', () => {
        expect(alertWords(offered, recipe, copy)).toEqual({
            title: 'Roast done',
            body: 'Roast chicken, step\u00a02',
        });
    });

    it('says the step once for a timer named by its step', () => {
        expect(alertWords(makeActiveTimer(running), recipe, copy)).toEqual({
            title: 'Step\u00a02 timer done',
            body: 'Roast chicken',
        });
    });

    it('says the step alone, never nothing, when the recipe is not at hand', () => {
        expect(alertWords(makeActiveTimer(running), undefined, copy).body).toBe('Step\u00a02');
        expect(alertWords(offered, undefined, copy)).toEqual({
            title: 'Step\u00a02 timer done',
            body: 'Step\u00a02',
        });
    });

    it('uses the name the cook typed', () => {
        const timer = makeActiveTimer({ ...running, label: { kind: 'typed', text: 'Sauce' } });

        expect(alertWords(timer, recipe, copy)).toEqual({ title: 'Sauce done', body: 'Roast chicken, step\u00a02' });
    });
});
