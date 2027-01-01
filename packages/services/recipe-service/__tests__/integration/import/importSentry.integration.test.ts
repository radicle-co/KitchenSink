/**
 * Integration — a forced error on the import, recipe-match and ingredient-search routes, from the real SDK with the
 * options the service starts with, and the real app. The planted words stand for the cook's recipe: no event,
 * transaction or log line may hold one. Each case first proves that the report it searches is there.
 */
import 'reflect-metadata';

import { randomUUID } from 'node:crypto';

import { Logger } from '@nestjs/common';
import * as Sentry from '@sentry/nestjs';
import { DrizzleQueryError } from 'drizzle-orm';
import { DatabaseError } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { NestRoutedLogger } from '@kitchensink/service-logging';
import type { BootedServiceApp } from '@kitchensink/service-test-harness';

import { captureReports, type CapturedReports } from '../../../src/__fixtures__/capturedReports.fixture.js';
import { ImportAllowanceDal } from '../../../src/common/dal/importAllowance.dal.js';
import { IMPORT_ID, UNLIMITED_PRIVATE_SLOTS, makeHeader } from '../../../src/import/__fixtures__/importFixtures.js';
import {
    RECIPE_IMPORT_ITEMS_DAL,
    RECIPE_IMPORT_LINES_DAL,
    RECIPE_IMPORTS_DAL,
} from '../../../src/import/import.tokens.js';
import { PRIVATE_SLOTS } from '../../../src/import/privateSlots.port.js';
import { FoodLookupsDal } from '../../../src/ingredients/dal/foodLookups.dal.js';
import { ResolutionMappingsDal } from '../../../src/ingredients/resolution/resolutionMappings.dal.js';
import {
    inMemoryParseJobMatches,
    makeParseJobLine,
    makeParseJobRecord,
    makeStoredProposal,
} from '../../../src/recipes/__fixtures__/parseJobMatches.fixture.js';
import { PARSE_JOB_MATCHES_DAL } from '../../../src/recipes/matchProposal.service.js';
import { PARSE_JOBS_DAL } from '../../../src/recipes/parseJobs.service.js';
import { VERIFICATION_QUEUE } from '../../../src/recipes/verification.queue.js';
import { asPrincipal } from '../../../tests/support/asPrincipal.js';
import { bearerFor, startFoodFake, type FoodFake } from '../../../tests/support/foodFake.js';
import { bootMockedRecipeApp } from '../../../tests/support/mockedRecipeApp.js';

const COOK = '01JIMPORTSENTRYCOOK000001';
const JOB_ID = '3f2504e0-4f89-11d3-9a0c-0305e82c3399';

// Made at run time, because an error report carries source lines. No space, so a word survives an address.
const TITLE = `title-${randomUUID()}`;
const STEP = `step-${randomUUID()}`;
const LINE = `line-${randomUUID()}`;
const CITATION = `citation-${randomUUID()}`;
// The page's facts of a pasted item.
const ADDRESS = `address-${randomUUID()}`;
const LICENCE = `licence-${randomUUID()}`;
const AUTHOR = `author-${randomUUID()}`;
// A language is at most 35 characters.
const LANGUAGE = `lang-${randomUUID().slice(0, 18)}`;
const MARKERS = [TITLE, STEP, LINE, CITATION, ADDRESS, LICENCE, AUTHOR, LANGUAGE];
const CONSTRAINT = 'recipe_import_items_recipe_check';

const create = {
    id: IMPORT_ID,
    expectedTotal: 1,
    matchMode: 'keepAsWritten',
    visibility: 'private',
    items: [
        {
            ordinal: 0,
            recipe: {
                title: TITLE,
                cuisine: 'American',
                servings: 4,
                prepTimeMinutes: 5,
                cookTimeMinutes: 10,
                totalTimeMinutes: 15,
                ingredientLines: [LINE],
                steps: [{ instruction: STEP }],
            },
            statement: { kind: 'book', citation: CITATION },
            evidence: {
                pasteDigest: 'a'.repeat(64),
                page: {
                    address: `https://example.com/${ADDRESS}`,
                    licence: LICENCE,
                    credit: { authors: [AUTHOR] },
                    language: LANGUAGE,
                },
            },
        },
    ],
};

