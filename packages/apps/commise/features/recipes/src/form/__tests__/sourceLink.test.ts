/**
 * `sourceLink.ts`: the editor's one reading of the Source field (ADR-0089). Written FROM the blueprint's state table, so
 * each case names the behaviour the cook sees, not the function that makes it.
 */
import {
    extractSourceLink,
    RecipeSourceType,
    RecipeStatus,
    RecipeVisibility,
    UNRECOGNISED_SOURCE_KIND,
    UNRECOGNISED_STATEMENT_KIND,
} from '@kitchensink/recipe-core';
import { describe, expect, it } from 'vitest';

import { makeRecipeDetail, makeRecipeFormValues } from '../../__fixtures__/index.js';
import { recipeActionMessages } from '../../actions/messages.js';
import { publicRefusalLineOf, publicRefusalOf } from '../../actions/publicRefusal.js';
import {
    derivedVisibility,
    publicRefusalInForce,
    draftPrivateRule,
    draftPublicFactsOf,
    draftSourceOf,
    isLinkOnly,
    lockedAnswerLabel,
    pastedSourcePlanOf,
    publicHeldOf,
    sourceRowOf,
    sourceStatementOf,
    type SourceRowModel,
} from '../sourceLink.js';
import type { RowAnswer } from '../../editor/statementStore.js';

const ALLRECIPES = 'https://www.allrecipes.com/recipe/1/soup/';
const withLink = (sourceLink: string, over = {}) => makeRecipeFormValues({ sourceLink, ...over });
/** The first-publish instant a published recipe always carries. The lock reads none of it (ADR-0093 section 8). */
const FIRST = '2026-11-01T00:00:00.000Z';
const CLONE_OF = '00000000-0000-4000-8000-0000000000c1';
const neverPublished = (over = {}) => makeRecipeDetail({ status: RecipeStatus.DRAFT, ...over });
const webCopy = (over = {}) =>
    makeRecipeDetail({
        sourceType: RecipeSourceType.IMPORTED_PUBLIC,
        sourceKind: 'public_web',
        sourceUrl: ALLRECIPES,
        visibility: RecipeVisibility.PRIVATE,
        status: RecipeStatus.DRAFT,
        ...over,
    });

describe('draftSourceOf', () => {
    it('reads no link as none', () => {
        expect(draftSourceOf(makeRecipeFormValues())).toEqual({ kind: 'none' });
        expect(draftSourceOf(withLink('   '))).toEqual({ kind: 'none' });
    });

    it('proves a web link and names its site', () => {
        expect(draftSourceOf(withLink(ALLRECIPES))).toEqual({
            kind: 'link',
            link: { url: ALLRECIPES, site: 'allrecipes.com' },
        });
    });

    it('refuses text that is not a web link, and our own site', () => {
        expect(draftSourceOf(withLink('soup'))).toEqual({ kind: 'refused', reason: 'invalid' });
        expect(draftSourceOf(withLink('https://www.commise.app/en-US/recipes/1'))).toEqual({
            kind: 'refused',
            reason: 'ownSite',
        });
    });

    it('refuses an old Commise link with the /en/ locale a cook may still have saved', () => {
        expect(draftSourceOf(withLink('https://www.commise.app/en/recipes/1'))).toEqual({
            kind: 'refused',
            reason: 'ownSite',
        });
    });
});

describe('publicHeldOf', () => {
    it('is false before the first save, and for a recipe holding no source', () => {
        expect(publicHeldOf(makeRecipeFormValues(), undefined)).toBe(false);
        expect(publicHeldOf(makeRecipeFormValues(), makeRecipeDetail())).toBe(false);
    });

    it('is true when the server says the recipe is held, whatever the draft says', () => {
        expect(publicHeldOf(makeRecipeFormValues(), makeRecipeDetail({ publicNeedsCheck: true }))).toBe(true);
        expect(publicHeldOf(withLink(ALLRECIPES), makeRecipeDetail({ publicNeedsCheck: true }))).toBe(true);
    });

    it('is true for a stored web source whose draft source was removed: the source stays on record', () => {
        expect(publicHeldOf(makeRecipeFormValues(), webCopy())).toBe(true);
        expect(publicHeldOf(withLink('   '), webCopy())).toBe(true);
    });

    it('is false while the draft still holds the stored link (the link rule answers, not this one)', () => {
        expect(publicHeldOf(withLink(ALLRECIPES), webCopy())).toBe(false);
    });

    it('is true for a stored book source with no draft source', () => {
        expect(
            publicHeldOf(
                makeRecipeFormValues(),
                makeRecipeDetail({ sourceType: RecipeSourceType.IMPORTED_PHYSICAL, sourceKind: 'book' }),
            ),
        ).toBe(true);
    });
});

