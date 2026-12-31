/** `readingCopyOf` and `readingFormOf`: the copy of a text that the facts are read from. */
import { describe, expect, it } from 'vitest';

import { readingCopyOf, readingFormOf } from '../readingCopy.js';

describe('readingCopyOf', () => {
    it.each([
        ['a hidden character inside a measure', 'Bake 2\u200b5 min', 'Bake 25 min'],
        ['a Hangul filler', '2\u31645', '2 5'],
        ['letters that are two code points', 'cre\u0300me', 'cr\u00e8me'],
        ['an http link', 'See https://example.com/2024/05/12-butter-cake for photos', 'See for photos'],
        ['a link with the letters k and s', 'See https://example.com/cookies/2024/05/12-butter', 'See '],
        ['a link that a kana text touches', 'https://example.com/12を見て25 min', ' を見て25 min'],
        ['a www link', 'Read www.example.com/12, then', 'Read , then'],
        ['a link without a scheme', 'Read //example.com/5 now', 'Read now'],
        ['a link that ends at a bracket', '(http://a.example/1)2 g', '( )2 g'],
        ['a link that a long s touches, which is no ASCII letter', 'http://a.example/1\u017f', ' \u017f'],
        ['a full-width number straight after a link', 'http://a.example/x\uff11\uff10\uff10\uff47', ' 100g'],
        ['two slashes before a number', 'Flour//250 g', 'Flour//250 g'],
        ['two slashes before a volume', '2 cups//500 ml', '2 cups//500 ml'],
        ['two slashes before a decimal number', 'Flour//2.5 kg', 'Flour//2.5 kg'],
        ['a sentence with no space after its point', 'Bake 25.In a bowl mix 2 eggs', 'Bake 25.In a bowl mix 2 eggs'],
        ['full-width letters and signs', '\uff11\uff10\uff10\uff47 \uff17\uff10\uff05', '100g 70%'],
        ['a ring and a superscript zero', '180\u02daC 180\u2070C', '180°C 180°C'],
        ['a Cyrillic Es after a degree sign', '180 °\u0421 180° \u0421', '180 °C 180° C'],
        ['a Cyrillic Es alone', '\u0421 1', '\u0421 1'],
        ['a fraction sign, which stays one sign', '1\u00bd cups', '1\u00bd cups'],
        ['spaces of every kind as one', '180°\u00a0C  2\t3\u3000４', '180° C 2 3 4'],
        ['a full-width fraction with a wide space', '２\u3000１／２ l', '2 1/2 l'],
        ['line breaks, which stay', 'a\n  b\r\nc', 'a\n b\r\nc'],
        ['unit signs as their letters', '\u2113 \u3396 \u3397 \u338e \u338f \u339c \u339d', 'l ml dl mg kg mm cm'],
        ['a line separator, which stays', '25\u2028min', '25\u2028min'],
        ['a curled apostrophe', 'l\u2019huile', "l'huile"],
        ['a Cyrillic Es that starts a word', '180° \u0421мешать', '180° \u0421мешать'],
    ])('reads %s', (_label, text, copy) => {
        expect(readingCopyOf(text)).toBe(copy);
    });

    it('stays linear on a long run of two slashes and dotted names', () => {
        const text = `//${'a.'.repeat(50_000)}1 ${'/'.repeat(50_000)}`;
        const start = performance.now();

        readingCopyOf(text);

        expect(performance.now() - start).toBeLessThan(1_000);
    });
});

describe('readingFormOf', () => {
    it('keeps a link and still reads hidden and full-width characters', () => {
        expect(readingFormOf('www.\u200b\uff41.example')).toBe('www.a.example');
    });
});
