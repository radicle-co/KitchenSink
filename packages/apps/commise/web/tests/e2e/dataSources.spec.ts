import { expect, test, type Locator, type Page } from '@playwright/test';

import { signInWithTicket } from './utils/auth';
import { route } from './utils/basePath';
import { mockRecipeApi } from './utils/recipeApi';
import { SOURCES } from './utils/dataSourcesFixture';
import { expectBackPinnedWhileScrolling, expectEyebrowBackAndNoBar } from './utils/pinnedBackBar';
import { applyTextScale } from './utils/textScale';

/**
 * Curated plan R55 (U25), through the real web app: a signed-in cook opens the Data sources page from Profile, at
 * `/{locale}/legal/sources`, and finds USDA and Ciqual with their licence links. The food-service read
 * (`GET /api/v1/foods/sources`) and the shell's reads (`mockRecipeApi`, which also files this spec in the mocked
 * tier) are intercepted, so this proves the page's wiring and states in a real browser, never a deploy.
 *
 * The page reads food-service from the browser (plan 002 S5, `NEXT_PUBLIC_FOOD_API_URL`), so the interception sees
 * the read. Selectors are role and label only.
 */

test.describe('the Data sources page (curated plan R55)', () => {
    test('Profile opens it, and it lists USDA and Ciqual with their licence links', async ({ page }) => {
        await signInWithTicket(page);
        // The shell's identity and recipe reads; the food route below is registered later, so it wins.
        await mockRecipeApi(page);
        await page.route('**/api/v1/foods/sources', (request) => request.fulfill({ json: SOURCES }));

        await page.goto(route('/profile'));
        await page.getByRole('link', { name: /Food data sources/ }).click();

        await expect(page).toHaveURL(/\/legal\/sources$/u);
        await expect(page.getByRole('heading', { level: 1, name: 'Data sources' })).toBeVisible();

        // §9.2: each card is headed by its PUBLISHER.
        const usda = page.getByRole('region', {
            name: 'U.S. Department of Agriculture, Agricultural Research Service',
        });
        await expect(
            usda.getByRole('link', { name: 'CC0 1.0 Universal, license for USDA (opens in a new tab)' }),
        ).toHaveAttribute('href', 'https://creativecommons.org/publicdomain/zero/1.0/');
        await expect(usda).not.toContainText('We converted some of its values');

        const ciqual = page.getByRole('region', { name: 'Anses' });
        await expect(
            ciqual.getByRole('link', {
                name: 'Licence Ouverte / Open Licence 2.0, license for Ciqual (opens in a new tab)',
            }),
        ).toHaveAttribute('href', 'https://www.etalab.gouv.fr/licence-ouverte-open-licence/');
        await expect(ciqual).toContainText('Anses. 2025. Table de composition nutritionnelle des aliments Ciqual.');
        await expect(ciqual).toContainText('We converted some of its values to the units this app uses.');
    });

    test('a failed read offers Try again, which reads again', async ({ page }) => {
        await signInWithTicket(page);
        // The shell's identity and recipe reads; the food route below is registered later, so it wins.
        await mockRecipeApi(page);
        // Every read fails until Try again is pressed: the food read retries a 5xx on its own
        // (`shouldRetryFoodServiceFailure`), so failing only the first request would never reach the error state.
        let failing = true;
        await page.route('**/api/v1/foods/sources', (request) =>
            failing ? request.fulfill({ status: 503 }) : request.fulfill({ json: SOURCES }),
        );

        await page.goto(route('/legal/sources'));
        const main = page.getByRole('main');

        await expect(main.getByRole('alert')).toContainText('We couldn’t load the data sources.', { timeout: 15_000 });

        failing = false;
        await main.getByRole('button', { name: 'Try again' }).click();

        await expect(
            main.getByRole('region', { name: 'U.S. Department of Agriculture, Agricultural Research Service' }),
        ).toBeVisible();
    });

    test('Try again keeps focus while it reads again, a second failure is announced again, and success focuses the heading', async ({
        page,
    }) => {
        // WCAG 2.2 SC 2.4.3 and 4.1.3 (`docs/design/readSurfacesEvaluation.md` D3, design §S16 "States": "Focus stays
        // where it is, and the alert announces itself"). A 404 is not retried by the read, so each attempt settles at
        // once; the retried request is held, so the in-flight state can be observed.
        await signInWithTicket(page);
        // The shell's identity and recipe reads; the food route below is registered later, so it wins.
        await mockRecipeApi(page);
        let attempts = 0;
        let release: () => void = () => undefined;
        const held = new Promise<void>((resolve) => {
            release = resolve;
        });
        await page.route('**/api/v1/foods/sources', async (request) => {
            attempts += 1;

            if (attempts === 2) {
                await held;
            }

            await request.fulfill({ status: 404 });
        });

        await page.goto(route('/legal/sources'));
        const main = page.getByRole('main');
        const tryAgain = main.getByRole('button', { name: 'Try again' });

        await expect(main.getByRole('alert')).toContainText('We couldn’t load the data sources.');
        const firstAlert = await main.getByRole('alert').elementHandle();

        await tryAgain.focus();
        await page.keyboard.press('Enter');

        // In flight: the same control, still focused, marked busy.
        await expect(tryAgain).toHaveAttribute('aria-busy', 'true');
        await expect(tryAgain).toBeFocused();

        release();

        // Settled as a failure again: focus never left Try again, and the alert is a new node, which is what makes a
        // screen reader speak the same words a second time.
        await expect(tryAgain).not.toHaveAttribute('aria-busy', 'true');
        await expect(tryAgain).toBeFocused();
        await expect(main.getByRole('alert')).toContainText('We couldn’t load the data sources.');
        expect(await firstAlert?.evaluate((node) => node.isConnected)).toBe(false);

        // A retry that succeeds takes Try again away; focus goes to the page's heading, not to the page.
        await page.unroute('**/api/v1/foods/sources');
        await page.route('**/api/v1/foods/sources', (request) => request.fulfill({ json: SOURCES }));
        await page.keyboard.press('Enter');

        await expect(
            main.getByRole('region', { name: 'U.S. Department of Agriculture, Agricultural Research Service' }),
        ).toBeVisible();
        await expect(main.getByRole('heading', { level: 1, name: 'Data sources' })).toBeFocused();
    });
});

