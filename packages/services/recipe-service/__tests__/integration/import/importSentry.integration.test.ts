/**
 * Integration — a forced error on the import, recipe-match and ingredient-search routes, from the real SDK with the
 * options the service starts with, and the real app. The planted words stand for the cook's recipe: no event, transaction or
 * log line may hold one. Each case first proves that the report it searches is there.
 */
import 'reflect-metadata';

import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';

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
import { bearerFor } from '../../../tests/support/foodFake.js';
import { bootMockedRecipeApp } from '../../../tests/support/mockedRecipeApp.js';

const COOK = '01JIMPORTSENTRYCOOK000001';
const JOB_ID = '3f2504e0-4f89-11d3-9a0c-0305e82c3399';

// Made at run time, because an error report carries source lines. No space, so a word survives an address.
const TITLE = `title-${randomUUID()}`;
const STEP = `step-${randomUUID()}`;
const LINE = `line-${randomUUID()}`;
const CITATION = `citation-${randomUUID()}`;
const MARKERS = [TITLE, STEP, LINE, CITATION];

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
        },
    ],
};

/** A failed statement as the driver and Drizzle raise it, with every word in the values, the message and the detail. */
function failedStatement(): DrizzleQueryError {
    const words = MARKERS.join(' ');
    const refusal = Object.assign(new DatabaseError(`refused ${words}`, 0, 'error'), {
        code: '23514',
        detail: `Failing row contains (${words}).`,
        table: 'recipe_import_items',
        constraint: 'recipe_import_items_recipe_check',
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

/**
 * Food's search, over HTTP. It closes each connection: the SDK records an outgoing call in the scope that opened the
 * socket, so a reused one would put the record in an earlier request's report.
 */
let foodDown = false;
let foodOrigin = '';
const food = createServer((_request, response) => {
    response.writeHead(foodDown ? 500 : 200, { 'content-type': 'application/json', connection: 'close' });
    response.end(JSON.stringify({ results: [] }));
});

let reports: CapturedReports | undefined;
let booted: BootedServiceApp;
const logged: string[] = [];
let seen = { events: 0, transactions: 0, logs: 0 };

/** Every event, transaction and log line of this case. */
function written() {
    return {
        events: (reports?.events ?? []).slice(seen.events),
        transactions: (reports?.transactions ?? []).slice(seen.transactions),
        // A warning goes to the console, an error to the tracker's own log.
        log: [...logged, ...(reports?.logs ?? []).slice(seen.logs)].join('\n'),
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

/** Wait for the reports of `events` events and at least one transaction. */
async function reported(events: number): Promise<void> {
    await vi.waitFor(
        () => {
            expect(written().events).toHaveLength(events);
            expect(written().transactions).not.toEqual([]);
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

    await new Promise<void>((resolve) => food.listen(0, '127.0.0.1', resolve));

    const address = food.address();

    if (address === null || typeof address === 'string') {
        throw new Error('the food stub has no port');
    }

    foodOrigin = `http://127.0.0.1:${String(address.port)}`;
    booted = await bootMockedRecipeApp({
        foodServiceUrl: foodOrigin,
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
            { provide: PARSE_JOBS_DAL, useValue: { getJob: async () => job } },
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
        events: reports?.events.length ?? 0,
        transactions: reports?.transactions.length ?? 0,
        logs: reports?.logs.length ?? 0,
    };
    logged.length = 0;
    foodDown = false;
    imports.insertHeader.mockResolvedValue({ kind: 'created', header: makeHeader({ visibility: 'private' }) });
    imports.findHeader.mockResolvedValue(makeHeader({ visibility: 'private' }));
    items.payUnpaid.mockResolvedValue({ kind: 'nothing' });
    items.findNeedingJob.mockResolvedValue([]);
    items.findParsing.mockResolvedValue([]);
});

afterAll(async () => {
    await booted?.close();
    food.close();
    await reports?.close();
    vi.restoreAllMocks();
});

describe('a forced error leaves no recipe word in an event, a transaction or a log line', () => {
    it.each([
        ['a body that is no JSON', JSON.stringify(create).slice(0, -1)],
        ['a body that the schema refuses', JSON.stringify({ ...create, expectedTotal: 'many' })],
    ])('in the parse: %s', async (_case, body) => {
        expect(await call('POST', '/import', body)).toBe(400);
        await reported(0);

        expect(written().transactions.join('\n')).toContain('/api/v1/import');
        expect(written().log).toContain('/api/v1/import');
        expectNoMarker();
    });

    it.each([
        ['the store of the file', '/import', JSON.stringify(create), items.upsertItems],
        ['the save', `/import/${IMPORT_ID}/advance`, '{}', items.findSaveCandidates],
    ])('in the database, at %s', async (_case, path, body, statement) => {
        statement.mockRejectedValueOnce(failedStatement());

        expect(await call('POST', path, body)).toBe(500);
        await reported(1);

        expect(written().events.join('\n')).toContain('recipe_import_items_recipe_check');
        expect(written().log).toContain('recipe_import_items_recipe_check');
        expectNoMarker();
    });

    it('in the read of the curated tier while a line is matched', async () => {
        mappings.findInForce.mockRejectedValue(failedStatement());

        await call('POST', `/recipe-parse-jobs/${JOB_ID}/matches`);
        await reported(0);

        expect(written().log).toContain("Proposal tier 'curated' failed");
        expectNoMarker();
    });

    it.each([
        ['answered', false, 500],
        ['refused', true, 502],
    ])('after a food search over HTTP that is %s', async (outcome, down, status) => {
        foodDown = down;
        lookups.findBoundRootsByFoodIds.mockRejectedValueOnce(failedStatement());

        // Words of its own for each case, because the catalog answers a repeated search without a call.
        expect(await call('GET', `/ingredients/search?q=${LINE}-${outcome}`)).toBe(status);
        await reported(1);

        const [event = ''] = written().events;
        const transaction =
            written().transactions.find((text) => text.includes('"transaction":"GET /api/v1/ingredients/search"')) ??
            '';

        // The records of the outgoing call are there, in both reports, and keep their path.
        expect(event).toContain(`"url":"${foodOrigin}/api/v1/foods/search"`);
        expect(transaction).toContain(`"url.full":"${foodOrigin}/api/v1/foods/search"`);
        expectNoMarker();
    });
});
