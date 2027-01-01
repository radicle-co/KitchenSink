/**
 * The two lookups of a public recipe's address, through the booted app with its data access doubled
 * (`docs/CODING_STANDARDS.md` §7.1a). Which rows the reads match is proved in the LOCAL e2e tier.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { BootedServiceApp } from '@kitchensink/service-test-harness';

import { makeRecipeRow, OPEN_CONTENT_READINGS } from '../../../src/__fixtures__/index.js';
import { CONTENT_READINGS } from '../../../src/publicRead/contentReadings.provider.js';
import { PublicAddressDal, type PublicAddressRow } from '../../../src/publicRead/dal/publicAddress.dal.js';
import { asPrincipal } from '../../../tests/support/asPrincipal.js';
import { bootMockedRecipeApp } from '../../../tests/support/mockedRecipeApp.js';

const OWNER = '01JPUBLICADDRESS0000000001';

const ENDED = '11111111-0000-4000-8000-000000000001';
const UNKNOWN = '11111111-0000-4000-8000-000000000002';

const ids = (n: string): { readonly rowId: string; readonly publicId: string } => ({
    rowId: `22222222-0000-4000-8000-0000000000${n}`,
    publicId: `33333333-0000-4000-8000-0000000000${n}`,
});

const OPEN = ids('01');
const PRIVATE = ids('02');
const DRAFT = ids('03');
const DELETED = ids('04');
const MARKED = ids('05');

function row(recipe: ReturnType<typeof ids>, overrides: Partial<PublicAddressRow> = {}): PublicAddressRow {
    return {
        ...makeRecipeRow({ id: recipe.rowId, ownerId: OWNER, visibility: 'public', status: 'published' }),
        heldFromReaders: false,
        publicId: recipe.publicId,
        ...overrides,
    };
}

const ROWS: readonly PublicAddressRow[] = [
    row(OPEN),
    row(PRIVATE, { visibility: 'private' }),
    row(DRAFT, { status: 'draft' }),
    row(DELETED, { deletedAt: new Date('2026-01-01T00:00:00.000Z') }),
    row(MARKED, { authorErased: true }),
];

const dal = {
    isRetired: (publicId: string) => Promise.resolve(publicId === ENDED),
    findRecipe: (id: string) =>
        Promise.resolve(ROWS.find((found) => found.id === id.toLowerCase() || found.publicId === id.toLowerCase())),
} satisfies Pick<PublicAddressDal, 'isRetired' | 'findRecipe'>;

/** Differ between any two requests, whatever they ask. */
const PER_REQUEST_HEADERS = new Set(['date', 'x-request-id', 'x-ratelimit-remaining', 'x-ratelimit-reset']);

interface Answer {
    readonly status: number;
    readonly body: string;
    readonly headers: Record<string, string>;
}

async function ask(app: BootedServiceApp, path: string, headers: Record<string, string> = {}): Promise<Answer> {
    const response = await fetch(`${app.baseUrl}/api/v1/public/${path}`, { headers });

    return {
        status: response.status,
        body: await response.text(),
        headers: Object.fromEntries(
            [...response.headers].map(([name, value]) => [name, PER_REQUEST_HEADERS.has(name) ? 'changes' : value]),
        ),
    };
}

const retired = (app: BootedServiceApp, id: string, locale = 'en-US'): Promise<Answer> =>
    ask(app, `${locale}/recipes/${id}/retired`);

const address = (app: BootedServiceApp, id: string, locale = 'en-US'): Promise<Answer> =>
    ask(app, `${locale}/recipes/${id}/address`);

