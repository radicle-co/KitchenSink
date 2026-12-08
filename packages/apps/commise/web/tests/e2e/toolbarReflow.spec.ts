import { expect, test, type Locator, type Page } from '@playwright/test';

import { PSEUDO_LOCALE, pseudoString } from '@commise/i18n';

import { signInWithTicket } from './utils/auth';
import { BASE_PATH, route } from './utils/basePath';
import { makeCollection, makeRecipeDetail, mockRecipeApi, readViewerAppId } from './utils/recipeApi';
import { mockSettingsApi } from './utils/settingsApi';
import { applyTextScale } from './utils/textScale';

/**
 * #588: at 200 percent text the My recipes and Collections toolbars reflow instead of scrolling sideways (WCAG 1.4.10).
 * The route switch (My recipes / Collections) stacks its two links when their longest words no longer fit, the icon
 * view switch goes to the END of its own line, and at default text nothing moves.
 *
 * Geometry is read in a real browser (`locator.evaluate`, `page.evaluate`); jsdom has no layout. Those reads are the
 * one measured exception to the role-and-label selector rule (as in #558): a track and a bar have no role. "200
 * percent" is the root font size, which the theme's rem lengths follow (`utils/textScale.ts`). The recipe API and the
 * settings are mocked at the network edge. Chromium only: Safari and Firefox are not proven by this spec.
 *
 * T5 (default text) pins the fixture count, because the My recipes bar sits within a few px of a wrap at 390 and the
 * digits of the count decide it. {@link COUNT} was measured on main: the spec asserts the wrap margin of each phone
 * width as a precondition (the outer row's column gap, not the group's), so a font change fails as "fixture sits N px
 * from the wrap" and not as a layout regression.
 */

const ID = (n: number): string => `ec000000-0000-4000-8000-00000000${String(n).padStart(4, '0')}`;

/** The seeded recipe count of the T5 fixture (named, not read from the seed at run time). */
const COUNT = 123;

/** How far from a wrap every T5 width must sit, either way (qse's rule, decisions/toolbarReflow588-qse.md). */
const MARGIN_PX = 8;

/**
 * The T5 widths. With a two-digit count (12) the My recipes row sits 2 px from a wrap at 390 (count 70 + the row's
 * 12 px gap + the controls 278 = 360 against 358), which a font raster difference flips, so {@link COUNT} is the
 * three-digit 123: its wider count wraps 390 by a margin over {@link MARGIN_PX} on main and with the fix (qse's rule
 * 2). 320 wraps by about 72 px more and 1024 is one row. The fixture is a paid cook, so the 50-recipe cap does not
 * apply. A real cook with a two-digit count at 390 still sits 2 px from a wrap on main; that is a product follow-up,
 * not this PR.
 */
const DEFAULT_WIDTHS = [320, 390, 1024] as const;

const PHONE_WIDTHS = [320, 390] as const;

/** One recipe, owned by the viewer. */
function recipesOf(viewerId: string, count: number): ReturnType<typeof makeRecipeDetail>[] {
    return Array.from({ length: count }, (_, index) =>
        makeRecipeDetail({
            id: ID(5880 + index),
            ownerId: viewerId,
            title: `Toolbar recipe ${String(index + 1)}`,
            status: 'published',
            visibility: 'private',
        }),
    );
}

const COLLECTION_ID = 'col_toolbar';

async function arrange(page: Page, width: number, count: number): Promise<void> {
    await page.setViewportSize({ width, height: 900 });
    await signInWithTicket(page);
    const viewerId = await readViewerAppId(page);
    const recipes = recipesOf(viewerId, count);

    await mockRecipeApi(page, {
        viewerId,
        paidFeatures: 'granted',
        recipes,
        collections: [
            makeCollection({
                id: COLLECTION_ID,
                ownerId: viewerId,
                name: 'Toolbar',
                recipeIds: recipes.map((recipe) => recipe.id),
            }),
        ],
    });
    // Registered last, so it answers before the recipe mock's own catch-all.
    await mockSettingsApi(page, { recipeViewMode: 'list' });
}

/** One toolbar row's boxes, read in the page: the row, its count, its sort (when it has one) and the view switch. */
interface Bar {
    readonly row: Box;
    readonly count: Box;
    readonly sort?: Box;
    readonly switch: Box;
    /** The bar's own column gap (between the count and the controls). */
    readonly rowGap: number;
    /** The gap inside the controls group (between the sort and the switch). */
    readonly groupGap: number;
}

interface Box {
    readonly left: number;
    readonly right: number;
    readonly top: number;
    readonly bottom: number;
    /** A box wider than its own client width is cut. */
    readonly cut: boolean;
}

