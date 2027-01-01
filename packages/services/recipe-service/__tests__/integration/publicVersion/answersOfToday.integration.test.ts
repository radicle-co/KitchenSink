/**
 * What the service answers, recorded as literals: the writes and reads of ordinary recipes, a bulk file import and a pasted
 * ingredient list. A change that moves one of these answers moves it for every cook.
 *
 * The recorded texts hold signs that a text rule could refuse (a letter of another alphabet inside a word, a bar in place
 * of a letter, a narrow blank inside a word, a right-to-left mark), so a row fails if such a rule starts to reach these
 * writes. Status and body are compared: a NEW field on a body passes, a changed or missing one does not.
 */
import 'reflect-metadata';

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { PUBLIC_CONFIRMATION_AS_SHOWN } from '../../../src/__fixtures__/index.js';
import {
    IMPORT_ID,
    makeHeader,
    makeItem,
    makeLine,
    makeListedItem,
} from '../../../src/import/__fixtures__/importFixtures.js';
import { makeParseJobLine, makeParseJobRecord } from '../../../src/recipes/__fixtures__/parseJobMatches.fixture.js';
import {
    allowance,
    BASIL,
    bootAnswersApp,
    COOK,
    createJob,
    createRecipe,
    findVersion,
    imports,
    items,
    lines,
    RECIPE_ID,
    setVisibility,
    sourceRecordReads,
    store,
    STRANGER,
    updateRecipe,
    versionOf,
    type AnswersApp,
} from './answersHarness.js';

/** One text per language: a title and a step. Invisible and combining signs are written as escapes. */
const TEXTS = [
    ['English', 'Sa|t bread', 'Add the sa|t and stir.'],
    ['French', 'Pain au sel\u2009fin', 'Ajoutez le sel\u2009fin \u00e0 la p\u00e2te.'],
    ['Turkish', 'K\u0131s\u0131k ate\u015fte \u00e7or|ba', 'Tuzu e|kleyin ve kar\u0131\u015ft\u0131r\u0131n.'],
    ['Vietnamese', 'Nu\u031bo\u031b\u0301c ma|m', 'Cho nu\u031bo\u031b\u0301c ma|m va\u0300o no\u0302\u0300i.'],
    [
        'Russian',
        '\u0421o\u043b\u044c \u0438 \u0445\u043b\u0435\u0431',
        '\u0414\u043e\u0431\u0430\u0432\u044c\u0442\u0435 \u0441o\u043b\u044c.',
    ],
    [
        'Greek',
        '\u0391\u03bbo\u03ad\u03bb\u03b1\u03b4\u03bf',
        '\u03a1\u03af\u03be\u03c4\u03b5 \u03b1\u03bbo\u03ac\u03c4\u03b9.',
    ],
    [
        'Arabic',
        '\u062e\u0628\u0632 \u200f\u0645\u0644\u062d',
        '\u0623\u0636\u0641 \u0627\u0644\u200f\u0645\u0644\u062d.',
    ],
    [
        'Persian',
        '\u0646\u0627\u0646 \u200f\u0646\u0645\u06a9\u06cc',
        '\u0646\u0645\u06a9 \u200f\u0631\u0627 \u0628\u06cc\u0641\u0632\u0627\u06cc\u06cc\u062f.',
    ],
    [
        'Hebrew',
        '\u05dc\u05d7\u05dd \u200f\u05de\u05dc\u05d7',
        '\u05d4\u05d5\u05e1\u05d9\u05e4\u05d5 \u200f\u05de\u05dc\u05d7.',
    ],
    [
        'Hindi',
        '\u0928\u092e\u0915 \u0930\u094b\u091f\u0940 sa|t',
        '\u0928\u092e\u0915 sa|t \u0921\u093e\u0932\u0947\u0902\u0964',
    ],
    ['Thai', '\u0e02\u0e19\u0e21sa|t', '\u0e43\u0e2a\u0e48sa|t\u0e41\u0e25\u0e49\u0e27\u0e04\u0e19'],
    ['Japanese', '\u5869sa|t\u30d1\u30f3', '\u5869sa|t\u3092\u5165\u308c\u3066\u6df7\u305c\u308b\u3002'],
    ['Korean', '\uc18c\uae08 sa|t \ube75', '\uc18c\uae08 sa|t\uc744 \ub123\uc73c\uc138\uc694.'],
    ['Chinese', '\u76d0sa|t\u9762\u5305', '\u52a0\u5165\u76d0sa|t\u540e\u6405\u62cc\u3002'],
] as const;

