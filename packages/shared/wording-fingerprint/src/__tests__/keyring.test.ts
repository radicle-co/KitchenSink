import { describe, expect, it } from 'vitest';

import { FingerprintKeyError, isFingerprintKeyError, keyOfVersion, newestKeyOf } from '../keyring.js';

const FIRST = 'a'.repeat(43);
const SECOND = 'B7'.repeat(32);
/** A marker inside every bad key and text, so a leak of any part of them is found. */
const PLANTED = 'PLANTEDsecret';

/** The error a call throws. */
function thrownBy(call: () => unknown): FingerprintKeyError {
    try {
        call();
    } catch (error) {
        if (isFingerprintKeyError(error)) {
            return error;
        }

        throw error;
    }

    throw new Error('nothing was thrown');
}

/** Everything an error carries, as a log or an error report would read it. */
function written(error: Error): string {
    return [error.message, error.stack ?? '', String(error.cause), JSON.stringify(error)].join('\n');
}

describe('keyOfVersion', () => {
    it('gives the key of the asked version with its version', () => {
        const text = JSON.stringify({ 1: FIRST, 2: SECOND });

        expect(keyOfVersion(text, 1)).toEqual({ keyVersion: 1, key: FIRST });
        expect(keyOfVersion(text, 2)).toEqual({ keyVersion: 2, key: SECOND });
    });

    it('takes 43 letters and digits', () => {
        expect(keyOfVersion(JSON.stringify({ 1: 'Az09'.repeat(10) + 'xyz' }), 1).key).toHaveLength(43);
    });

    it.each([
        ['42 characters', PLANTED.padEnd(42, 'x')],
        ['43 with a hyphen', `${PLANTED.padEnd(42, 'x')}-`],
        ['a trailing newline', `${PLANTED.padEnd(43, 'x')}\n`],
        ['a number', 1234],
    ])('refuses %s as malformed, without the text', (_name, key) => {
        const error = thrownBy(() => keyOfVersion(JSON.stringify({ 1: key }), 1));

        expect(error.reason).toBe('malformedKey');
        expect(written(error)).not.toContain(PLANTED);
    });

    it.each([
        ['text that is not JSON', `{"1": "${PLANTED}`],
        ['a bare key', PLANTED],
        ['an array', JSON.stringify([FIRST, FIRST])],
        ['null', 'null'],
        ['a string', JSON.stringify(PLANTED)],
    ])('refuses %s as not a JSON object, without the text', (_name, text) => {
        const error = thrownBy(() => keyOfVersion(text, 1));

        expect(error.reason).toBe('notJson');
        expect(written(error)).not.toContain(PLANTED);
    });

    it('answers a version that is not there as missing, never with another key', () => {
        const error = thrownBy(() => keyOfVersion(JSON.stringify({ 1: `${PLANTED}${FIRST}` }), 2));

        expect(error.reason).toBe('versionMissing');
        expect(written(error)).not.toContain(PLANTED);
    });
});

describe('newestKeyOf', () => {
    it('takes the highest version by number, not by text', () => {
        expect(newestKeyOf(JSON.stringify({ 9: FIRST, 10: SECOND }))).toEqual({ keyVersion: 10, key: SECOND });
    });

    it('does not fall back to an older key when the newest is malformed', () => {
        expect(thrownBy(() => newestKeyOf(JSON.stringify({ 1: FIRST, 2: 'short' }))).reason).toBe('malformedKey');
    });

    it.each([['{}'], [JSON.stringify({ current: FIRST, '01': FIRST, '0': FIRST })]])(
        'answers %s, which names no version, as missing',
        (text) => {
            expect(thrownBy(() => newestKeyOf(text)).reason).toBe('versionMissing');
        },
    );
});