/**
 * The pinned back bar (`docs/design/uiRefreshWorkshop5/pinnedBackBar.md` §6). Below 840 Back is pinned in a bar and is
 * reachable wherever the page is scrolled; from 840 the header's eyebrow is the Back and the fixed bar is not displayed.
 * The viewport is short on purpose so the page really scrolls (the helper fails if it did not).
 */
test.describe('the Data sources page: the pinned back bar', () => {
    test.describe('at 390', () => {
        test.use({ viewport: { width: 390, height: 260 } });

        test('Back stays in view at the end of the page, is never covered by a focused control, and goes to Profile', async ({
            page,
        }) => {
            await signInWithTicket(page);
            await mockRecipeApi(page);
            await page.route('**/api/v1/foods/sources', (request) => request.fulfill({ json: SOURCES }));

            await page.goto(route('/legal/sources'));
            // The sources are the page's focusable content: wait for them, or the Tab walk has nothing to walk.
            await expect(page.getByRole('region', { name: 'Anses' })).toBeVisible();

            await expectBackPinnedWhileScrolling(page, 'Back to Profile', /\/profile\/?$/u);
        });
    });

    test.describe('at 1280', () => {
        test.use({ viewport: { width: 1280, height: 900 } });

        test('the eyebrow link is the Back and the fixed bar is not displayed', async ({ page }) => {
            await signInWithTicket(page);
            await mockRecipeApi(page);
            await page.route('**/api/v1/foods/sources', (request) => request.fulfill({ json: SOURCES }));

            await page.goto(route('/legal/sources'));
            await expect(page.getByRole('heading', { level: 1, name: 'Data sources' })).toBeVisible();

            await expectEyebrowBackAndNoBar(page, 'Back to Profile');
        });
    });
});

/**
 * 003A-DATASOURCES2: the frame is right in the page as it is sent, before any script runs. A `page.request` read is the
 * server's HTML, with the context's cookies.
 */
