/** The request bodies of `POST /api/v1/users/me/age-assurance` that the schema and the route tests share. */

/** The longest language tag the rules admit: 35 characters. */
export const LONGEST_LOCALE = 'en-abcdefgh-abcdefgh-abcdefgh-abcde';

/** A body the route takes. */
export const AGE_REQUEST = Object.freeze({ floor: 16, wordingVersion: 'ageConfirm.v1', locale: 'de' });

/** Each body the route refuses, as what it changes in {@link AGE_REQUEST}. */
export const REFUSED_AGE_REQUESTS: ReadonlyArray<readonly [string, Readonly<Record<string, unknown>>]> = [
    ['the floor 13', { floor: 13 }],
    ['the floor 18', { floor: 18 }],
    ['the floor as text', { floor: '16' }],
    ['no floor', { floor: undefined }],
    ['another wording', { wordingVersion: 'ageConfirm.v2' }],
    ['no wording', { wordingVersion: undefined }],
    ['an empty language', { locale: '' }],
    ['a language of one letter', { locale: 'd' }],
    ['a language of 36 characters', { locale: `${LONGEST_LOCALE}f` }],
    ['a language with another sign', { locale: 'de!' }],
    ['a language with a line break', { locale: 'en\n' }],
    ['no language', { locale: undefined }],
    ['a field it does not know, another account', { userId: '01HZZAGEUSERB0000000000000' }],
];
