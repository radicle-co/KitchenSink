/**
 * The read rule's five terms must survive every later replacement of `recipe_held_from_readers`: the correction hold, the
 * cook's source evidence, the private-only key, the from-person call (or its wrapper) and the wording hold. A migration
 * that rewrites the body from an older copy would drop one, and a recipe the cook was told is hidden would be readable
 * again. The newest definition in the ordered migrations is the one the database runs, so it is the one this guard reads.
 *
 * Limit, stated: the guard sees words in the body's CODE (comments and string literals blanked). A neutralised term such as
 * `false AND recipe_is_from_person(r.id)` or `AND NOT r.wording_hold` passes here, and the LOCAL e2e truth table
 * (`recipeHeldFromReaders.e2e.test.ts`) is what catches it. The function's attributes (STABLE, PARALLEL SAFE and its
 * search path) are outside the body, so only that suite sees them.
 *
 * ✅ THE FIX FOR A FAILURE: keep the lost term in the new body, beside the ones it joins (ADR-0106, ADR-0102).
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { newestHeldFromReadersBody, type NamedSql } from './heldFromReadersBody.js';
import { repoRoot } from './serviceSources.js';

const TERM_BODY = '$$ BEGIN RETURN a OR recipe_is_from_person(r.id); END $$';
const NO_TERM_BODY = '$$ BEGIN RETURN a OR b; END $$';
const create = (body: string, name = 'recipe_held_from_readers') =>
    `CREATE OR REPLACE FUNCTION ${name}(r recipes) RETURNS boolean AS ${body} LANGUAGE plpgsql;`;

const WRAPPER = 'recipe_from_person_unpermitted';
const wrapperFile = (body: string, name = '0099.sql'): NamedSql => ({ name, text: create(body, WRAPPER) });
const callsWrapper = (name = '0100.sql'): NamedSql => ({
    name,
    text: create(`$$ BEGIN RETURN a OR ${WRAPPER}(r.id); END $$`),
});

const keeps = (files: readonly NamedSql[]): boolean => newestHeldFromReadersBody(files)?.keeps.fromPerson === true;

/** Each of the other terms as the read rule writes it. */
const TERMS = {
    correctionHold: 'coalesce(r.source_correction_hold, false)',
    cookEvidence: 'recipe_has_cook_source_evidence(r.id)',
    privateOnlyKey:
        "(r.source_type || ':' || coalesce(r.source_kind, '')) IN (SELECT jsonb_array_elements_text(private_only_keys))",
    fromPerson: 'recipe_is_from_person(r.id)',
    wordingHold: 'coalesce(r.wording_hold, false)',
} as const;

type Term = keyof typeof TERMS;

const ALL_KEPT = {
    correctionHold: true,
    cookEvidence: true,
    privateOnlyKey: true,
    fromPerson: true,
    wordingHold: true,
};

/** A newest definition that holds every term, with `term` written as `instead`. */
const bodyWith = (term: Term, instead: string): readonly NamedSql[] => {
    const terms = Object.entries(TERMS).map(([name, sql]) => (name === term ? instead : sql));

    return [{ name: '0112.sql', text: create(`$$ SELECT ${terms.join(' OR ')} $$`) }];
};

describe('the detector: one fixture per way the term can be lost', () => {
    it.each<[string, readonly NamedSql[], boolean]>([
        ['the newest definition lacks the term', [{ name: '0098.sql', text: create(NO_TERM_BODY) }], false],
        ['the newest definition has the term', [{ name: '0100.sql', text: create(TERM_BODY) }], true],
        [
            'an older file has it and the newest lacks it (the newest wins, not any file)',
            [
                { name: '0100.sql', text: create(TERM_BODY) },
                { name: '0101.sql', text: create(NO_TERM_BODY) },
            ],
            false,
        ],
        [
            'files are ordered by name, not by the order given',
            [
                { name: '0101.sql', text: create(TERM_BODY) },
                { name: '0100.sql', text: create(NO_TERM_BODY) },
            ],
            true,
        ],
        [
            'an ALTER ... PARALLEL SAFE line is present but the body lacks the term',
            [
                {
                    name: '0100.sql',
                    text: `${create(NO_TERM_BODY)}\nALTER FUNCTION recipe_held_from_readers(recipes) PARALLEL SAFE; -- recipe_is_from_person(r.id)`,
                },
            ],
            false,
        ],
        [
            'the term is only in a -- comment in the body',
            [{ name: '0100.sql', text: create('$$ BEGIN RETURN a; -- recipe_is_from_person(r.id)\nEND $$') }],
            false,
        ],
        [
            'the term is only in a block comment in the body',
            [{ name: '0100.sql', text: create('$$ BEGIN RETURN a; /* recipe_is_from_person(r.id) */ END $$') }],
            false,
        ],
        [
            'the term is only in a sibling statement',
            [{ name: '0100.sql', text: `${create(NO_TERM_BODY)}\nSELECT recipe_is_from_person(x);` }],
            false,
        ],
        [
            'the function is schema-qualified and lacks the term',
            [{ name: '0100.sql', text: create(NO_TERM_BODY, 'public.recipe_held_from_readers') }],
            false,
        ],
        [
            'the function is schema-qualified and has the term',
            [{ name: '0100.sql', text: create(TERM_BODY, 'public.recipe_held_from_readers') }],
            true,
        ],
        [
            'the name is quoted and lacks the term',
            [{ name: '0100.sql', text: create(NO_TERM_BODY, '"recipe_held_from_readers"') }],
            false,
        ],
        [
            'a named dollar tag with the term passes',
            [{ name: '0100.sql', text: create('$body$ BEGIN RETURN a OR recipe_is_from_person(r.id); END $body$') }],
            true,
        ],
        [
            'the term is only in a string literal',
            [{ name: '0100.sql', text: create("$$ BEGIN RETURN 'recipe_is_from_person(r.id)'; END $$") }],
            false,
        ],
        [
            'a DROP after the newest CREATE leaves no definition',
            [
                { name: '0100.sql', text: create(TERM_BODY) },
                { name: '0101.sql', text: 'DROP FUNCTION IF EXISTS recipe_held_from_readers(recipes);' },
            ],
            false,
        ],
        [
            'a RENAME after the newest CREATE leaves no definition',
            [
                { name: '0100.sql', text: create(TERM_BODY) },
                { name: '0101.sql', text: 'ALTER FUNCTION recipe_held_from_readers(recipes) RENAME TO other_name;' },
            ],
            false,
        ],
    ])('%s', (_label, files, expected) => {
        expect(keeps(files)).toBe(expected);
    });

    it('answers undefined when no migration defines the function', () => {
        expect(newestHeldFromReadersBody([{ name: '0001.sql', text: 'SELECT 1;' }])).toBeUndefined();
    });
});