/** A failed statement as the driver and Drizzle raise it, with every word in the values, the message and the detail. */
function failedStatement(): DrizzleQueryError {
    const words = MARKERS.join(' ');
    const refusal = Object.assign(new DatabaseError(`refused ${words}`, 0, 'error'), {
        severity: 'ERROR',
        code: '23514',
        detail: `Failing row contains (${words}).`,
        table: 'recipe_import_items',
        constraint: CONSTRAINT,
    });

    return new DrizzleQueryError('insert into "recipe_import_items" values ($1)', [words], refusal);
}

const imports = {
    insertHeader: vi.fn(),
    findHeader: vi.fn(),
    countsByStage: vi.fn(),
    verdictFingerprint: vi.fn(),
    countUnsavedPrivate: vi.fn(),
    moveCursor: vi.fn(),
    touch: vi.fn(),
};
const items = {
    upsertItems: vi.fn(),
    findPage: vi.fn(),
    payUnpaid: vi.fn(),
    findNeedingJob: vi.fn(),
    findParsing: vi.fn(),
    findSaveCandidates: vi.fn(),
};
const mappings = { findInForce: vi.fn(), findMemo: vi.fn() };
const lookups = { findBoundRootsByFoodIds: vi.fn() };
const job = makeParseJobRecord({
    id: JOB_ID,
    lines: [
        makeParseJobLine({
            sourceLine: LINE,
            proposal: makeStoredProposal({ raw: LINE, foods: [{ name: LINE, prep: null }] }),
        }),
    ],
});

let food: FoodFake;
let reports: CapturedReports;
let booted: BootedServiceApp;
const logged: string[] = [];
let seen = { events: 0, transactions: 0, logs: 0 };

/** Every event, transaction and log line of this case. */
function written() {
    return {
        events: reports.events.slice(seen.events),
        transactions: reports.transactions.slice(seen.transactions),
        // A warning goes to the console, an error to the tracker's own log.
        log: [...logged, ...reports.logs.slice(seen.logs)].join('\n'),
    };
}

/** One request, then a flush of what it reports. @sideEffect One HTTP request. */
async function call(method: string, path: string, body?: string): Promise<number> {
    const response = await asPrincipal(COOK, () =>
        fetch(`${booted.baseUrl}/api/v1${path}`, {
            method,
            headers: { authorization: bearerFor(COOK), 'content-type': 'application/json' },
            ...(body === undefined ? {} : { body }),
        }),
    );

    await response.text();
    await Sentry.flush(5_000);

    return response.status;
}

/** The transaction of the request to `path`, or an empty text. */
function transactionOf(path: string): string {
    return written().transactions.find((text) => text.includes(`"url.path":"/api/v1${path}"`)) ?? '';
}

/** Wait for `events` events and for the transaction of the request to `path`. */
async function reported(events: number, path: string): Promise<void> {
    await vi.waitFor(
        () => {
            expect(written().events).toHaveLength(events);
            expect(transactionOf(path)).not.toBe('');
        },
        { timeout: 10_000 },
    );
}

/** No planted word anywhere in what left the process. */
function expectNoMarker(): void {
    const { events, transactions, log } = written();
    const text = [...events, ...transactions, log].join('\n');

    for (const word of MARKERS) {
        expect(text).not.toContain(word);
    }
}