/** All the signs at once: a Cyrillic "a" in "salt", a bar, a narrow blank inside a word and a right-to-left mark. */
const SIGNED_TITLE = 'S\u0430lt sa|t sel\u2009fin \u200fsoup';
const SIGNED_STEP = 'Stir the s\u0430lt, add sa|t and sel\u2009fin, then \u200frest.';

/** The fields every recorded recipe answer below shares. */
const RECIPE = {
    id: RECIPE_ID,
    ownerId: COOK,
    prepTimeMinutes: 10,
    cookTimeMinutes: 20,
    totalTimeMinutes: 30,
    servings: 4,
    visibility: 'public',
    status: 'published',
    sourceType: 'user_created',
    hasSubstantiveEdit: false,
    dietaryFlags: [],
    ratingCount: 0,
    usesPremiumCapability: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    photos: [],
    nutrition: { calories: 0, proteinG: 0, carbsG: 0, fatG: 0, isComplete: false, freshness: 'fresh' },
    ingredients: [
        {
            ingredientId: BASIL.lookupId,
            name: 'Basil',
            foodId: 'R-basil',
            hasVariants: false,
            foodVisibility: 'public',
            quantity: { kind: 'exact', value: 1 },
            unit: 'unit',
            isUserEntered: false,
            resolutionStatus: 'RESOLVED',
        },
    ],
};

/** What only the owner's answer says about a recipe. */
const OWNER_FACTS = {
    publicNeedsCheck: false,
    sourceConfirmed: true,
    sourceCorrected: false,
    publicNeedsStatement: false,
};

/** A recipe that was in the store before the request. */
const STORED = {
    ...RECIPE,
    ...OWNER_FACTS,
    title: SIGNED_TITLE,
    description: 'A recipe used in tests.',
    cuisine: 'italian',
    tags: ['dinner'],
    currentVersion: 1,
    firstPublishedAt: '2026-01-01T00:00:00.000Z',
    steps: [{ stepNumber: 1, instruction: SIGNED_STEP }],
};

/** The import's own view, before its items and counts. */
const IMPORT_VIEW = {
    id: IMPORT_ID,
    matchMode: 'keepAsWritten',
    visibility: 'private',
    cursorOrdinal: 0,
    reviewClosed: false,
    expectedTotal: 3,
    allowance: { limit: 1000, used: 3, resetsAt: '2026-10-27T12:00:00.000Z' },
    pause: null,
    nextAfter: null,
};

/** One item, in no stage yet; a row names the stage it is in. */
const COUNTS = { total: 1, received: 0, parsing: 0, matched: 0, saved: 0, refused: 0 };

/** The one line a create and a restore hand to the store. */
const WRITTEN_LINES = [{ foodLookupId: BASIL.lookupId, quantity: { kind: 'exact', value: 1 }, unit: 'unit' }];

let app: AnswersApp;
let readsBefore: number;

beforeAll(async () => {
    app = await bootAnswersApp();
});

afterAll(async () => {
    await app.close();
});

beforeEach(() => {
    vi.clearAllMocks();
    // Clearing keeps what a row told these two to answer.
    findVersion.mockReset();
    createJob.mockReset();
    readsBefore = sourceRecordReads();
});

describe('the counter of source record reads', () => {
    it('counts a read that is made through the database handle of the app', async () => {
        const before = sourceRecordReads();

        await expect(app.plantSourceRecordRead()).rejects.toThrow();

        expect(sourceRecordReads()).toBe(before + 1);
    });
});

