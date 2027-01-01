/**
 * The words the page adds: none empty, each number kept on its word's line, and the placeholders the page fills.
 *
 * Mutation lens: join a step and its number with a plain space, and a row fails.
 */
import { resolveMessages } from '@commise/i18n';
import { describe, expect, it } from 'vitest';

import { pageMessages } from '../pageMessages.js';

const en = resolveMessages(pageMessages, 'en');
const placeholdersOf = (text: string): string[] => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]);

describe('pageMessages', () => {
    it('has no empty string', () => {
        expect(Object.entries({ ...en }).filter(([, words]) => words.trim() === '')).toEqual([]);
    });

    it.each([en.placeName, en.thenStep, en.afterThat, en.laterStep])(
        'joins the word and its number in %j with a no-break space',
        (words) => {
            expect(words).toMatch(/[Ss]tep\u00a0\{(?:n|current)\}/);
            expect(words).not.toMatch(/[Ss]tep \{(?:n|current)\}/);
        },
    );

    it('uses the placeholders the page fills, and no others', () => {
        expect(
            [
                en.placeShort,
                en.placeSlash,
                en.placeName,
                en.placeShortName,
                en.thenStep,
                en.afterThat,
                en.laterStep,
            ].map(placeholdersOf),
        ).toEqual([
            ['current', 'total'],
            ['current', 'total'],
            ['current', 'total'],
            ['current', 'total'],
            ['n'],
            ['n'],
            ['n'],
        ]);
        expect([en.lastStep, en.comingSteps].flatMap(placeholdersOf)).toEqual([]);
    });
});