describe('derivedVisibility', () => {
    it('is Private for a recipe the stored source holds out of Public, though the cook chose Public', () => {
        const values = makeRecipeFormValues({ visibility: RecipeVisibility.PUBLIC });

        expect(derivedVisibility(values, webCopy())).toBe(RecipeVisibility.PRIVATE);
        expect(derivedVisibility(values, makeRecipeDetail({ publicNeedsCheck: true }))).toBe(RecipeVisibility.PRIVATE);
        expect(derivedVisibility(values, makeRecipeDetail())).toBe(RecipeVisibility.PUBLIC);
    });

    it('is Private for a draft with a source link, whatever the cook chose', () => {
        expect(derivedVisibility(withLink(ALLRECIPES, { visibility: RecipeVisibility.PUBLIC }), undefined)).toBe(
            RecipeVisibility.PRIVATE,
        );
    });

    it('is the cook’s choice with no link, so removing the link restores it', () => {
        expect(derivedVisibility(makeRecipeFormValues({ visibility: RecipeVisibility.PUBLIC }), undefined)).toBe(
            RecipeVisibility.PUBLIC,
        );
    });

    it('is the cook’s choice while the text is not yet a link', () => {
        expect(derivedVisibility(withLink('https://', { visibility: RecipeVisibility.PUBLIC }), undefined)).toBe(
            RecipeVisibility.PUBLIC,
        );
    });
});

describe('draftPrivateRule: the rule follows the DRAFT’s source', () => {
    it('is private only for a never-saved draft with a link (label and kind both come from the draft)', () => {
        expect(draftPrivateRule(withLink(ALLRECIPES), undefined)).toBe('privateOnly');
    });

    it('is slots for a never-saved draft with no link', () => {
        expect(draftPrivateRule(makeRecipeFormValues(), undefined)).toBe('slots');
    });

    it('goes back to slots when the cook removes the source of a stored web copy', () => {
        expect(draftPrivateRule(makeRecipeFormValues(), webCopy())).toBe('slots');
    });

    it('stays private only for a stored web copy that still has its link', () => {
        expect(draftPrivateRule(withLink(ALLRECIPES), webCopy())).toBe('privateOnly');
    });

    it('keeps a book recipe private only, and the curator’s public-domain text on slots', () => {
        const book = neverPublished({ sourceType: RecipeSourceType.IMPORTED_PHYSICAL, sourceKind: 'book' });
        const curator = neverPublished({ sourceType: RecipeSourceType.IMPORTED_PUBLIC });

        expect(draftPrivateRule(makeRecipeFormValues(), book)).toBe('privateOnly');
        expect(draftPrivateRule(makeRecipeFormValues(), curator)).toBe('slots');
    });

    it('judges a "from another person" recipe by its stored facts, whatever the field holds: a typed link does not make it private only', () => {
        const person = neverPublished({ statementKind: 'fromPerson' });

        expect(draftPrivateRule(withLink(ALLRECIPES), person)).toBe('slots');
        expect(draftPrivateRule(makeRecipeFormValues(), person)).toBe('slots');
    });
});

describe('sourceStatementOf: what the wire carries', () => {
    it('sends no statement for a "from another person" recipe, so a checkpoint never meets the lock', () => {
        const person = neverPublished({ statementKind: 'fromPerson' });

        expect(sourceStatementOf(makeRecipeFormValues(), person)).toBeUndefined();
        expect(sourceStatementOf(withLink(ALLRECIPES), person)).toBeUndefined();
    });

    it('create: a link that parses is sent as the citation, re-serialised', () => {
        expect(sourceStatementOf(withLink(`  ${ALLRECIPES}.`), undefined)).toEqual({
            kind: 'public_web',
            citation: ALLRECIPES,
        });
    });

    /** Rewrites the earlier tests that asserted a built-in English wording: the wording is the caller's input. */
    it('create: the wording the caller gives is sent as given, in any locale', () => {
        const wording = { version: 'statementPublicWeb.v1', locale: 'fr' } as const;

        expect(sourceStatementOf(withLink(ALLRECIPES), undefined, wording)).toEqual({
            kind: 'public_web',
            citation: ALLRECIPES,
            wording,
        });
    });

    it('create: nothing is sent for no link, or for text that is not a link', () => {
        expect(sourceStatementOf(makeRecipeFormValues(), undefined)).toBeUndefined();
        expect(sourceStatementOf(withLink('soup'), undefined)).toBeUndefined();
    });

    it('update: the same source the server holds is not sent again', () => {
        expect(sourceStatementOf(withLink(ALLRECIPES), webCopy())).toBeUndefined();
    });

    it('update: a new link on a draft is sent', () => {
        expect(sourceStatementOf(withLink(ALLRECIPES), neverPublished())).toEqual({
            kind: 'public_web',
            citation: ALLRECIPES,
        });
    });

    it('update: an emptied field removes a stored web source with null, and sends nothing when none is stored', () => {
        expect(sourceStatementOf(makeRecipeFormValues(), webCopy())).toBeNull();
        expect(sourceStatementOf(makeRecipeFormValues(), neverPublished())).toBeUndefined();
    });

    it('update: half-typed text never erases the stored source, and is never sent', () => {
        expect(sourceStatementOf(withLink('https://exa'), webCopy())).toBeUndefined();
        expect(sourceStatementOf(withLink('https://www.commise.app/x'), webCopy())).toBeUndefined();
    });

    // Rewritten by the 2026-11-15 owner ruling: it said nothing is sent once the recipe has been published. The cook's
    // statement stays editable after the first publish, so a published recipe sends its change like any other.
    it('update: a published recipe sends its change, because the first publish does not lock the statement', () => {
        const published = webCopy({ status: RecipeStatus.PUBLISHED, firstPublishedAt: FIRST });

        expect(sourceStatementOf(makeRecipeFormValues(), published)).toBeNull();
        expect(sourceStatementOf(withLink('https://other.example/a'), published)).toEqual({
            kind: 'public_web',
            citation: 'https://other.example/a',
        });
        expect(
            sourceStatementOf(
                withLink('https://other.example/a'),
                makeRecipeDetail({ status: RecipeStatus.DRAFT, firstPublishedAt: FIRST }),
            ),
        ).toMatchObject({ kind: 'public_web' });
    });

    it('update: a published recipe whose source is locked for another reason sends nothing', () => {
        const inherited = webCopy({
            status: RecipeStatus.PUBLISHED,
            firstPublishedAt: FIRST,
            clonedFromId: CLONE_OF,
        });

        expect(sourceStatementOf(withLink('https://other.example/a'), inherited)).toBeUndefined();
    });
});