describe('writes and reads of an ordinary recipe', () => {
    const createBody = (title: string, instruction: string) => ({
        title,
        servings: 4,
        prepTimeMinutes: 10,
        cookTimeMinutes: 20,
        totalTimeMinutes: 30,
        cuisine: 'italian',
        ingredients: [{ ingredientId: BASIL.lookupId, quantity: { kind: 'exact', value: 1 }, unit: 'unit' }],
        steps: [{ instruction }],
        status: 'published',
        visibility: 'public',
        publicConfirmation: PUBLIC_CONFIRMATION_AS_SHOWN,
    });

    it.each(TEXTS)('saves a public recipe written in %s', async (_language, title, instruction) => {
        const answer = await app.send('POST', '/recipes', createBody(title, instruction));

        expect(answer).toMatchObject({
            status: 201,
            body: {
                ...RECIPE,
                ...OWNER_FACTS,
                title,
                cuisine: 'Italian',
                tags: [],
                currentVersion: 1,
                firstPublishedAt: '2026-01-01T00:00:00.000Z',
                steps: [{ stepNumber: 1, instruction }],
            },
        });
        expect(createRecipe.mock.calls[0]?.[0]).toMatchObject({
            title,
            steps: [{ instruction }],
            ingredients: WRITTEN_LINES,
        });
        expect(sourceRecordReads()).toBe(readsBefore);
    });

    it('saves an edit of a public recipe', async () => {
        store({}, 'Mix.');

        const answer = await app.send('PATCH', `/recipes/${RECIPE_ID}`, {
            expectedVersion: 1,
            title: SIGNED_TITLE,
            steps: [{ instruction: SIGNED_STEP }],
            publicConfirmation: PUBLIC_CONFIRMATION_AS_SHOWN,
        });

        expect(answer).toMatchObject({ status: 200, body: { ...STORED, currentVersion: 2, hasSubstantiveEdit: true } });
        expect(updateRecipe.mock.calls[0]?.[1]).toMatchObject({
            title: SIGNED_TITLE,
            steps: [{ instruction: SIGNED_STEP }],
        });
        expect(sourceRecordReads()).toBe(readsBefore);
    });

    it('restores an earlier version of a public recipe', async () => {
        store({ currentVersion: 2 }, 'Mix.');
        findVersion.mockResolvedValue(versionOf(SIGNED_TITLE, SIGNED_STEP));

        const answer = await app.send('POST', `/recipes/${RECIPE_ID}/versions/1/restore`);

        expect(answer).toMatchObject({
            status: 200,
            body: {
                recipe: { ...STORED, currentVersion: 3, hasSubstantiveEdit: true },
                restoredFromVersion: 1,
                currentVersion: 3,
            },
        });
        expect(updateRecipe.mock.calls[0]?.[1]).toMatchObject({
            title: SIGNED_TITLE,
            steps: [{ instruction: SIGNED_STEP }],
            ingredients: WRITTEN_LINES,
        });
        expect(sourceRecordReads()).toBe(readsBefore);
    });

    it('makes a private recipe public', async () => {
        store({ title: SIGNED_TITLE, visibility: 'private' }, SIGNED_STEP);

        const answer = await app.send('PATCH', `/recipes/${RECIPE_ID}/visibility`, {
            visibility: 'public',
            publicConfirmation: PUBLIC_CONFIRMATION_AS_SHOWN,
        });

        expect(answer).toMatchObject({ status: 200, body: STORED });
        expect(setVisibility).toHaveBeenCalledOnce();
        expect(sourceRecordReads()).toBe(readsBefore);
    });

    it('publishes a public draft', async () => {
        store({ title: SIGNED_TITLE, status: 'draft' }, SIGNED_STEP);

        const answer = await app.send('PATCH', `/recipes/${RECIPE_ID}`, {
            expectedVersion: 1,
            status: 'published',
            publicConfirmation: PUBLIC_CONFIRMATION_AS_SHOWN,
        });

        expect(answer).toMatchObject({ status: 200, body: { ...STORED, currentVersion: 2 } });
        expect(updateRecipe.mock.calls[0]?.[1]).toMatchObject({ status: 'published' });
        expect(sourceRecordReads()).toBe(readsBefore);
    });

    it('reads a public recipe for its owner', async () => {
        store({ title: SIGNED_TITLE }, SIGNED_STEP);

        const answer = await app.send('GET', `/recipes/${RECIPE_ID}`, undefined, COOK);

        expect(answer).toMatchObject({ status: 200, body: STORED });
        expect(sourceRecordReads()).toBe(readsBefore);
    });

    it('reads a public recipe for a stranger, without the facts that are the owner\u2019s', async () => {
        store({ title: SIGNED_TITLE }, SIGNED_STEP);

        const answer = await app.send('GET', `/recipes/${RECIPE_ID}`, undefined, STRANGER);
        const shared = Object.fromEntries(Object.entries(STORED).filter(([key]) => !(key in OWNER_FACTS)));

        expect(answer).toMatchObject({ status: 200, body: shared });

        for (const fact of Object.keys(OWNER_FACTS)) {
            expect(answer.body).not.toHaveProperty(fact);
        }

        expect(sourceRecordReads()).toBe(readsBefore);
    });
});