/** Read the result bar around the view switch: the bar is the nearest ancestor that also holds the count. */
async function readBar(page: Page): Promise<Bar> {
    return page.getByRole('radiogroup', { name: 'View' }).evaluate((switchEl) => {
        const boxOf = (element: Element): Box => {
            const rect = element.getBoundingClientRect();

            return {
                left: rect.left,
                right: rect.right,
                top: rect.top,
                bottom: rect.bottom,
                cut: element.scrollWidth > element.clientWidth + 1,
            };
        };

        const gapOf = (element: Element | null): number =>
            element === null ? 0 : Number.parseFloat(getComputedStyle(element).columnGap) || 0;

        let row = switchEl.parentElement;

        while (row !== null && row.querySelector('p') === null) {
            row = row.parentElement;
        }

        const count = row?.querySelector('p') ?? null;

        if (row === null || count === null) {
            throw new Error('the view switch has no result bar with a count around it');
        }

        const sort = row.querySelector('button[aria-haspopup]');

        return {
            row: boxOf(row),
            count: boxOf(count),
            ...(sort === null ? {} : { sort: boxOf(sort) }),
            switch: boxOf(switchEl),
            rowGap: gapOf(row),
            groupGap: gapOf(switchEl.parentElement),
        };
    });
}

/** The elements past the viewport's right edge, named, so a failure shows the toolbar and not the card row. */
async function overflowOf(page: Page): Promise<string> {
    return page.evaluate(() => {
        const edge = document.documentElement.clientWidth;
        const names: string[] = [];

        for (const element of document.querySelectorAll('main *')) {
            const rect = element.getBoundingClientRect();

            if (rect.right > edge + 0.5 && rect.width > 0) {
                names.push(
                    `${element.tagName.toLowerCase()}[${element.getAttribute('aria-label') ?? (element.getAttribute('class') ?? '').slice(0, 40)}] right=${String(Math.round(rect.right))}`,
                );
            }
        }

        return `scrollWidth=${String(document.documentElement.scrollWidth)} edge=${String(edge)} past: ${names.slice(0, 6).join(' | ')}`;
    });
}

async function expectNoSidewaysScroll(page: Page, what: string): Promise<void> {
    const scroll = await page.evaluate(() => document.documentElement.scrollWidth);
    const edge = await page.evaluate(() => document.documentElement.clientWidth);

    expect(scroll, `${what} scrolls sideways: ${await overflowOf(page)}`).toBeLessThanOrEqual(edge);
}

/** The route switch's track and its two links. */
function routeSwitch(page: Page): { readonly track: Locator; readonly mine: Locator; readonly collections: Locator } {
    const nav = page.getByRole('navigation', { name: 'Recipes' });

    return {
        track: nav.locator('> div'),
        mine: nav.getByRole('link', { name: 'My recipes' }),
        collections: nav.getByRole('link', { name: 'Collections' }),
    };
}

/**
 * How much of a control answers a tap at its horizontal centre: the 5 px overlay counts
 * (`recipeHomeResponsive.spec.ts`).
 */
async function tapBandOf(locator: Locator): Promise<number> {
    return locator.evaluate((control) => {
        const box = control.getBoundingClientRect();
        const x = box.left + box.width / 2;
        let band = 0;

        for (let y = Math.floor(box.top) - 12; y <= Math.ceil(box.bottom) + 12; y += 0.5) {
            const hit = document.elementFromPoint(x, y);

            if (hit !== null && (hit === control || control.contains(hit))) {
                band += 0.5;
            }
        }

        return Math.round(band);
    });
}

/** Whether the second box sits under the first (stacked) and not beside it. */
function stacked(first: Box, second: Box): boolean {
    return second.top >= first.bottom - 1;
}

/** Both links of the route switch, as boxes. */
async function routeBoxes(page: Page): Promise<{ readonly first: Box; readonly second: Box; readonly track: Box }> {
    const { track, mine, collections } = routeSwitch(page);
    const read = (locator: Locator): Promise<Box> =>
        locator.evaluate((element) => {
            const rect = element.getBoundingClientRect();

            return {
                left: rect.left,
                right: rect.right,
                top: rect.top,
                bottom: rect.bottom,
                cut: element.scrollWidth > element.clientWidth + 1,
            };
        });

    return { first: await read(mine), second: await read(collections), track: await read(track) };
}

const ROUTES = [
    { name: 'My recipes', path: '/recipes' },
    { name: 'Collections', path: '/collections' },
] as const;