describe('pastedSourcePlanOf: a link line in pasted text', () => {
    const plan = (pasted: string, over: Partial<Parameters<typeof pastedSourcePlanOf>[0]> = {}) =>
        pastedSourcePlanOf({
            extraction: extractSourceLink(pasted),
            current: makeRecipeFormValues(),
            recipe: undefined,
            removed: undefined,
            ...over,
        });

    it('fills an empty Source and says which site and that the recipe will be private', () => {
        expect(plan(`2 eggs\n${ALLRECIPES}`)).toEqual({
            set: ALLRECIPES,
            note: { kind: 'set', site: 'allrecipes.com' },
        });
    });

    it('keeps a source the cook already has, and says so', () => {
        expect(plan(`2 eggs\n${ALLRECIPES}`, { current: withLink('https://www.bbcgoodfood.com/x') })).toEqual({
            note: { kind: 'keptExisting', site: 'bbcgoodfood.com' },
        });
    });

    it('leaves out a Commise link with a note, and sets nothing', () => {
        expect(plan('2 eggs\nhttps://commise.app/en-US/recipes/9')).toEqual({ note: { kind: 'ownSiteLeftOut' } });
    });

    it('does nothing for text with no link line', () => {
        expect(plan('2 eggs')).toEqual({});
    });

    it('does not bring back a link the cook removed in this session', () => {
        expect(plan(`2 eggs\n${ALLRECIPES}`, { removed: ALLRECIPES })).toEqual({});
    });

    it('sets nothing on a recipe whose source is locked, and says it can’t change', () => {
        expect(
            plan(`2 eggs\n${ALLRECIPES}`, {
                recipe: webCopy({ status: RecipeStatus.PUBLISHED, firstPublishedAt: FIRST, clonedFromId: CLONE_OF }),
            }),
        ).toEqual({ note: { kind: 'locked' } });
    });

    it('says the recipe is "I wrote this" when a link is left out of a confirmed own recipe (ADR-0100)', () => {
        expect(
            plan(`2 eggs\n${ALLRECIPES}`, {
                recipe: neverPublished({ sourceConfirmed: true, statementKind: 'authored' }),
            }),
        ).toEqual({ note: { kind: 'ownLinkLeftOut' } });
    });

    it('leaves a pasted link out of a "from another person" recipe and says it can’t change (AE2)', () => {
        expect(plan(`2 eggs\n${ALLRECIPES}`, { recipe: neverPublished({ statementKind: 'fromPerson' }) })).toEqual({
            note: { kind: 'locked' },
        });
    });

    // Rewritten by the 2026-11-15 owner ruling: a published recipe used to answer `locked` here.
    it('fills an empty Source on a published recipe: the first publish does not lock it', () => {
        expect(
            plan(`2 eggs\n${ALLRECIPES}`, {
                recipe: makeRecipeDetail({ status: RecipeStatus.PUBLISHED, firstPublishedAt: FIRST }),
            }),
        ).toEqual({ set: ALLRECIPES, note: { kind: 'set', site: 'allrecipes.com' } });
    });

    it('sets nothing on a clone that inherited a web source (cloning is not a way to relabel)', () => {
        expect(plan(`2 eggs\n${ALLRECIPES}`, { recipe: webCopy({ clonedFromId: CLONE_OF }) })).toEqual({
            note: { kind: 'locked' },
        });
    });
});

