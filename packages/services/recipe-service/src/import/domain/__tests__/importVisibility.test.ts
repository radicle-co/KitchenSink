/**
 * Whether the visibility policy refuses an import item's requested visibility for the label its statement sets (ADR-0072 §9).
 *
 * The policy (`evaluateVisibility`) is the authority and is tested on its own; this pins the ONE seam the importer reads it
 * through, and the derived `visibilityRefused` issue the view shows. The mutations these rows catch: a Public request
 * allowed for any label (the `requested === 'public'` refusal in `visibilityRefusedFor`, which the "can never be public" rows
 * hit, `fromPerson` included), and a web link that is not a usable source let through. Judging a Private request against the
 * wrong label is not caught here: the policy's own tests carry it.
 *
 * The public web rows were REWRITTEN to the rule in force: a web recipe may be private on any plan, using a slot
 * (owner ruling 2026-10-29, ADR-0077 §6). They used to assert that it needed Premium and a substantive edit. The slot
 * itself is the save's question (ADR-0073), so this seam never refuses for want of one.
 */
import { describe, expect, it } from 'vitest';

import { makePrincipal } from '../../__fixtures__/importFixtures.js';
import { visibilityFactsOf, visibilityRefusedFor, type VisibilityFacts } from '../importVisibility.js';

const FREE: VisibilityFacts = { principalKind: 'real', containment: 'enforce', isPremium: false };
const PREMIUM: VisibilityFacts = { ...FREE, isPremium: true };
const BOOK = { kind: 'book', citation: 'Joy, p. 12' } as const;
const PAID = { kind: 'paid_site', citation: 'site' } as const;
const WEB = { kind: 'public_web', citation: 'https://example.com/r' } as const;
const MINE = { kind: 'authored' } as const;
const PERSON = { kind: 'fromPerson' } as const;
const OWN_SITE = { kind: 'public_web', citation: 'https://commise.app/r/1' } as const;

describe('visibilityFactsOf: the cook as the policy reads them', () => {
    it('reads the containment and the plan off the principal', () => {
        expect(visibilityFactsOf(makePrincipal())).toStrictEqual(FREE);
        expect(visibilityFactsOf(makePrincipal({ roles: ['premium'] }))).toStrictEqual(PREMIUM);
        expect(visibilityFactsOf(makePrincipal({ principalKind: 'test', containment: 'off' }))).toMatchObject({
            principalKind: 'test',
            containment: 'off',
        });
    });
});

describe('visibilityRefusedFor', () => {
    it.each([
        ['a book recipe can never be public', FREE, BOOK, 'public', true],
        ['a paid-site recipe can never be public', PREMIUM, PAID, 'public', true],
        ['a book recipe may be private on any plan', FREE, BOOK, 'private', false],
        ['a paid-site recipe may be private on any plan', FREE, PAID, 'private', false],
        // ⛔ ADR-0089: a web copy is private only. Judged as `imported_public` with NO kind it would read as the curator's
        // public-domain text, which may be public.
        ['⛔ a public web recipe can never be public (a web copy, ADR-0089)', FREE, WEB, 'public', true],
        ['…not even for a Premium cook', PREMIUM, WEB, 'public', true],
        ['⛔ a web statement whose link is not a usable source is refused either way', FREE, OWN_SITE, 'private', true],
        [
            '⛔ a public web recipe may be private for a free cook, with no edit (ADR-0077 §6)',
            FREE,
            WEB,
            'private',
            false,
        ],
        ['…and for a Premium cook', PREMIUM, WEB, 'private', false],
        // Rewritten for the provenance review (finding 7): this row said the cook's own recipe may be public on the import. Until
        // the paste import carries wordings and writes attestation rows, no import item may be saved Public, whatever its label:
        // a Public save would leave no record that the cook confirmed it. A choice of Public is REFUSED (nothing is saved or
        // changed behind the cook's back), and the cook can choose Private.
        ['⛔ your own recipe cannot be public on the import yet (no wording, no record)', FREE, MINE, 'public', true],
        ['…not even for a Premium cook', PREMIUM, MINE, 'public', true],
        [
            '…and not for a test principal on a stage that does not contain it',
            { ...FREE, principalKind: 'test', containment: 'off' },
            MINE,
            'public',
            true,
        ],
        ['⛔ a from-another-person recipe can never be public (ADR-0108)', FREE, PERSON, 'public', true],
        ['…not even for a Premium cook', PREMIUM, PERSON, 'public', true],
        ['a from-another-person recipe may be private on any plan', FREE, PERSON, 'private', false],
        ['…and for a Premium cook', PREMIUM, PERSON, 'private', false],
        ['your own recipe may be private', FREE, MINE, 'private', false],
        [
            '⛔ your own recipe private on the free plan: the slot is the save’s question, not this seam’s',
            FREE,
            MINE,
            'private',
            false,
        ],
        ['your own recipe private: the policy decides by the plan', PREMIUM, MINE, 'private', false],
    ] as const)('%s', (_name, facts, statement, requested, refused) => {
        expect(visibilityRefusedFor(facts, statement, requested)).toBe(refused);
    });

    it('refuses a contained test principal’s public item, as the create route does', () => {
        expect(
            visibilityRefusedFor({ principalKind: 'test', containment: 'enforce', isPremium: true }, MINE, 'public'),
        ).toBe(true);
    });
});
