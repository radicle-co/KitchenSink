import { describe, expect, it } from 'vitest';

import { holdsDirectionControl, withoutInvisible } from '../invisibleCharacters.js';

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

describe('withoutInvisible', () => {
    it.each([...DIRECTION_CONTROLS, '\u00ad', '\u034f', '\u200b', '\u2060', '\ufeff', '\ufe0f', '\u{e0100}', '\u3164'])(
        'drops %j, as often as it stands',
        (hidden) => {
            expect(withoutInvisible(`${hidden}a${hidden}${hidden}b${hidden}`)).toBe('ab');
        },
    );

    // Persian and Hindi spell words with these two.
    it.each(['\u200c', '\u200d'])('keeps %j', (joiner) => {
        expect(withoutInvisible(`a${joiner}b`)).toBe(`a${joiner}b`);
    });
});