test.describe('the Data sources page as it is sent', () => {
    test('to a cook, it has the app navigation and no way to sign in', async ({ page }) => {
        await signInWithTicket(page);

        const html = await (await page.request.get(route('/legal/sources'))).text();

        expect(html).toContain('<nav');
        expect(html).not.toContain('Create account');
    });

    test.describe('to a reader without a session', () => {
        test.use({ storageState: { cookies: [], origins: [] } });

        test('it has the public header and no app navigation', async ({ page }) => {
            const html = await (await page.request.get(route('/legal/sources'))).text();

            expect(html).toContain('Create account');
            expect(html).not.toContain('<nav');
        });

        test('it lists USDA and Ciqual at the same address, asked for with no credential', async ({ page }) => {
            const credentials: (string | undefined)[] = [];
            await page.route('**/api/v1/foods/sources', (request) => {
                credentials.push(request.request().headers()['authorization']);

                return request.fulfill({ json: SOURCES });
            });

            await page.goto(route('/legal/sources'));

            await expect(page.getByRole('heading', { level: 1, name: 'Data sources' })).toBeVisible();
            await expect(
                page.getByRole('link', { name: 'CC0 1.0 Universal, license for USDA (opens in a new tab)' }),
            ).toBeVisible();
            await expect(page.getByRole('region', { name: 'Anses' })).toBeVisible();
            await expect(page).toHaveURL(/\/legal\/sources$/u);
            await expect(page.getByRole('navigation')).toHaveCount(0);
            await expect(page.getByRole('link', { name: /^Back/u })).toHaveCount(0);
            await expect(page.getByRole('button', { name: /^Back/u })).toHaveCount(0);
            expect(credentials.length).toBeGreaterThan(0);
            expect(credentials.every((credential) => credential === undefined)).toBe(true);
        });
    });
});

/** The register's longest database name (CoFID), and its credit. */
const LONGEST = {
    ...SOURCES.sources[1],
    id: 'cofid',
    shortName: 'CoFID',
    name: "McCance and Widdowson's Composition of Foods Integrated Dataset",
    publisher: 'Public Health England',
    edition: '2021',
    attribution:
        "Contains public sector information licensed under the Open Government Licence v3.0: McCance and Widdowson's Composition of Foods Integrated Dataset 2021.",
    attributionLanguage: 'en',
};

/** A source named in one long word, with a web address in its credit. */
const LONG_WORD = {
    ...SOURCES.sources[1],
    id: 'fsvo',
    shortName: 'Livsmedelsdatabasen',
    name: 'Bundeslebensmittelschlüssel Livsmedelsdatabasen Matvaretabellen',
    publisher: 'Federal Food Safety and Veterinary Office',
    attribution: 'Swiss Food Composition Database, https://naehrwertdaten.ch/.',
};

/** Livsmedelsverket: its Swedish credit holds a date. */
const SWEDISH = {
    ...SOURCES.sources[1],
    id: 'livsmedelsverket',
    shortName: 'Livsmedelsdatabasen',
    name: 'Livsmedelsdatabasen',
    publisher: 'Livsmedelsverket',
    edition: '2026-07-01',
    attribution: 'Livsmedelsverkets Livsmedelsdatabas version 2026-07-01.',
    attributionLanguage: 'sv',
};

/** The signed-in page on these sources, at a window of this width and text scale, with its fonts loaded. */
async function openSources(page: Page, sources: readonly object[], width: number, scale = 1): Promise<void> {
    await page.setViewportSize({ width, height: 800 });
    await signInWithTicket(page);
    await mockRecipeApi(page);
    await page.route('**/api/v1/foods/sources', (request) => request.fulfill({ json: { sources } }));
    await page.goto(route('/legal/sources'));
    // Scoped to the page: the toast host is a region too.
    await expect(page.getByRole('main').getByRole('region').first()).toBeVisible();
    await applyTextScale(page, scale);
    await page.evaluate(() => document.fonts.ready);
}

/** The card of a publisher. */
const cardOf = (page: Page, publisher: string): Locator => page.getByRole('region', { name: publisher });

const USDA_PUBLISHER = SOURCES.sources[0].publisher;

