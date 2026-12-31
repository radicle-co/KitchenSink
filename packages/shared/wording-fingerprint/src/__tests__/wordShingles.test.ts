/**
 * Runs of words, their fingerprint and the two measures. The hash is a stand-in that numbers each distinct message, so
 * a test can read what was hashed.
 */
import { describe, expect, it } from 'vitest';

import {
    containment,
    fingerprint,
    isFingerprintMismatchError,
    jaccard,
    stepsText,
    titleHash,
    type Fingerprint,
    type KeyedHasher,
} from '../wordShingles.js';

/** A hasher that records each message and numbers each distinct one. */
function makeHasher(keyVersion = 1): KeyedHasher & { readonly messages: string[] } {
    const ids = new Map<string, bigint>();
    const messages: string[] = [];

    return {
        keyVersion,
        messages,
        hash: (message) => {
            messages.push(message);
            const id = ids.get(message) ?? BigInt(ids.size + 1);

            ids.set(message, id);

            return id;
        },
    };
}

/** 20 words that stay different from each other in the comparison form. */
const WORDS = 'ash bay cod dew eel fat gum ham jam kale lard mace nut oats pea rue sage tea veal yam'.split(' ');

const sharedCount = (a: Fingerprint, b: Fingerprint): number =>
    [...a.hashes].filter((value) => b.hashes.has(value)).length;

describe('stepsText', () => {
    it('joins the steps with one line feed, an empty step included', () => {
        expect(stepsText(['Mix', '', 'Bake'])).toBe('Mix\n\nBake');
    });
});

describe('fingerprint', () => {
    it('hashes each run of the comparison words, joined by one space, across sentences', () => {
        const hasher = makeHasher();

        fingerprint('Add salt. Then stir!', 2, hasher);

        expect(hasher.messages).toEqual(['add salt', 'salt then', 'then stlr']);
    });

    it('names its format, key version and run size', () => {
        expect(fingerprint('a b c', 2, makeHasher(3))).toMatchObject({ formatVersion: 1, keyVersion: 3, size: 2 });
    });

    it('gives one hash for each run of 20 different words', () => {
        expect(fingerprint(WORDS.join(' '), 5, makeHasher()).hashes.size).toBe(16);
    });

    it('changes only the runs that hold a changed word', () => {
        const hasher = makeHasher();
        const before = fingerprint(WORDS.join(' '), 5, hasher);
        const after = fingerprint(WORDS.map((word, at) => (at === 9 ? 'plum' : word)).join(' '), 5, hasher);

        expect(sharedCount(before, after)).toBe(11);
        expect(after.hashes.size).toBe(16);
    });

    it('gives the same set for capitals, a comma and a soft hyphen', () => {
        const hasher = makeHasher();
        const plain = fingerprint(WORDS.join(' '), 5, hasher);
        const dressed = ['Ash,', 'bay', 'cod', 'd\u00adew', ...WORDS.slice(4)].join(' ');

        expect(fingerprint(dressed, 5, hasher).hashes).toEqual(plain.hashes);
    });

    it.each([
        ['first', ['bay', 'ash', ...WORDS.slice(2)]],
        ['last', [...WORDS.slice(0, 18), 'yam', 'veal']],
    ])('changes the set when the %s two words change places', (_end, words) => {
        const hasher = makeHasher();

        expect(fingerprint(words.join(' '), 5, hasher).hashes).not.toEqual(
            fingerprint(WORDS.join(' '), 5, hasher).hashes,
        );
    });

    it('counts a repeated run once', () => {
        expect(fingerprint('a b a b a b', 2, makeHasher()).hashes.size).toBe(2);
    });

    it.each([
        [4, true],
        [5, false],
        [6, false],
    ])('marks a text of %i words at size 5 as short: %s', (count, short) => {
        const result = fingerprint(WORDS.slice(0, count).join(' '), 5, makeHasher());

        expect(result.shortText).toBe(short);
    });

    it('gives a short text one run of all its words', () => {
        const hasher = makeHasher();

        expect(fingerprint('ash bay', 5, hasher).hashes.size).toBe(1);
        expect(hasher.messages).toEqual(['ash bay']);
    });

    it('gives a text with no word no run, and marks it short', () => {
        expect(fingerprint(' ,. ', 1, makeHasher())).toMatchObject({ shortText: true, hashes: new Set() });
    });

    it('takes any whole size from 1', () => {
        expect(fingerprint(WORDS.join(' '), 1, makeHasher()).hashes.size).toBe(20);
        expect(fingerprint(WORDS.join(' '), 7, makeHasher()).hashes.size).toBe(14);
    });

    it.each([0, -1, 1.5, Number.NaN])('refuses the size %s', (size) => {
        expect(() => fingerprint('a b c', size, makeHasher())).toThrow(RangeError);
    });
});