beforeAll(async () => {
    reports = await captureReports();

    for (const level of ['debug', 'info', 'log', 'warn', 'error'] as const) {
        vi.spyOn(console, level).mockImplementation((...parts: unknown[]) => {
            logged.push(parts.map(String).join(' '));
        });
    }

    food = await startFoodFake();
    booted = await bootMockedRecipeApp({
        foodServiceUrl: food.origin,
        doubles: [
            { provide: RECIPE_IMPORTS_DAL, useValue: imports },
            { provide: RECIPE_IMPORT_ITEMS_DAL, useValue: items },
            {
                provide: RECIPE_IMPORT_LINES_DAL,
                useValue: { findLinkedForItem: vi.fn(), listFlaggable: vi.fn() },
            },
            { provide: ImportAllowanceDal, useValue: { stateOf: vi.fn() } },
            { provide: PRIVATE_SLOTS, useValue: UNLIMITED_PRIVATE_SLOTS },
            { provide: ResolutionMappingsDal, useValue: mappings },
            { provide: FoodLookupsDal, useValue: lookups },
            { provide: PARSE_JOBS_DAL, useValue: { getJob: () => Promise.resolve(job) } },
            { provide: PARSE_JOB_MATCHES_DAL, useValue: inMemoryParseJobMatches(new Map([[JOB_ID, COOK]])) },
            { provide: VERIFICATION_QUEUE, useValue: { enqueue: vi.fn() } },
        ],
    });
    // The harness boots with no logger. This is the service's own.
    Logger.overrideLogger(new NestRoutedLogger());
});

beforeEach(async () => {
    await Sentry.flush(5_000);
    seen = {
        events: reports.events.length,
        transactions: reports.transactions.length,
        logs: reports.logs.length,
    };
    logged.length = 0;
    food.down = false;
    mappings.findInForce.mockReset();
    imports.insertHeader.mockResolvedValue({ kind: 'created', header: makeHeader({ visibility: 'private' }) });
    imports.findHeader.mockResolvedValue(makeHeader({ visibility: 'private' }));
    items.payUnpaid.mockResolvedValue({ kind: 'nothing' });
    items.findNeedingJob.mockResolvedValue([]);
    items.findParsing.mockResolvedValue([]);
});

afterAll(async () => {
    await booted.close();
    await food.close();
    await reports.close();
    vi.restoreAllMocks();
});

describe('a forced error leaves no recipe word in an event, a transaction or a log line', () => {
    it.each([
        ['a body that is no JSON', JSON.stringify(create).replace(`"${TITLE}"`, `"${TITLE}"x`)],
        ['a body that the schema refuses', JSON.stringify({ ...create, expectedTotal: TITLE })],
    ])('in the parse: %s', async (_case, body) => {
        expect(await call('POST', '/import', body)).toBe(400);
        await reported(0, '/import');

        expect(written().log).toContain('/api/v1/import');
        expectNoMarker();
    });

    it.each([
        ['the store of the file', '/import', JSON.stringify(create), items.upsertItems],
        ['the save', `/import/${IMPORT_ID}/advance`, '{}', items.findSaveCandidates],
    ])('in the database, at %s', async (_case, path, body, statement) => {
        statement.mockRejectedValueOnce(failedStatement());

        expect(await call('POST', path, body)).toBe(500);
        await reported(1, path);

        expect(written().events.join('\n')).toContain(`constraint ${CONSTRAINT}`);
        expect(written().log).toContain(`constraint ${CONSTRAINT}`);
        expectNoMarker();
    });

    it('in the read of the curated tier while a line is matched', async () => {
        mappings.findInForce.mockRejectedValue(failedStatement());

        const path = `/recipe-parse-jobs/${JOB_ID}/matches`;

        expect(await call('POST', path)).toBe(202);
        await reported(0, path);

        expect(written().log).toContain("Proposal tier 'curated' failed");
        expectNoMarker();
    });

    it.each([
        ['answered', false, 500],
        ['refused', true, 502],
    ])('after a food search over HTTP that is %s', async (outcome, down, status) => {
        food.down = down;
        lookups.findBoundRootsByFoodIds.mockRejectedValueOnce(failedStatement());

        // Words of its own for each case, because the catalog answers a repeated search without a call.
        expect(await call('GET', `/ingredients/search?q=${LINE}-${outcome}`)).toBe(status);
        await reported(1, '/ingredients/search');

        const event = written().events.at(0) ?? '';
        const transaction = transactionOf('/ingredients/search');

        // The records of the outgoing call are there, in both reports, and keep their path.
        expect(event).toContain(`"url":"${food.origin}/api/v1/foods/search"`);
        expect(transaction).toContain(`"url.full":"${food.origin}/api/v1/foods/search"`);
        expectNoMarker();
    });
});