/**
 * The first line box of an element's text, or of its first child's: the glyph box plus half the leading on each side.
 */
function firstLine(node: Element, of: string): { readonly top: number; readonly bottom: number } {
    const target = of === 'child' ? (node.firstElementChild ?? node) : node;
    const range = document.createRange();
    range.selectNodeContents(target);
    const glyphs = range.getClientRects().item(0) ?? range.getBoundingClientRect();
    const half = (Number.parseFloat(getComputedStyle(target).lineHeight) - glyphs.height) / 2;

    return { top: glyphs.top - half, bottom: glyphs.bottom + half };
}

test.describe('the Data sources card', () => {
    for (const [width, scale] of [
        [390, 1],
        [320, 2],
    ] as const) {
        test(`at ${String(width)} and text scale ${String(scale)}, each link is 44 px high or more and takes every touch on its middle line`, async ({
            page,
        }) => {
            await openSources(page, SOURCES.sources, width, scale);
            const links = await page.getByRole('region').getByRole('link').all();
            expect(links).toHaveLength(4);

            for (const link of links) {
                await link.evaluate((node) => {
                    node.scrollIntoView({ block: 'center' });
                });
                const found = await link.evaluate((node) => {
                    const box = node.getBoundingClientRect();
                    const middle = box.left + box.width / 2;
                    const points = [box.top + 0.5, box.bottom - 0.5];

                    for (let y = box.top + 2; y < box.bottom; y += 2) {
                        points.push(y);
                    }

                    return {
                        height: box.height,
                        missed: points.filter((y) => !node.contains(document.elementFromPoint(middle, y))),
                    };
                });

                expect(found.height).toBeGreaterThanOrEqual(44);
                expect(found.missed).toEqual([]);
            }
        });
    }

    test('at 320 px and 200% text no text is larger than its box, and the page does not scroll sideways', async ({
        page,
    }) => {
        const sources = [SOURCES.sources[0], LONGEST, LONG_WORD];
        await openSources(page, sources, 320, 2);
        await expect(cardOf(page, LONG_WORD.publisher)).toBeVisible();

        for (const card of await page.getByRole('region').all()) {
            const tooLarge = await card.evaluate((node) =>
                [...node.querySelectorAll<HTMLElement>('h2, p, dt, dd, a')]
                    .filter(
                        (text) =>
                            text.clientWidth > 0 &&
                            (text.scrollWidth > text.clientWidth + 1 || text.scrollHeight > text.clientHeight + 1),
                    )
                    .map((text) => text.textContent),
            );

            expect(tooLarge).toEqual([]);
        }

        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
        // A publisher's long word stays whole: the card's side padding does not grow with the text.
        const lines = await cardOf(page, USDA_PUBLISHER)
            .getByRole('heading')
            .evaluate((node) => {
                const words = node.textContent;
                const range = document.createRange();
                const text = node.firstChild ?? node;
                range.setStart(text, words.indexOf('Department'));
                range.setEnd(text, words.indexOf('Department') + 'Department'.length);

                return range.getClientRects().length;
            });
        expect(lines).toBe(1);
    });

    test('at 390 and 200% text each date stays on one line', async ({ page }) => {
        await openSources(page, [SOURCES.sources[0], SWEDISH], 390, 2);

        // The line boxes of each date span, card after card.
        const lines = async (): Promise<readonly number[]> => {
            const cards = await page.getByRole('region').all();
            const boxes = await Promise.all(
                cards.map((card) =>
                    card.evaluate((node) =>
                        [...node.querySelectorAll('.whitespace-nowrap')].map((date) => date.getClientRects().length),
                    ),
                ),
            );

            return boxes.flat();
        };

        // Four in the USDA edition; one in the Swedish edition and one in its credit.
        expect(await lines()).toEqual([1, 1, 1, 1, 1, 1]);

        // The row proves something only if a date would break without the rule.
        await page.addStyleTag({ content: '.whitespace-nowrap { white-space: normal !important; }' });
        expect(Math.max(...(await lines()))).toBeGreaterThan(1);
    });

    for (const [width, scale, beside] of [
        [390, 1, true],
        [320, 1, false],
        [390, 2, false],
    ] as const) {
        test(`at ${String(width)} and text scale ${String(scale)}, a term stands ${beside ? 'beside' : 'above'} its value`, async ({
            page,
        }) => {
            await openSources(page, SOURCES.sources, width, scale);
            const card = cardOf(page, USDA_PUBLISHER);
            const [term, value] = [card.getByRole('term').first(), card.getByRole('definition').first()];
            const termBox = await term.boundingBox();
            const valueBox = await value.boundingBox();

            if (termBox === null || valueBox === null) {
                throw new Error('the edition row is not drawn');
            }

            if (beside) {
                expect(valueBox.x).toBeGreaterThanOrEqual(termBox.x + termBox.width - 1);
                expect(Math.abs(valueBox.y - termBox.y)).toBeLessThanOrEqual(1);
            } else {
                expect(valueBox.y).toBeGreaterThanOrEqual(termBox.y + termBox.height - 1);
                expect(Math.abs(valueBox.x - termBox.x)).toBeLessThanOrEqual(1);
            }

            // The license row: the link is taller than its words, so the words' line is what is measured.
            const licenceTerm = await card.getByRole('term').nth(1).evaluate(firstLine, 'self');
            const words = await card.getByRole('link', { name: /license for USDA/u }).evaluate(firstLine, 'child');

            expect(Math.abs(words.top - (beside ? licenceTerm.top : licenceTerm.bottom))).toBeLessThanOrEqual(1);
        });
    }

    for (const [width, reach, valueStart] of [
        [390, 8, 76],
        [1280, 12, 92],
    ] as const) {
        test(`at ${String(width)}, the credit fill reaches ${String(reach)} px past the terms`, async ({ page }) => {
            await openSources(page, SOURCES.sources, width);
            const card = cardOf(page, USDA_PUBLISHER);
            const editionTerm = await card.getByRole('term').first().boundingBox();
            const creditTerm = await card.getByRole('term').nth(2).boundingBox();
            const creditValue = await card.getByRole('definition').nth(2).boundingBox();
            const fill = await card
                .getByRole('term')
                .nth(2)
                .evaluate((node) => {
                    const row = node.parentElement ?? node;

                    return { x: row.getBoundingClientRect().x, color: getComputedStyle(row).backgroundColor };
                });

            if (editionTerm === null || creditTerm === null || creditValue === null) {
                throw new Error('the rows are not drawn');
            }

            expect(fill.color).not.toBe('rgba(0, 0, 0, 0)');
            expect(Math.abs(creditTerm.x - editionTerm.x)).toBeLessThanOrEqual(1);
            expect(Math.abs(creditTerm.x - fill.x - reach)).toBeLessThanOrEqual(1);
            expect(Math.abs(creditValue.x - creditTerm.x - valueStart)).toBeLessThanOrEqual(1);
        });
    }

    for (const width of [390, 1280]) {
        test(`at ${String(width)}, a placeholder is about as tall as the card that replaces it`, async ({ page }) => {
            await page.setViewportSize({ width, height: 800 });
            await signInWithTicket(page);
            await mockRecipeApi(page);
            const held = Promise.withResolvers<typeof SOURCES>();
            await page.route('**/api/v1/foods/sources', async (request) => {
                await request.fulfill({ json: await held.promise });
            });
            await page.goto(route('/legal/sources'));

            // The placeholders are hidden from assistive technology, so they are read beside the caption.
            const caption = page.getByRole('main').getByRole('status').filter({ hasText: 'Loading data sources' });
            await expect(caption).toBeVisible();
            const placeholders = await caption.evaluate((node) =>
                [...(node.nextElementSibling?.children ?? [])].map((card) => card.getBoundingClientRect().height),
            );
            expect(placeholders).toHaveLength(3);

            held.resolve(SOURCES);
            const card = cardOf(page, USDA_PUBLISHER);
            await expect(card).toBeVisible();
            await page.evaluate(() => document.fonts.ready);
            const height = await card.evaluate((node) => node.getBoundingClientRect().height);

            expect(Math.abs(height - (placeholders[0] ?? 0))).toBeLessThanOrEqual(24);
        });
    }
});
