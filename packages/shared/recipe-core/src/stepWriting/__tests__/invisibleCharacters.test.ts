import { describe, expect, it } from 'vitest';

import {
    holdsControlCharacter,
    holdsDirectionControl,
    withoutInvisible,
    withoutJoiners,
} from '../invisibleCharacters.js';

/** The bidirectional controls a public text may never hold. */
const DIRECTION_CONTROLS = [
    '\u061c',
    '\u200e',
    '\u200f',
    '\u202a',
    '\u202b',
    '\u202c',
    '\u202d',
    '\u202e',
    '\u2066',
    '\u2067',
    '\u2068',
    '\u2069',
];

describe('holdsDirectionControl', () => {
    it.each(DIRECTION_CONTROLS)('finds %j', (control) => {
        expect(holdsDirectionControl(`Stir${control} well.`)).toBe(true);
    });

    it.each(['', 'Stir well.', 'a\u200cb', 'a\u200db', 'a\u200bb', 'a\u00adb', 'a\u2065b', 'a\u202fb'])(
        'does not take %j for one',
        (text) => {
            expect(holdsDirectionControl(text)).toBe(false);
        },
    );
});

describe('holdsControlCharacter', () => {
    it.each(['\u0000', '\u001b', '\u0085', '\u007f', '\ud800', '\udc00', '\ufff9', '\ufffb'])('finds %j', (control) => {
        expect(holdsControlCharacter(`Stir${control} well.`)).toBe(true);
    });

    it.each(['', 'a\nb', 'a\r\nb', 'a\tb', 'Stir \u{1f373}', '食べる ½ 350°F', 'a\ufffcb'])(
        'does not take %j for one',
        (text) => {
            expect(holdsControlCharacter(text)).toBe(false);
        },
    );
});

describe('withoutInvisible', () => {
    it.each([...DIRECTION_CONTROLS, '\u00ad', '\u034f', '\u200b', '\u2060', '\ufeff', '\ufe0f', '\u{e0100}'])(
        'drops %j, as often as it stands',
        (hidden) => {
            expect(withoutInvisible(`${hidden}a${hidden}${hidden}b${hidden}`)).toBe('ab');
        },
    );

    // A Hangul filler shows as a blank, so it parts what stands beside it.
    it.each(['\u115f', '\u1160', '\u3164', '\uffa0'])('makes %j a space', (filler) => {
        expect(withoutInvisible(`2${filler}1/2`)).toBe('2 1/2');
        expect(withoutInvisible(`a${filler}b${filler}c`)).toBe('a b c');
    });

    // Persian and Hindi spell words with these two.
    it.each(['\u200c', '\u200d'])('keeps %j', (joiner) => {
        expect(withoutInvisible(`a${joiner}b`)).toBe(`a${joiner}b`);
    });
});

describe('withoutJoiners', () => {
    it('drops U+200C and U+200D, and nothing else', () => {
        expect(withoutJoiners('a\u200cb\u200dc\u00add')).toBe('abc\u00add');
    });
});