describe('sourceRowOf: every state of the Source row', () => {
    const row = (
        values = makeRecipeFormValues(),
        recipe = undefined as ReturnType<typeof makeRecipeDetail> | undefined,
    ) => sourceRowOf({ values, recipe, fromPaste: false, showError: true });

    it('empty: the field with its hint and no Remove', () => {
        expect(row()).toEqual({ kind: 'empty', text: '' });
    });

    it('filled: the site, and no error', () => {
        expect(row(withLink(ALLRECIPES))).toEqual({
            kind: 'filled',
            text: ALLRECIPES,
            site: 'allrecipes.com',
            fromPaste: false,
        });
    });

    it('filled from a paste says so', () => {
        expect(
            sourceRowOf({ values: withLink(ALLRECIPES), recipe: undefined, fromPaste: true, showError: true }),
        ).toMatchObject({
            kind: 'filled',
            fromPaste: true,
        });
    });

    it('invalid: not a web link', () => {
        expect(row(withLink('soup'))).toEqual({ kind: 'invalid', text: 'soup' });
    });

    it('ownSite: a Commise link', () => {
        expect(row(withLink('https://commise.app/en-US'))).toEqual({
            kind: 'ownSite',
            text: 'https://commise.app/en-US',
        });
    });

    // Rewritten by the 2026-11-15 owner ruling: a published web copy used to be locked, read only. It is a filled field now.
    it('a published web copy is a filled field the cook can still change', () => {
        expect(
            row(withLink(ALLRECIPES), webCopy({ status: RecipeStatus.PUBLISHED, firstPublishedAt: FIRST })),
        ).toMatchObject({ kind: 'filled', site: 'allrecipes.com' });
    });

    it('locked: a published clone keeps the web source it inherited, read only', () => {
        expect(
            row(
                withLink(ALLRECIPES),
                webCopy({ status: RecipeStatus.PUBLISHED, firstPublishedAt: FIRST, clonedFromId: CLONE_OF }),
            ),
        ).toEqual({ kind: 'locked', site: 'allrecipes.com', url: ALLRECIPES });
    });

    it('locked: a clone keeps the web source it inherited, read only', () => {
        expect(row(makeRecipeFormValues(), webCopy({ clonedFromId: CLONE_OF }))).toEqual({
            kind: 'locked',
            site: 'allrecipes.com',
            url: ALLRECIPES,
        });
    });

    // Rewritten by the 2026-11-15 owner ruling: a published recipe with no source was hidden. The cook can state one after
    // the first publish, so the row is the empty field.
    it('empty: a published recipe with no source still offers the field', () => {
        expect(
            row(makeRecipeFormValues(), makeRecipeDetail({ status: RecipeStatus.PUBLISHED, firstPublishedAt: FIRST })),
        ).toEqual({ kind: 'empty', text: '' });
    });

    it('hidden: a published recipe with the curator’s text', () => {
        expect(
            row(
                makeRecipeFormValues(),
                makeRecipeDetail({
                    status: RecipeStatus.PUBLISHED,
                    firstPublishedAt: FIRST,
                    sourceType: RecipeSourceType.IMPORTED_PUBLIC,
                }),
            ),
        ).toEqual({ kind: 'hidden' });
    });

    it('hidden: the curator’s text, even on a draft; an unconfirmed book on a draft is correctable, so its row is the open answered row, not hidden', () => {
        const curator = makeRecipeDetail({
            status: RecipeStatus.DRAFT,
            sourceType: RecipeSourceType.IMPORTED_PUBLIC,
            sourceUrl: 'https://gutenberg.org/x',
        });
        const book = makeRecipeDetail({
            status: RecipeStatus.DRAFT,
            sourceType: RecipeSourceType.IMPORTED_PHYSICAL,
            sourceKind: 'book',
        });

        expect(row(makeRecipeFormValues(), curator)).toEqual({ kind: 'hidden' });
        expect(row(makeRecipeFormValues(), book)).toEqual({ kind: 'openAnswered', answer: 'book', citation: '' });
    });

    it('a stored recipe still edits its source', () => {
        expect(row(withLink(ALLRECIPES), webCopy())).toMatchObject({ kind: 'filled' });
    });
});

describe('lockedAnswerLabel', () => {
    it('names each locked answer from the sheet’s own words', () => {
        const words = { answerPaidSite: 'paid words', answerPerson: 'person words', answerBook: 'book words' };

        expect(lockedAnswerLabel('book', words)).toBe('book words');
        expect(lockedAnswerLabel('paidSite', words)).toBe('paid words');
        expect(lockedAnswerLabel('fromPerson', words)).toBe('person words');
    });
});