describe('jaccard and containment', () => {
    const hasher = makeHasher();
    const source = fingerprint(WORDS.join(' '), 5, hasher);
    const sentence = fingerprint(WORDS.slice(3, 11).join(' '), 5, hasher);
    const other = fingerprint('one two three four five six', 5, hasher);

    it('gives containment 1 for a sentence copied whole, and not the other way round', () => {
        expect(containment(sentence, source)).toBe(1);
        expect(containment(source, sentence)).toBe(4 / 16);
    });

    it('gives 1 for a copied run of exactly the size', () => {
        expect(containment(fingerprint(WORDS.slice(0, 5).join(' '), 5, hasher), source)).toBe(1);
    });

    it('gives the shared part of the union for jaccard', () => {
        expect(jaccard(sentence, source)).toBe(4 / 16);
        expect(jaccard(source, sentence)).toBe(4 / 16);
    });

    it('counts the shared runs when neither text stands whole in the other', () => {
        const changed = fingerprint(WORDS.map((word, at) => (at === 9 ? 'plum' : word)).join(' '), 5, hasher);

        expect(jaccard(source, changed)).toBeCloseTo(11 / 21, 10);
        expect(containment(changed, source)).toBe(11 / 16);
    });

    it('gives 0 when no run is shared', () => {
        expect(containment(other, source)).toBe(0);
        expect(jaccard(other, source)).toBe(0);
    });

    const short = fingerprint('ash bay cod dew', 5, hasher);
    const empty: Fingerprint = { ...source, hashes: new Set() };

    it.each([
        ['a short first side', short, source],
        ['a short second side', source, short],
        ['an empty first side', empty, source],
        ['an empty second side', source, empty],
    ])('gives no number for %s', (_name, a, b) => {
        expect(containment(a, b)).toBeUndefined();
        expect(jaccard(a, b)).toBeUndefined();
    });
});

describe('fingerprints that cannot be compared', () => {
    const base = fingerprint(WORDS.join(' '), 5, makeHasher());
    const nothing: Fingerprint = { ...base, shortText: true, hashes: new Set() };

    const refusal = (run: () => unknown): unknown => {
        try {
            run();
        } catch (error) {
            return error;
        }

        return undefined;
    };

    it.each([
        ['key version', { keyVersion: 2 }],
        ['format', { formatVersion: 2 }],
        ['run size', { size: 2 }],
    ])('are refused by both measures when the %s differs, also with no hash', (_name, change) => {
        for (const side of [base, nothing]) {
            const otherSide: Fingerprint = { ...side, ...change };

            expect(isFingerprintMismatchError(refusal(() => jaccard(side, otherSide)))).toBe(true);
            expect(isFingerprintMismatchError(refusal(() => containment(side, otherSide)))).toBe(true);
        }
    });

    it('does not take another error for a mismatch', () => {
        expect(isFingerprintMismatchError(new Error('x'))).toBe(false);
    });
});

describe('titleHash', () => {
    it('hashes all the words of the title as one message', () => {
        const hasher = makeHasher();

        titleHash('Grandma\u2019s Tomato Soup', hasher);

        expect(hasher.messages).toEqual(['grandma s tomato soup']);
    });

    it('gives every title without a word the same hash, so a consumer looks for a word first', () => {
        const hasher = makeHasher();

        expect(titleHash('!!!', hasher)).toBe(titleHash('\ud83c\udf72', hasher));
        expect(hasher.messages).toEqual(['', '']);
    });
});
