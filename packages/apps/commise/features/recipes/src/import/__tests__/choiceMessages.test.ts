/**
 * The words of the public version (003B T109): the counts read as sentences, each `{token}` is one a screen can fill,
 * and no sentence says that the writing was stopped for the cook.
 */
import { fillTemplate, pluralOf, type PluralText } from '@commise/i18n';
import { describe, expect, it } from 'vitest';

import { importMessages } from '../messages.js';

const { choice } = importMessages.en;

/** Every string under `tree`, with its dotted path. */
function stringsOf(tree: object, prefix = ''): readonly (readonly [string, string])[] {
    return Object.entries(tree).flatMap(([name, value]: [string, string | object]) =>
        typeof value === 'string' ? [[`${prefix}${name}`, value] as const] : stringsOf(value, `${prefix}${name}.`),
    );
}

const ALLOWANCE_TAIL =
    'You can import again from 9:00. Nothing was saved. This recipe waits for you in To review in My recipes.';

describe('the words of the public version', () => {
    it.each<{ name: string; text: PluralText; one: string; other: string }>([
        {
            name: 'the private choice',
            text: choice.private.hint,
            one: 'Saved exactly as it is. Uses one of your 15 private recipes, and you have 1 left.',
            other: 'Saved exactly as it is. Uses one of your 15 private recipes, and you have 3 left.',
        },
        {
            name: 'both',
            text: choice.both.hint,
            one: 'Your copy stays just for you, and our version goes to everyone. Uses one of your 15 private recipes, and you have 1 left.',
            other: 'Your copy stays just for you, and our version goes to everyone. Uses one of your 15 private recipes, and you have 3 left.',
        },
        {
            name: 'the lines left out',
            text: choice.review.leftOut,
            one: 'You left out 1 line.',
            other: 'You left out 3 lines.',
        },
        {
            name: 'the things to look at',
            text: choice.flag.title,
            one: 'One thing to look at',
            other: '3 things to look at',
        },
        {
            name: 'the used-up allowance',
            text: choice.allowanceRefused.line,
            one: `You’ve used your import allowance of 1 recipe in 24 hours. ${ALLOWANCE_TAIL}`,
            other: `You’ve used your import allowance of 3 recipes in 24 hours. ${ALLOWANCE_TAIL}`,
        },
    ])('counts $name', ({ text, one, other }) => {
        const sentence = (count: number): string =>
            fillTemplate(pluralOf(text, count, 'en'), { count: String(count), limit: '15', time: '9:00' });

        expect(sentence(1)).toBe(one);
        expect(sentence(3)).toBe(other);
    });

    it('asks a screen for these values and no other', () => {
        const tokens = stringsOf(choice).flatMap(([key, text]) => {
            const found = text.match(/\{[^{}]*\}/gu);

            return found === null ? [] : [[key, found.join(' ')] as const];
        });

        expect(Object.fromEntries(tokens)).toEqual({
            'private.hint.one': '{limit} {count}',
            'private.hint.other': '{limit} {count}',
            'both.hint.one': '{limit} {count}',
            'both.hint.other': '{limit} {count}',
            'review.leftOut.one': '{count}',
            'review.leftOut.other': '{count}',
            'review.licence': '{licenceName}',
            'review.readyUntil': '{time}',
            'credit.written': '{cook}',
            'credit.basedOn': '{site}',
            'flag.title.other': '{count}',
            'flag.step': '{line}',
            'flag.allergen': '{ingredient}',
            'flag.added': '{line}',
            'full.line': '{limit}',
            'privateOnly.paidRecent': '{date}',
            'deadEnd.body': '{limit}',
            'refusedWord.mixedScripts': '{word}',
            'refusedWord.lookAlike': '{word}',
            'refusedWord.direction': '{word}',
            'refusedWord.hiddenInStep': '{count}',
            'refusedWord.field': '{word}',
            'allowanceRefused.line.one': '{count} {time}',
            'allowanceRefused.line.other': '{count} {time}',
            'done.private': '{title}',
            'done.public': '{title}',
            'done.both': '{title}',
        });
    });

    it('never says that we stopped', () => {
        expect(stringsOf(choice).filter(([, text]) => /we stopped/iu.test(text))).toEqual([]);
    });

    it('says who wrote the steps and who read and shared them', () => {
        expect(fillTemplate(choice.credit.written, { cook: 'Sam' })).toBe(
            'Steps written by Commise with AI, read and shared by Sam.',
        );
        expect(choice.credit.writtenNoCook).toBe('Steps written by Commise with AI, read and shared by a cook.');
    });

    it('says where a writing is kept when the cook leaves it', () => {
        expect(importMessages.en.leave.saved).toBe('Kept in To review in My recipes.');
    });
});