describe('sourceRowOf: a paid website is locked, with no link', () => {
    const paid = makeRecipeDetail({
        status: RecipeStatus.DRAFT,
        sourceType: RecipeSourceType.IMPORTED_PAID,
        sourceKind: 'paid_site',
        sourceAttribution: 'Sam’s Subscription Kitchen',
    });

    it('a paid-site recipe with no attribution keeps an empty citation for the view to drop', () => {
        const bare = makeRecipeDetail({ ...paid, sourceAttribution: undefined });

        expect(
            sourceRowOf({ values: makeRecipeFormValues(), recipe: bare, fromPaste: false, showError: true }),
        ).toEqual({
            kind: 'lockedAnswer',
            answer: 'paidSite',
            citation: '',
        });
    });

    it('a locked recipe whose source kind this app does not know draws a locked answer with no wording, not nothing', () => {
        const unknown = makeRecipeDetail({
            status: RecipeStatus.DRAFT,
            sourceConfirmed: true,
            sourceKind: UNRECOGNISED_SOURCE_KIND,
            statementKind: undefined,
        });

        expect(
            sourceRowOf({ values: makeRecipeFormValues(), recipe: unknown, fromPaste: false, showError: true }),
        ).toEqual({
            kind: 'lockedAnswer',
        });
    });

    it('a saved paid-site recipe shows its citation, not the hidden row', () => {
        expect(
            sourceRowOf({ values: makeRecipeFormValues(), recipe: paid, fromPaste: false, showError: true }),
        ).toEqual({ kind: 'lockedAnswer', answer: 'paidSite', citation: 'Sam’s Subscription Kitchen' });
    });

    describe('an answer the Source row\u2019s sheet gave and no write has carried (ADR-0100)', () => {
        const base = { values: makeRecipeFormValues(), recipe: undefined, fromPaste: false, showError: false };

        const w = <V extends string>(version: V) => ({ version, locale: 'en' }) as const;
        const cases: ReadonlyArray<readonly [RowAnswer, SourceRowModel]> = [
            [
                { statement: { kind: 'fromPerson', wording: w('statementFromPerson.v2') }, locks: true },
                { kind: 'lockedAnswer', answer: 'fromPerson' },
            ],
            [
                { statement: { kind: 'paid_site', citation: 'Sam', wording: w('statementPaidSite.v1') }, locks: true },
                { kind: 'lockedAnswer', answer: 'paidSite', citation: 'Sam' },
            ],
            [
                {
                    statement: { kind: 'book', citation: 'Salt Fat Acid Heat', wording: w('statementBook.v2') },
                    locks: true,
                },
                { kind: 'lockedAnswer', answer: 'book', citation: 'Salt Fat Acid Heat' },
            ],
            [
                {
                    statement: { kind: 'book', citation: 'Salt Fat Acid Heat', wording: w('statementBook.v2') },
                    locks: false,
                },
                { kind: 'openAnswered', answer: 'book', citation: 'Salt Fat Acid Heat' },
            ],
            // The row reads `locks` for EVERY kind (one rule, `answerLocks`); it keeps no list of locking kinds of its own.
            [
                { statement: { kind: 'fromPerson', wording: w('statementFromPerson.v2') }, locks: false },
                { kind: 'openAnswered', answer: 'fromPerson' },
            ],
            [
                { statement: { kind: 'paid_site', citation: 'Sam', wording: w('statementPaidSite.v1') }, locks: false },
                { kind: 'openAnswered', answer: 'paidSite', citation: 'Sam' },
            ],
            [{ statement: { kind: 'authored', wording: w('statementAuthored.v1') }, locks: true }, { kind: 'own' }],
        ];

        it.each(cases)('%j draws %j', (rowAnswer, expected) => {
            expect(sourceRowOf({ ...base, rowAnswer })).toEqual(expected);
        });

        it('a clear in flight over an unconfirmed stored book draws the field, not the book', () => {
            const book = makeRecipeDetail({
                status: RecipeStatus.DRAFT,
                sourceKind: 'book',
                sourceAttribution: 'Salt Fat Acid Heat',
                sourceConfirmed: false,
            });

            expect(sourceRowOf({ ...base, recipe: book })).toEqual({
                kind: 'openAnswered',
                answer: 'book',
                citation: 'Salt Fat Acid Heat',
            });
            expect(sourceRowOf({ ...base, recipe: book, rowAnswer: { statement: null, locks: false } })).toEqual({
                kind: 'empty',
                text: '',
            });
        });

        it('a clear in flight hides a stored answer from the row', () => {
            const stored = makeRecipeDetail({ statementKind: 'fromPerson' });

            expect(sourceRowOf({ ...base, recipe: stored })).toEqual({ kind: 'lockedAnswer', answer: 'fromPerson' });
            expect(sourceRowOf({ ...base, recipe: stored, rowAnswer: { statement: null, locks: false } })).toEqual({
                kind: 'empty',
                text: '',
            });
        });
    });

    it('a recipe stored as "from another person" shows that answer, locked, with no citation', () => {
        for (const over of [
            { status: RecipeStatus.DRAFT },
            { status: RecipeStatus.PUBLISHED, firstPublishedAt: FIRST },
        ]) {
            expect(
                sourceRowOf({
                    values: makeRecipeFormValues(),
                    recipe: makeRecipeDetail({ ...over, statementKind: 'fromPerson' }),
                    fromPaste: false,
                    showError: true,
                }),
            ).toEqual({ kind: 'lockedAnswer', answer: 'fromPerson' });
        }
    });

    it('a pasted link cannot move a "from another person" recipe: the row stays locked and the paste is left out', () => {
        const person = makeRecipeDetail({ statementKind: 'fromPerson' });

        expect(sourceRowOf({ values: withLink(ALLRECIPES), recipe: person, fromPaste: true, showError: true })).toEqual(
            { kind: 'lockedAnswer', answer: 'fromPerson' },
        );
    });

    it('an unrecognised statement kind is locked and the row names no answer (po P-1)', () => {
        expect(
            sourceRowOf({
                values: makeRecipeFormValues(),
                recipe: makeRecipeDetail({ statementKind: UNRECOGNISED_STATEMENT_KIND }),
                fromPaste: false,
                showError: true,
            }),
        ).toEqual({ kind: 'lockedAnswer' });
    });

    it('a locked web copy with an address keeps its linked row, and the curator’s text stays hidden', () => {
        const web = makeRecipeDetail({
            status: RecipeStatus.DRAFT,
            sourceType: RecipeSourceType.IMPORTED_PUBLIC,
            sourceKind: 'public_web',
            sourceUrl: ALLRECIPES,
            clonedFromId: CLONE_OF,
        });

        expect(
            sourceRowOf({ values: makeRecipeFormValues(), recipe: web, fromPaste: false, showError: true }),
        ).toMatchObject({ kind: 'locked', site: 'allrecipes.com' });
        expect(
            sourceRowOf({
                values: makeRecipeFormValues(),
                recipe: makeRecipeDetail({ sourceType: RecipeSourceType.IMPORTED_PUBLIC }),
                fromPaste: false,
                showError: true,
            }),
        ).toEqual({ kind: 'hidden' });
    });
});

