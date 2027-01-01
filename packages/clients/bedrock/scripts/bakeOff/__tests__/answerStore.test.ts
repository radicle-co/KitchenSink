import { appendFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { openStore, type Attempt } from '../answerStore.js';
import { makeFolder } from './testFolder.js';

const attempt: Attempt = {
    model: 'amazon.nova-pro-v1:0',
    templateDigest: 'template',
    promptDigest: 'prompt',
    settingsDigest: 'settings',
    recipeId: 'e001',
    attempt: 1,
    answer: { kind: 'text', text: 'Stir the pot.' },
    inputTokens: 10,
    outputTokens: 5,
    micros: 24,
    milliseconds: 900,
    waitedMilliseconds: 0,
    loggingChecked: '2026-12-31',
    digests: { set: 's', written: 'w', cut: 'c', names: 'n' },
};

describe('the answer store', () => {
    it('keeps an answer over a new start', () => {
        const folder = makeFolder();

        openStore(folder).add(attempt);

        expect(openStore(folder).find(attempt)).toEqual(attempt);
        expect(statSync(join(folder, 'answers.jsonl')).mode & 0o777).toBe(0o600);
    });

    it('gives every attempt, those of an older prompt too', () => {
        const store = openStore(makeFolder());
        const older = { ...attempt, promptDigest: 'older' };

        store.add(older);
        store.add(attempt);

        expect(store.all()).toEqual([older, attempt]);
    });

    it('finds it again in the same run', () => {
        const store = openStore(makeFolder());

        store.add(attempt);

        expect(store.find(attempt)).toEqual(attempt);
    });

    it.each([
        { name: 'model', change: { model: 'other' } },
        { name: 'whole prompt', change: { promptDigest: 'other' } },
        { name: 'settings', change: { settingsDigest: 'other' } },
        { name: 'recipe', change: { recipeId: 'e002' } },
        { name: 'attempt', change: { attempt: 2 } },
    ])('does not take the answer for another $name', ({ change }) => {
        const store = openStore(makeFolder());

        store.add(attempt);

        expect(store.find({ ...attempt, ...change })).toBeUndefined();
    });

    it('takes the answer when only the template digest differs, because the whole prompt is the same', () => {
        const store = openStore(makeFolder());

        store.add(attempt);

        expect(store.find({ ...attempt, ...{ templateDigest: 'other' } })).toEqual(attempt);
    });

    it('writes no line that the next start could not read', () => {
        const folder = makeFolder();
        const store = openStore(folder);

        expect(() => {
            store.add({ ...attempt, milliseconds: -1 });
        }).toThrow(/milliseconds/);
        expect(openStore(folder).unread).toEqual([]);
        expect(openStore(folder).find(attempt)).toBeUndefined();
    });

    it('drops a half line that a crash left, names it, and keeps the next answer', () => {
        const folder = makeFolder();

        openStore(folder).add(attempt);
        appendFileSync(join(folder, 'answers.jsonl'), '{"model":"amaz');

        const after = openStore(folder);

        expect(after.unread).toEqual([2]);
        after.add({ ...attempt, recipeId: 'e002' });
        expect(openStore(folder).find({ ...attempt, recipeId: 'e002' })).toBeDefined();
        expect(openStore(folder).find(attempt)).toEqual(attempt);
    });
});