test.describe('#588 the route switch at 200 percent text', () => {
    for (const width of PHONE_WIDTHS) {
        for (const place of ROUTES) {
            test(`${place.name} at ${String(width)} px: no sideways scroll, the two links stacked, whole, each tap at least 44 px`, async ({
                page,
            }) => {
                await arrange(page, width, COUNT);
                await page.goto(route(place.path));
                await expect(routeSwitch(page).mine).toBeVisible();
                await applyTextScale(page, 2);

                await expectNoSidewaysScroll(page, `${place.name} at ${String(width)} px`);

                const { first, second, track } = await routeBoxes(page);
                const { mine, collections } = routeSwitch(page);

                // The designer's ruling: stacked at 320 AND at 390 (the longest words do not fit side by side).
                expect(stacked(first, second), 'the two links stack').toBe(true);
                expect(first.left, 'stacked links start at the same edge').toBeCloseTo(second.left, 0);
                expect(first.cut || second.cut, 'no link label is clipped').toBe(false);
                expect(first.left).toBeGreaterThanOrEqual(track.left);
                expect(second.right).toBeLessThanOrEqual(track.right + 0.5);

                // Reading order and the current place survive the stack.
                await expect(place.name === 'My recipes' ? mine : collections).toHaveAttribute('aria-current', 'page');

                // Each stacked link TAPS at the 44 px floor, measured by hit-testing the overlay, not the 42 px box.
                expect(await tapBandOf(mine), 'My recipes target').toBeGreaterThanOrEqual(44);
                expect(await tapBandOf(collections), 'Collections target').toBeGreaterThanOrEqual(44);

                // A tap at each link's centre reaches that link.
                for (const link of [mine, collections]) {
                    const reached = await link.evaluate((element) => {
                        const rect = element.getBoundingClientRect();
                        const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);

                        return hit !== null && (hit === element || element.contains(hit));
                    });

                    expect(reached, 'a tap at the centre reaches the link').toBe(true);
                }

                // The designer's shape: a track rounded to half its min height (44 px at 200 percent), each
                // segment inside it with room.
                expect(await routeSwitch(page).track.evaluate((el) => getComputedStyle(el).borderTopLeftRadius)).toBe(
                    '44px',
                );
                expect(first.top - track.top, 'room above the first link').toBeGreaterThanOrEqual(4);
                expect(track.bottom - second.bottom, 'room below the second link').toBeGreaterThanOrEqual(4);
            });
        }
    }

    test('Tab moves between the stacked links in reading order and a modified click opens a new tab', async ({
        page,
    }) => {
        await arrange(page, 320, COUNT);
        await page.goto(route('/recipes'));
        const { mine, collections } = routeSwitch(page);

        await expect(mine).toBeVisible();
        await applyTextScale(page, 2);
        await mine.focus();
        await page.keyboard.press('Tab');
        await expect(collections).toBeFocused();

        const before = page.url();
        const opened = page.context().waitForEvent('page');

        await collections.click({ modifiers: ['ControlOrMeta'] });
        const popup = await opened;

        await popup.waitForURL(/\/collections/u);
        expect(page.url()).toBe(before);
        await popup.close();
    });

    for (const place of ROUTES) {
        for (const width of PHONE_WIDTHS) {
            test(`${place.name} at ${String(width)} px at default text: the two links sit side by side`, async ({
                page,
            }) => {
                await arrange(page, width, COUNT);
                await page.goto(route(place.path));
                await expect(routeSwitch(page).mine).toBeVisible();

                const { first, second } = await routeBoxes(page);

                expect(Math.abs(first.top - second.top), 'the same top').toBeLessThanOrEqual(1);
                expect(second.left, 'in order').toBeGreaterThan(first.left);
                // At the 44 px default height the half-height radius is a pill, so the one-line look is unchanged.
                expect(await routeSwitch(page).track.evaluate((el) => getComputedStyle(el).borderTopLeftRadius)).toBe(
                    '22px',
                );
            });
        }
    }

    for (const width of PHONE_WIDTHS) {
        for (const place of ROUTES) {
            test(`en-XA ${place.name} at ${String(width)} px and 200 percent: no sideways scroll (a no-overflow check, not the long-label boundary)`, async ({
                page,
            }) => {
                await arrange(page, width, COUNT);
                await page.goto(`${BASE_PATH}/${PSEUDO_LOCALE}${place.path}`);
                // The labels really are pseudo-localised before the geometry is read: the pseudo name is on the page.
                const nav = page.getByRole('navigation', { name: pseudoString('Recipes') });

                await expect(nav.getByRole('link', { name: pseudoString('My recipes') })).toBeVisible();
                await expect(nav.getByRole('link', { name: pseudoString('Collections') })).toBeVisible();
                await applyTextScale(page, 2);

                await expectNoSidewaysScroll(page, `en-XA ${place.name} at ${String(width)} px`);
            });
        }
    }
});

const BARS = [
    { name: 'RecipeListResults (My recipes)', path: '/recipes', hasSort: true },
    { name: 'CollectionMembers (a collection)', path: `/collections/${COLLECTION_ID}`, hasSort: false },
] as const;