describe('sourceRowOf: an error is shown after the cook is done typing, not while they type', () => {
    const row = (values: ReturnType<typeof withLink>, showError: boolean) =>
        sourceRowOf({ values, recipe: undefined, fromPaste: false, showError });

    it('text that is not yet a link reads as plain text while typing', () => {
        expect(row(withLink('https://exa'), false)).toEqual({ kind: 'empty', text: 'https://exa' });
        expect(row(withLink('https://commise.app/en-US'), false)).toEqual({
            kind: 'empty',
            text: 'https://commise.app/en-US',
        });
    });

    it('the same text is the error once the cook has left the field or tried to Publish', () => {
        expect(row(withLink('https://exa'), true)).toEqual({ kind: 'invalid', text: 'https://exa' });
        expect(row(withLink('https://commise.app/en-US'), true)).toEqual({
            kind: 'ownSite',
            text: 'https://commise.app/en-US',
        });
    });

    it('a usable link is filled either way', () => {
        expect(row(withLink(ALLRECIPES), false)).toMatchObject({ kind: 'filled' });
    });
});

describe('isLinkOnly: a paste that is nothing but a link', () => {
    it('is true for a link with no other text, and for a link and blank lines', () => {
        expect(isLinkOnly(extractSourceLink(ALLRECIPES))).toBe(true);
        expect(isLinkOnly(extractSourceLink(`Source: ${ALLRECIPES}\n\n  \n`))).toBe(true);
    });

    it('is false with text beside the link, with no link, or with only a Commise link', () => {
        expect(isLinkOnly(extractSourceLink(`2 eggs\n${ALLRECIPES}`))).toBe(false);
        expect(isLinkOnly(extractSourceLink('2 eggs'))).toBe(false);
        expect(isLinkOnly(extractSourceLink('https://commise.app/en-US/recipes/1'))).toBe(false);
    });
});

/**
 * Board P6 (plan makePublicRefusalNotice U3, KTD-5): the editor reads the SAME function as the recipe page, over the
 * DRAFT's facts. These are the branches `draftPrivateRule` already takes, with the statement and the held flag beside them.
 */
describe('draftPublicFactsOf: the draft’s facts for publicRefusalOf', () => {
    const person = (over = {}) =>
        makeRecipeDetail({
            statementKind: 'fromPerson',
            status: RecipeStatus.PUBLISHED,
            firstPublishedAt: FIRST,
            visibility: RecipeVisibility.PRIVATE,
            ...over,
        });
    const paid = makeRecipeDetail({
        sourceType: RecipeSourceType.IMPORTED_PAID,
        sourceKind: 'paid_site',
        statementKind: 'source',
        visibility: RecipeVisibility.PRIVATE,
    });

    it('a recipe never saved with a pasted link is a web copy: imported_public, public_web, no statement, not held', () => {
        expect(draftPublicFactsOf(withLink(ALLRECIPES), undefined)).toEqual({
            sourceType: RecipeSourceType.IMPORTED_PUBLIC,
            sourceKind: 'public_web',
            statementKind: null,
            held: false,
            sourceCorrected: false,
        });
    });

    it('a recipe never saved with no link is the cook’s own, nothing held', () => {
        expect(draftPublicFactsOf(makeRecipeFormValues(), undefined)).toEqual({
            sourceType: RecipeSourceType.USER_CREATED,
            sourceKind: null,
            statementKind: null,
            held: false,
            sourceCorrected: false,
        });
    });

    it('a stored web copy with its link taken off is the cook’s own, and held (the server recorded a source)', () => {
        expect(draftPublicFactsOf(makeRecipeFormValues(), webCopy())).toEqual({
            sourceType: RecipeSourceType.USER_CREATED,
            sourceKind: null,
            statementKind: null,
            held: true,
            sourceCorrected: false,
        });
    });

    it('a locked source is the server’s, whatever the field holds', () => {
        expect(draftPublicFactsOf(withLink(ALLRECIPES), paid)).toEqual({
            sourceType: RecipeSourceType.IMPORTED_PAID,
            sourceKind: 'paid_site',
            statementKind: 'source',
            held: false,
            sourceCorrected: false,
        });
    });

    it('a stored recipe with no change to the source keeps its stored facts', () => {
        expect(draftPublicFactsOf(makeRecipeFormValues(), makeRecipeDetail({ statementKind: 'authored' }))).toEqual({
            sourceType: RecipeSourceType.USER_CREATED,
            sourceKind: null,
            statementKind: 'authored',
            held: false,
            sourceCorrected: false,
        });
    });

    it('the server’s publicNeedsCheck is held', () => {
        expect(draftPublicFactsOf(makeRecipeFormValues(), makeRecipeDetail({ publicNeedsCheck: true })).held).toBe(
            true,
        );
    });

    it('a stored "From another person" wins over a pasted link: the reason is fromPerson', () => {
        const facts = draftPublicFactsOf(withLink(ALLRECIPES), person());

        expect(facts.statementKind).toBe('fromPerson');
        expect(publicRefusalOf(facts)).toBe('fromPerson');
    });

    it.each([
        ['a pasted link', withLink(ALLRECIPES), undefined, 'policy.webPage'],
        [
            'a stored book',
            makeRecipeFormValues(),
            makeRecipeDetail({ sourceType: RecipeSourceType.IMPORTED_PHYSICAL, sourceKind: 'book' }),
            'policy.book',
        ],
        ['a stored paid site', makeRecipeFormValues(), paid, 'policy.paidSite'],
        ['a stored web copy with its link removed', makeRecipeFormValues(), webCopy(), 'sourceConflict'],
        ['a recipe the cook wrote', makeRecipeFormValues(), undefined, 'none'],
        ['"I wrote this"', makeRecipeFormValues(), makeRecipeDetail({ statementKind: 'authored' }), 'none'],
    ] as const)('over %s the reason is %s', (_name, values, recipe, reason) => {
        expect(publicRefusalOf(draftPublicFactsOf(values, recipe))).toBe(reason);
    });
});