describe('the public address lookups', () => {
    let app: BootedServiceApp;

    beforeAll(async () => {
        app = await bootMockedRecipeApp({
            doubles: [
                { provide: PublicAddressDal, useValue: dal },
                { provide: CONTENT_READINGS, useValue: OPEN_CONTENT_READINGS },
            ],
        });
    });

    afterAll(async () => {
        await app.close();
    });

    describe('whether an id ended', () => {
        it('says yes for an ended id', async () => {
            const answer = await retired(app, ENDED);

            expect([answer.status, JSON.parse(answer.body)]).toEqual([200, { retired: true }]);
            expect(answer.headers['cache-control']).toBe('no-store');
        });

        it('gives one answer for every other address', async () => {
            const answers = [
                await retired(app, OPEN.publicId),
                await retired(app, PRIVATE.publicId),
                await retired(app, UNKNOWN),
                await retired(app, 'soup'),
                await retired(app, ENDED, 'fr-FR'),
            ];

            expect([answers[0]?.status, answers[0]?.body]).toEqual([200, '{"retired":false}']);

            for (const answer of answers) {
                expect(answer).toEqual(answers[0]);
            }
        });
    });

    describe('the public address of a recipe', () => {
        let notAvailable: Answer;

        beforeEach(async () => {
            notAvailable = await address(app, UNKNOWN);
        });

        it.each([OPEN.rowId, OPEN.publicId, MARKED.publicId])(
            'is the public id and nothing else, asked by %s',
            async (id) => {
                const answer = await address(app, id);

                expect(answer.status).toBe(200);
                expect(JSON.parse(answer.body)).toEqual({
                    publicId: id === MARKED.publicId ? MARKED.publicId : OPEN.publicId,
                });
                expect(answer.headers['cache-control']).toBe('no-store');
            },
        );

        it('answers an address with no recipe with the one body', async () => {
            expect([notAvailable.status, notAvailable.body]).toEqual([404, '{"code":"NOT_AVAILABLE"}']);
            expect(notAvailable.headers['cache-control']).toBe('no-store');
        });

        it.each([
            ['private, by its row id', PRIVATE.rowId],
            ['private, by its public id', PRIVATE.publicId],
            ['a draft, by its row id', DRAFT.rowId],
            ['a draft, by its public id', DRAFT.publicId],
            ['deleted, by its row id', DELETED.rowId],
            ['deleted, by its public id', DELETED.publicId],
            ['marked, by its row id', MARKED.rowId],
            ['no UUID', 'soup'],
        ])('answers a recipe that is %s as an address with no recipe', async (_case, id) => {
            await expect(address(app, id)).resolves.toEqual(notAvailable);
        });

        it('answers a locale that is no route locale as an address with no recipe', async () => {
            await expect(address(app, OPEN.publicId, 'fr-FR')).resolves.toEqual(notAvailable);
        });
    });

    it('gives `HEAD` without a login the status of `GET`', async () => {
        for (const path of [`en-US/recipes/${OPEN.publicId}/address`, `en-US/recipes/${ENDED}/retired`]) {
            const head = await fetch(`${app.baseUrl}/api/v1/public/${path}`, { method: 'HEAD' });

            expect(head.status).toBe((await ask(app, path)).status);
        }
    });

    it('answers the owner the same bytes as a caller without a credential', async () => {
        for (const path of [`en-US/recipes/${PRIVATE.publicId}/address`, `en-US/recipes/${ENDED}/retired`]) {
            const anonymous = await ask(app, path);
            const owner = await asPrincipal(OWNER, () => ask(app, path, { authorization: 'Bearer owner' }));

            expect(owner).toEqual(anonymous);
        }
    });
});

describe('the public address lookups with the readings as built', () => {
    let app: BootedServiceApp;

    beforeAll(async () => {
        app = await bootMockedRecipeApp({ doubles: [{ provide: PublicAddressDal, useValue: dal }] });
    });

    afterAll(async () => {
        await app.close();
    });

    it('gives no address, also for a recipe that is otherwise open', async () => {
        const answer = await address(app, OPEN.publicId);

        expect([answer.status, answer.body]).toEqual([404, '{"code":"NOT_AVAILABLE"}']);
    });
});