describe('the detector: the wrapper of the attestation', () => {
    it.each<[string, readonly NamedSql[], boolean]>([
        ['the wrapper keeps the from-person call', [wrapperFile(TERM_BODY), callsWrapper()], true],
        ['the wrapper lacks the from-person call', [wrapperFile(NO_TERM_BODY), callsWrapper()], false],
        ['the wrapper is never created', [callsWrapper()], false],
        [
            'the newest wrapper lacks the call that an older one had',
            [wrapperFile(TERM_BODY), callsWrapper(), wrapperFile(NO_TERM_BODY, '0101.sql')],
            false,
        ],
        [
            'the wrapper is dropped after its newest CREATE',
            [wrapperFile(TERM_BODY), callsWrapper(), { name: '0101.sql', text: `DROP FUNCTION ${WRAPPER}(uuid);` }],
            false,
        ],
        [
            'the call is only in a comment inside the wrapper',
            [wrapperFile('$$ BEGIN RETURN a; -- recipe_is_from_person(r.id)\nEND $$'), callsWrapper()],
            false,
        ],
        ['a direct from-person call needs no wrapper', [{ name: '0100.sql', text: create(TERM_BODY) }], true],
    ])('%s', (_label, files, expected) => {
        expect(keeps(files)).toBe(expected);
    });
});

describe('the detector: each other term', () => {
    it('passes a body with every term', () => {
        expect(newestHeldFromReadersBody(bodyWith('fromPerson', TERMS.fromPerson))?.keeps).toStrictEqual(ALL_KEPT);
    });

    it('counts the wrapper of the attestation for the from-person term', () => {
        const files = [...bodyWith('fromPerson', `${WRAPPER}(r.id)`), wrapperFile(TERM_BODY)];

        expect(newestHeldFromReadersBody(files)?.keeps).toStrictEqual(ALL_KEPT);
    });

    it('loses privateOnlyKey when the body never reads the bound keys', () => {
        const files = bodyWith('privateOnlyKey', "(r.source_type || ':' || coalesce(r.source_kind, '')) IN ('a:b')");

        expect(newestHeldFromReadersBody(files)?.keeps).toStrictEqual({ ...ALL_KEPT, privateOnlyKey: false });
    });

    it.each(
        (['correctionHold', 'cookEvidence', 'privateOnlyKey', 'wordingHold'] as const).flatMap((term) => [
            [term, 'missing', 'false'] as const,
            [term, 'only in a -- comment', `false -- ${TERMS[term]}\n`] as const,
            [term, 'only in a string literal', `'${TERMS[term].replaceAll("'", "''")}' = ''`] as const,
        ]),
    )('loses %s when it is %s', (term, _how, instead) => {
        expect(newestHeldFromReadersBody(bodyWith(term, instead))?.keeps).toStrictEqual({ ...ALL_KEPT, [term]: false });
    });
});

describe('the real migrations', () => {
    it('the newest definition of recipe_held_from_readers keeps the five terms', () => {
        const dir = path.join(repoRoot, 'packages/services/recipe-service/src/database/migrations');
        const files = readdirSync(dir)
            .filter((file) => file.endsWith('.sql'))
            .map((file) => ({ name: file, text: readFileSync(path.join(dir, file), 'utf8') }));

        expect(newestHeldFromReadersBody(files)).toMatchObject({ keeps: ALL_KEPT });
    });
});