// AE7: for every stored recipe, the editor judges the very facts the recipe page judges, so the card's note and the page's
// line are one reason and one line. The page's facts are written here from the stored recipe, the way the controller does.
describe('AE7: the editor and the recipe page give one reason and one line over the same stored recipe', () => {
    const lines = recipeActionMessages.en.publicRefusal;
    const stored = (over: Parameters<typeof makeRecipeDetail>[0]) =>
        makeRecipeDetail({ visibility: RecipeVisibility.PRIVATE, status: RecipeStatus.PUBLISHED, ...over });

    it.each([
        ['From another person', stored({ statementKind: 'fromPerson' }), 'fromPerson'],
        ['a book', stored({ sourceType: RecipeSourceType.IMPORTED_PHYSICAL, sourceKind: 'book' }), 'policy.book'],
        [
            'a paid site',
            stored({ sourceType: RecipeSourceType.IMPORTED_PAID, sourceKind: 'paid_site' }),
            'policy.paidSite',
        ],
        [
            'a web page',
            stored({ sourceType: RecipeSourceType.IMPORTED_PUBLIC, sourceKind: 'public_web' }),
            'policy.webPage',
        ],
        ['a held recipe', stored({ publicNeedsCheck: true }), 'sourceConflict'],
        ['a staff correction hold', stored({ sourceCorrected: true }), 'sourceCorrected'],
    ] as const)('%s', (_name, recipe, reason) => {
        const page = publicRefusalOf({
            sourceType: recipe.sourceType,
            sourceKind: recipe.sourceKind ?? null,
            statementKind: recipe.statementKind ?? null,
            held: recipe.publicNeedsCheck === true,
            sourceCorrected: recipe.sourceCorrected === true,
        });
        // The draft still holds the stored link (a web copy): taking it off is a different, held reason by design.
        const values =
            recipe.sourceType === RecipeSourceType.IMPORTED_PUBLIC ? withLink(ALLRECIPES) : makeRecipeFormValues();
        const editor = publicRefusalOf(draftPublicFactsOf(values, recipe));

        expect(page).toBe(reason);
        expect(editor).toBe(page);
        expect(publicRefusalLineOf(editor, lines)).toBe(publicRefusalLineOf(page, lines));
        expect(publicRefusalLineOf(editor, lines)).toBeTruthy();
    });
});

// Staff review of 57c15425c: ONE rule says which reason is in force for the draft, so the field, the choice, the publish guard
// and the send cannot disagree about a recipe that is already public.
describe('publicRefusalInForce: the reason that applies to this draft', () => {
    const stored = (over = {}) => makeRecipeDetail({ visibility: RecipeVisibility.PUBLIC, ...over });

    it.each([
        ['a statement this client cannot name', { statementKind: UNRECOGNISED_STATEMENT_KIND }],
        ['a source kind this client cannot name', { sourceKind: UNRECOGNISED_SOURCE_KIND }],
    ] as const)('⛔ none for a PUBLIC recipe with %s: the client does not know better than the server', (_n, over) => {
        expect(publicRefusalInForce(makeRecipeFormValues(), stored(over))).toBe('none');
    });

    it('is the web-page reason for a PUBLIC recipe once a link is pasted (the base arm)', () => {
        expect(publicRefusalInForce(withLink(ALLRECIPES), stored())).toBe('policy.webPage');
    });

    it('is the held reason for a PUBLIC recipe the server holds (the base arm)', () => {
        expect(publicRefusalInForce(makeRecipeFormValues(), stored({ publicNeedsCheck: true }))).toBe('sourceConflict');
    });

    it('is the raw reason for a recipe that is not public', () => {
        const person = stored({ statementKind: 'fromPerson', visibility: RecipeVisibility.PRIVATE });

        expect(publicRefusalInForce(makeRecipeFormValues(), person)).toBe('fromPerson');
        expect(publicRefusalInForce(makeRecipeFormValues(), undefined)).toBe('none');
    });
});

