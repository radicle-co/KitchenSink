/**
 * 003B-FR-064 and 016-FR-015f: the words that no user-facing string about rights may hold.
 *
 * Each entry is written out here as literal text, so that taking one out of the list fails its row.
 */
import { describe, expect, it } from 'vitest';

import { bannedCopyWordsIn } from '../bannedWords.js';

describe('bannedCopyWordsIn', () => {
    it.each([
        'copyright-free',
        'legally yours',
        'safe to publish',
        'we checked this',
        'verified',
        'approved',
        'royalty-free recipe',
    ])('finds %s', (entry) => {
        expect(bannedCopyWordsIn(`This is ${entry}, we say.`)).toEqual([entry]);
    });

    it.each([
        ['no separator', 'COPYRIGHTFREE'],
        ['a space', 'Copyright free'],
        ['a hyphen', 'copyright-free'],
        ['a no-break space', 'copyright\u00A0free'],
        ['a no-break hyphen', 'copyright\u2011free'],
    ])('matches an entry written with %s', (_name, text) => {
        expect(bannedCopyWordsIn(text)).toEqual(['copyright-free']);
    });

    it('matches the plural of the last part', () => {
        expect(bannedCopyWordsIn('Our royalty-free recipes')).toEqual(['royalty-free recipe']);
    });

    it.each(['unverified', 'verifiedly', 'preapproved', 'copyright. Free', 'legally, yours', ''])(
        'finds nothing in %j',
        (text) => {
            expect(bannedCopyWordsIn(text)).toEqual([]);
        },
    );

    it('gives every entry that a text holds, in the list order', () => {
        expect(bannedCopyWordsIn('Approved and legally yours')).toEqual(['legally yours', 'approved']);
    });
});