describe('a bulk file import', () => {
    const file = {
        title: SIGNED_TITLE,
        cuisine: 'French',
        servings: 4,
        prepTimeMinutes: 10,
        cookTimeMinutes: 20,
        ingredientLines: ['2 cups whole milk'],
        steps: [{ instruction: SIGNED_STEP }],
    };
    const header = makeHeader({ userId: COOK, visibility: 'private' });
    const matched = {
        stage: 'matched',
        payload: file,
        title: SIGNED_TITLE,
        statementKind: 'source',
        sourceKind: 'public_web',
        citation: 'https://example.com/recipes/soup',
        allowanceSpentAt: new Date('2026-10-26T12:00:00.000Z'),
        matchedAt: new Date('2026-10-26T12:00:00.000Z'),
    } as const;

    beforeEach(() => {
        for (const fn of [...Object.values(imports), ...Object.values(items), ...Object.values(lines)]) {
            fn.mockReset();
        }

        imports.findHeader.mockResolvedValue(header);
        imports.insertHeader.mockResolvedValue({ kind: 'created', header });
        imports.countsByStage.mockResolvedValue({ ...COUNTS, matched: 1 });
        imports.verdictFingerprint.mockResolvedValue({ count: 0, latest: null });
        imports.countUnsavedPrivate.mockResolvedValue(0);
        items.upsertItems.mockResolvedValue({ kind: 'stored' });
        items.findPage.mockResolvedValue([makeListedItem({ stage: 'received' })]);
        items.payUnpaid.mockResolvedValue({ kind: 'nothing' });
        items.findNeedingJob.mockResolvedValue([]);
        items.findParsing.mockResolvedValue([]);
        items.findSaveCandidates.mockResolvedValue([]);
        lines.findForItem.mockResolvedValue([makeLine()]);
        lines.findLinkedForItem.mockResolvedValue(new Map());
        allowance.stateOf.mockResolvedValue({ limit: 1000, used: 3, resetsAt: '2026-10-27T12:00:00.000Z' });
    });

    it('takes the file', async () => {
        imports.countsByStage.mockResolvedValue({ ...COUNTS, received: 1 });
        const answer = await app.send('POST', '/import', {
            id: IMPORT_ID,
            expectedTotal: 3,
            matchMode: 'keepAsWritten',
            visibility: 'private',
            items: [{ ordinal: 0, recipe: file }],
        });

        expect(items.upsertItems).toHaveBeenCalledWith(
            IMPORT_ID,
            [expect.objectContaining({ ordinal: 0, recipe: file })],
            'bulk',
        );
        expect(answer).toMatchObject({
            status: 201,
            body: {
                ...IMPORT_VIEW,
                counts: { ...COUNTS, received: 1 },
                items: [
                    {
                        ordinal: 0,
                        title: 'Soup',
                        stage: 'received',
                        review: 'pending',
                        statement: null,
                        visibility: null,
                        recipeId: null,
                        issue: null,
                    },
                ],
            },
        });
        expect(sourceRecordReads()).toBe(readsBefore);
    });

    it('saves a matched, paid item as a private recipe and takes no further unit', async () => {
        items.findSaveCandidates.mockResolvedValue([makeItem(matched)]);
        items.findPage.mockResolvedValue([makeListedItem({ ...matched, stage: 'saved', recipeId: RECIPE_ID })]);
        imports.countsByStage.mockResolvedValue({ ...COUNTS, saved: 1 });

        const answer = await app.send('POST', `/import/${IMPORT_ID}/advance`);

        expect(answer).toMatchObject({
            status: 200,
            body: {
                ...IMPORT_VIEW,
                counts: { ...COUNTS, saved: 1 },
                items: [
                    {
                        ordinal: 0,
                        title: SIGNED_TITLE,
                        stage: 'saved',
                        review: 'pending',
                        statement: { kind: matched.sourceKind, citation: matched.citation },
                        visibility: null,
                        recipeId: RECIPE_ID,
                        issue: null,
                    },
                ],
            },
        });
        expect(createRecipe).toHaveBeenCalledOnce();
        expect(createRecipe.mock.calls[0]?.[0]).toMatchObject({
            title: SIGNED_TITLE,
            visibility: 'private',
            status: 'published',
            sourceType: 'imported_public',
            statementKind: 'source',
            sourceKind: 'public_web',
            sourceUrl: 'https://example.com/recipes/soup',
            sourceAttribution: 'example.com',
            ingredients: [{ foodLookupId: BASIL.lookupId, quantity: { kind: 'exact', value: 2 }, unit: 'cup' }],
            steps: [{ instruction: SIGNED_STEP }],
        });
        expect(items.claimSave).toHaveBeenCalledOnce();
        expect(lines.setSavedKeys).toHaveBeenCalledOnce();
        expect(items.countSaveFailure).not.toHaveBeenCalled();
        expect(items.holdItem).not.toHaveBeenCalled();
        expect(items.payUnpaid).toHaveBeenCalledOnce();
        expect(allowance.admit).not.toHaveBeenCalled();
        expect(sourceRecordReads()).toBe(readsBefore);
    });
});