describe('derivedVisibility: sends Private whenever Public is refused (P6, DF-3)', () => {
    const publicDraft = (over = {}) => makeRecipeFormValues({ visibility: RecipeVisibility.PUBLIC, ...over });

    it('⛔ a "From another person" recipe is sent Private, never Public', () => {
        const stored = makeRecipeDetail({
            statementKind: 'fromPerson',
            visibility: RecipeVisibility.PRIVATE,
            status: RecipeStatus.PUBLISHED,
            firstPublishedAt: FIRST,
        });

        expect(derivedVisibility(publicDraft(), stored)).toBe(RecipeVisibility.PRIVATE);
    });

    it('a statement this client cannot name is sent Private (fail closed) for a recipe that is not public', () => {
        const stored = makeRecipeDetail({
            statementKind: UNRECOGNISED_STATEMENT_KIND,
            visibility: RecipeVisibility.PRIVATE,
        });

        expect(derivedVisibility(publicDraft(), stored)).toBe(RecipeVisibility.PRIVATE);
    });

    it('a book or paid-site recipe that is not public is sent Private', () => {
        const paid = makeRecipeDetail({
            sourceType: RecipeSourceType.IMPORTED_PAID,
            sourceKind: 'paid_site',
            visibility: RecipeVisibility.PRIVATE,
        });

        expect(derivedVisibility(publicDraft(), paid)).toBe(RecipeVisibility.PRIVATE);
    });

    // Staff review of 65ad26cbe: a Save must never unpublish a PUBLIC recipe on a reason that is only the new reading (a newer
    // server's statement or kind this app cannot name). Base sent Private only for a pasted link or a held recipe.
    it.each([
        ['a statement this client cannot name', { statementKind: UNRECOGNISED_STATEMENT_KIND }],
        ['a source kind this client cannot name', { sourceKind: UNRECOGNISED_SOURCE_KIND }],
    ] as const)('⛔ a PUBLIC recipe with %s keeps its visibility on Save', (_name, over) => {
        const stored = makeRecipeDetail({ visibility: RecipeVisibility.PUBLIC, ...over });

        expect(derivedVisibility(publicDraft(), stored)).toBe(RecipeVisibility.PUBLIC);
    });

    it('a PUBLIC recipe with a pasted link is still sent Private (the base arm)', () => {
        const stored = makeRecipeDetail({ visibility: RecipeVisibility.PUBLIC });

        expect(derivedVisibility(publicDraft({ sourceLink: ALLRECIPES }), stored)).toBe(RecipeVisibility.PRIVATE);
    });

    it('the cook’s own recipe keeps the visibility the draft holds', () => {
        expect(derivedVisibility(publicDraft(), makeRecipeDetail({ statementKind: 'authored' }))).toBe(
            RecipeVisibility.PUBLIC,
        );
    });
});

describe('sourceRowOf: the row after the lock (ADR-0100), one state per confirmed fact and stored answer', () => {
    const row = (
        recipe: ReturnType<typeof makeRecipeDetail> | undefined,
        values = makeRecipeFormValues(),
    ): ReturnType<typeof sourceRowOf> => sourceRowOf({ values, recipe, fromPaste: false, showError: true });
    const book = (over = {}) =>
        neverPublished({
            sourceType: RecipeSourceType.IMPORTED_PHYSICAL,
            sourceKind: 'book',
            statementKind: 'source',
            sourceAttribution: 'The Sunday Roast Book',
            ...over,
        });
    const confirmed = { sourceConfirmed: true } as const;

    it('open, none: the field and no warning, whether the recipe is confirmed or not', () => {
        expect(row(neverPublished())).toEqual({ kind: 'empty', text: '' });
        expect(row(neverPublished(confirmed))).toEqual({ kind: 'empty', text: '' });
    });

    it('open, answered: a stored book nobody confirmed shows its answer and citation', () => {
        expect(row(book())).toEqual({ kind: 'openAnswered', answer: 'book', citation: 'The Sunday Roast Book' });
    });

    it('a link the draft holds replaces an unconfirmed stored book: the row is the field, never the stale book', () => {
        expect(row(book(), withLink(ALLRECIPES))).toMatchObject({ kind: 'filled', site: 'allrecipes.com' });
        expect(row(book(), withLink('not a link'))).toMatchObject({ kind: 'invalid' });
    });

    it('a confirmed book is locked, with its citation, whether or not the recipe was ever published', () => {
        for (const over of [{ firstPublishedAt: null }, { status: RecipeStatus.PUBLISHED, firstPublishedAt: FIRST }]) {
            expect(row(book({ ...confirmed, ...over }))).toEqual({
                kind: 'lockedAnswer',
                answer: 'book',
                citation: 'The Sunday Roast Book',
            });
        }
    });

    it('a confirmed draft draws the locked row although it was never published (the client does not guess from firstPublishedAt)', () => {
        const draft = book({ ...confirmed, status: RecipeStatus.DRAFT, firstPublishedAt: null });

        expect(row(draft).kind).toBe('lockedAnswer');
    });

    it('a book with no title is locked and keeps an empty citation', () => {
        expect(row(book({ ...confirmed, sourceAttribution: null }))).toEqual({
            kind: 'lockedAnswer',
            answer: 'book',
            citation: '',
        });
    });

    it('a confirmed web page is locked as a link; unconfirmed it is the field again', () => {
        expect(row(webCopy(confirmed))).toMatchObject({ kind: 'locked', site: 'allrecipes.com' });
        expect(row(webCopy(), withLink(ALLRECIPES))).toMatchObject({ kind: 'filled', site: 'allrecipes.com' });
    });

    it('a confirmed "I wrote this" is the own row: two moves, no locked line', () => {
        expect(row(neverPublished({ ...confirmed, statementKind: 'authored' }))).toEqual({ kind: 'own' });
    });

    it('an unconfirmed "I wrote this" is the open field', () => {
        expect(row(neverPublished({ statementKind: 'authored' }))).toEqual({ kind: 'empty', text: '' });
    });

    it('a filled link warns once it is saved: before the confirm it says publish, after it says save', () => {
        expect(row(neverPublished(), withLink(ALLRECIPES))).toMatchObject({ kind: 'filled' });
        expect(row(neverPublished(), withLink(ALLRECIPES))).not.toHaveProperty('confirmed');
        expect(row(neverPublished(confirmed), withLink(ALLRECIPES))).toMatchObject({ kind: 'filled', confirmed: true });
    });

    it('a locked row never turns into the field because the field holds text', () => {
        expect(row(book(confirmed), withLink(ALLRECIPES)).kind).toBe('lockedAnswer');
    });
});
