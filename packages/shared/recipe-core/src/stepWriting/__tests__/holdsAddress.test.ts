import { describe, expect, it } from 'vitest';

import { holdsAddress } from '../holdsAddress.js';

describe('holdsAddress', () => {
    it.each([
        ['an http link', 'See http:x'],
        ['an https link', 'See HTTPS://kitchen now'],
        ['a mail link', 'mailto:a@b'],
        ['an IPv4 number', 'Open 192.168.1.1 now'],
        ['an IPv4 number that ends a sentence', 'Open 10.0.0.1.'],
        ['a full-width IPv4 number', 'Open １０．０．０．１'],
        ['a site', 'see evil.cooking'],
        ['a newer ending', 'see evil.zip'],
        ['a short host', 'open t.co now'],
        ['a site in capitals', 'see EVIL.COM'],
        ['a site with a path', 'evil.com/x'],
        ['a site after a double slash', '//evil.com'],
        ['a site with a hyphen', 'my-site.com'],
        ['a site with a hyphen after its ending', 'evil.com-recipes'],
        ['a site with a digit', 'evil2.com'],
        ['a site with a sentence stuck to it', 'evil.com.Then stir'],
        ['a full-width dot', 'evil\uff0ecom'],
        ['full-width letters and an ideographic full stop', '\uff45\uff56\uff49\uff4c\u3002\uff43\uff4f\uff4d'],
        ['a half-width ideographic full stop', 'evil\uff61com'],
        ['a soft hyphen in the ending', 'evil.c\u00adom'],
        ['a word joiner before the dot', 'evil\u2060.com'],
        ['a zero-width joiner before the dot', 'evil\u200d.com'],
        ['a zero-width joiner inside the ending', 'evil.c\u200dom'],
        ['capitals with an ideographic full stop', 'EVIL\u3002COM'],
        ['a name that ends in a mark, before a Latin ending and the next word', 'हिंदी.comपर देखें'],
        ['a name that ends in a digit, before a Latin ending and the next word', '料理24.comを見て'],
        ['a joiner in the name and one in the ending', 'ev\u200dil.c\u200com'],
        ['a name that ends in a digit, before a Cyrillic ending', 'см. пример24.рф'],
        ['a name that ends in a digit, before a Chinese ending', '见 料理24.中国'],
        ['a zero-width non-joiner inside the ending', 'evil.c\u200com'],
        ['a site inside Japanese text', '詳細はevil.comを見て'],
        ['a Japanese name with a Latin ending', '詳細は料理.comを見て'],
        ['an accented name inside Japanese text', '詳細はcafé.comを見て'],
        ['a Thai name with a Latin ending', 'ดูที่อาหาร.comนะ'],
        ['a Chinese ending', '见 料理.中国'],
        ['a Cyrillic ending', 'см. пример.рф'],
        ['a Devanagari name and ending', 'देखें हिंदी.भारत'],
        ['an ending written in ASCII code', 'evil.xn--p1ai'],
        // A forgotten space has the shape of a site, because `in` and `es` are real endings. It costs one retry.
        ['a forgotten space before "In"', 'Stir.In a bowl, mix.'],
        ['the Italian "p.es."', 'Aggiungi, p.es. del burro.'],
    ])('finds %s', (_what, text) => {
        expect(holdsAddress(text)).toBe(true);
    });

    it.each([
        '',
        'Mix well. Then bake.',
        'Add 1.5ml of oil.',
        'Weigh 2.5kg.',
        'Let it cool...It will set.',
        'Serve at 8 a.m.',
        'z.B. 5 Min.',
        'q.b.',
        'c.à.s. de sucre',
        '1.5cm',
        'т.е.',
        't.ex.',
        'U.S.',
        '0.5cmに切る',
        '混ぜる。Mix',
        '2 cups//500 ml',
        'Bake at 1.2.3 then.',
        'مخلوط می\u200cکنیم.',
        'Cook 1:30.',
        'See 1.2.3.4.5 there.',
    ])('reads %j', (text) => {
        expect(holdsAddress(text)).toBe(false);
    });
});