describe('a pasted ingredient list', () => {
    it('starts a reading job and takes one unit for it', async () => {
        createJob.mockImplementation((_owner, pasted) =>
            Promise.resolve({
                kind: 'created',
                record: makeParseJobRecord({
                    status: 'running',
                    expiresAt: new Date('2026-10-26T10:00:00.000Z'),
                    lines: pasted.map(({ sourceLine }, lineIndex) =>
                        makeParseJobLine({
                            lineIndex,
                            sourceLine,
                            status: 'pending',
                            proposal: null,
                            llmAttempts: null,
                            attempts: 0,
                        }),
                    ),
                }),
            }),
        );

        const answer = await app.send('POST', '/recipe-parse-jobs', { text: '2 cups flour\n1 tsp sa|t' });

        expect(answer).toMatchObject({
            status: 202,
            body: {
                id: '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d',
                status: 'running',
                createdAt: '2026-10-25T10:00:00.000Z',
                expiresAt: '2026-10-26T10:00:00.000Z',
                lines: [
                    {
                        lineIndex: 0,
                        sourceLine: '2 cups flour',
                        status: 'pending',
                        proposal: null,
                        progress: { phase: 'queued' },
                    },
                    {
                        lineIndex: 1,
                        sourceLine: '1 tsp sa|t',
                        status: 'pending',
                        proposal: null,
                        progress: { phase: 'queued' },
                    },
                ],
            },
        });
        expect(createJob).toHaveBeenCalledOnce();
        expect(createJob.mock.calls[0]?.[0]).toBe(COOK);
        expect(createJob.mock.calls[0]?.[3]).toEqual({
            kind: 'charge',
            channel: 'paste',
            units: 1,
            isPremium: false,
            principalKind: 'real',
        });
        expect(allowance.admit).not.toHaveBeenCalled();
        expect(sourceRecordReads()).toBe(readsBefore);
    });
});