test.describe('#588 the view switch at 200 percent text', () => {
    for (const width of PHONE_WIDTHS) {
        for (const bar of BARS) {
            test(`${bar.name} at ${String(width)} px: no sideways scroll, the switch at the END of its row, the neighbour whole`, async ({
                page,
            }) => {
                await arrange(page, width, COUNT);
                await page.goto(route(bar.path));
                await expect(page.getByRole('radiogroup', { name: 'View' })).toBeVisible();
                await applyTextScale(page, 2);

                await expectNoSidewaysScroll(page, `${bar.name} at ${String(width)} px`);

                const read = await readBar(page);

                expect(read.switch.right, 'the switch ends where its row ends').toBeCloseTo(read.row.right, 0);
                expect(Math.abs(read.switch.right - read.row.right)).toBeLessThanOrEqual(1);
                expect(read.count.bottom, 'the row wraps: the count is alone on line 1').toBeLessThanOrEqual(
                    read.switch.top + 1,
                );
                expect(Math.abs(read.count.left - read.row.left), 'the count starts its row').toBeLessThanOrEqual(1);
                expect(read.count.cut, 'the count is whole').toBe(false);
                expect(read.sort?.cut ?? false, 'the sort is whole').toBe(false);
                expect(read.switch.left).toBeGreaterThanOrEqual(read.row.left - 0.5);
            });
        }
    }
});

/**
 * T5 (R6, AE5): at 100 percent text each bar keeps main's arrangement. The phone widths are measured with
 * `locator.evaluate`; the wrap margin of each is asserted first so a font change names itself.
 */
test.describe('#588 default text keeps main’s arrangement', () => {
    for (const width of DEFAULT_WIDTHS) {
        test(`RecipeListResults at ${String(width)} px`, async ({ page }) => {
            await arrange(page, width, COUNT);
            await page.goto(route('/recipes'));
            await expect(page.getByRole('radiogroup', { name: 'View' })).toBeVisible();

            const bar = await readBar(page);
            const sort = bar.sort;

            expect(sort, 'the result bar has its sort').toBeDefined();

            if (sort === undefined) {
                return;
            }

            const rowWidth = bar.row.right - bar.row.left;
            const wanted = bar.count.right - bar.count.left + bar.rowGap + (bar.switch.right - sort.left);
            const margin = Math.abs(wanted - rowWidth);

            test.info().annotations.push({
                type: 'wrap margin',
                description: `${String(width)} px: ${String(Math.round((wanted - rowWidth) * 10) / 10)} px (positive wraps)`,
            });

            if (width !== 1024) {
                // The precondition: a phone width sits clear of the wrap, so a font change names itself.
                expect(
                    margin,
                    `fixture sits ${String(Math.round(margin))} px from the wrap at ${String(width)} px`,
                ).toBeGreaterThanOrEqual(MARGIN_PX);
            }

            if (width === 1024) {
                // One row: the controls share a centre line (the sort is shorter), and the switch ends the row.
                const centre = (box: Box): number => (box.top + box.bottom) / 2;

                expect(Math.abs(centre(bar.count) - centre(bar.switch))).toBeLessThanOrEqual(1);
                expect(Math.abs(centre(sort) - centre(bar.switch))).toBeLessThanOrEqual(1);
                expect(Math.abs(bar.switch.right - bar.row.right)).toBeLessThanOrEqual(1);
                expect(Math.abs(bar.count.left - bar.row.left), 'the count starts the row').toBeLessThanOrEqual(1);

                return;
            }

            // A phone: the count alone on line 1; the sort and the switch share line 2, the switch after the sort.
            expect(bar.count.bottom, 'the count is alone on line 1').toBeLessThanOrEqual(sort.top + 1);
            expect(
                Math.abs((sort.top + sort.bottom) / 2 - (bar.switch.top + bar.switch.bottom) / 2),
                'the sort and the switch share line 2',
            ).toBeLessThanOrEqual(1);
            expect(Math.abs(bar.switch.left - (sort.right + bar.groupGap))).toBeLessThanOrEqual(1);
        });
    }

    test('CollectionMembers at 1024 px: the count, and the switch at the end of the same row', async ({ page }) => {
        await arrange(page, 1024, COUNT);
        await page.goto(route(`/collections/${COLLECTION_ID}`));
        await expect(page.getByRole('radiogroup', { name: 'View' })).toBeVisible();

        const bar = await readBar(page);

        expect(
            Math.abs((bar.count.top + bar.count.bottom) / 2 - (bar.switch.top + bar.switch.bottom) / 2),
        ).toBeLessThanOrEqual(1);
        expect(Math.abs(bar.switch.right - bar.row.right)).toBeLessThanOrEqual(1);
        expect(Math.abs(bar.count.left - bar.row.left)).toBeLessThanOrEqual(1);
    });
});
