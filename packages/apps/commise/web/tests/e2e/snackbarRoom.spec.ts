import { FAB_RESERVED_BOTTOM_PX } from '@commise/ui/create-fab-policy';
import { FOCUS_RING_OFFSET_PX, FOCUS_RING_WIDTH_PX } from '@commise/ui/focus-ring';
import { expect, test, type Locator, type Page } from '@playwright/test';

import { signInWithTicket } from './utils/auth';
import { route } from './utils/basePath';
import { makeCollection, makeRecipeDetail, makeRecipeVersion, mockRecipeApi, readViewerAppId } from './utils/recipeApi';

/**
 * The page makes room for the snackbar (issue 642).
 * A control that holds focus sits, ring and all, the designer's 12 px gap above the bar. The component tests stub every
 * rectangle, so only a browser can see the geometry.
 *
 * "200% text" is the browser's own default font size set to 32 px, which moves `rem` and the `em` in a media query. It
 * is set through the DevTools protocol, so those rows run on Chromium only. Selectors are role and label only; no
 * `waitForTimeout`.
 */

/** The ring's outer extent, then the house gap. */
const GAP_ABOVE_BAR = FOCUS_RING_WIDTH_PX + FOCUS_RING_OFFSET_PX + 8;

const ROAST_ID = 'c0000000-0000-4000-8000-0000000000b1';
const SOUP_ID = 'c0000000-0000-4000-8000-0000000000b2';
const LONG_ID = 'c0000000-0000-4000-8000-0000000000b3';
const LONG_TITLE = 'A very long slow braise of shoulder with fennel, white beans, preserved lemon and many herbs';
const LAST_LINE = 'Carve the chicken and serve it with the pan juices.';
const ROAST_STEPS = ['Heat the oil in a roasting tin.', 'Roast the chicken in the tin.', LAST_LINE].map(
    (instruction, index) => ({ stepNumber: index + 1, instruction, ...(index === 1 ? { timerSeconds: 1200 } : {}) }),
);

test.use({ viewport: { width: 375, height: 667 }, contextOptions: { reducedMotion: 'reduce' } });

async function setBrowserFontSize(page: Page, px: number): Promise<void> {
    const session = await page.context().newCDPSession(page);

    await session.send('Page.setFontSizes', { fontSizes: { standard: px } });
}

/** `extra` more recipes in the collection, for a page long enough to scroll. */
async function seed(page: Page, extra = 0, steps = ROAST_STEPS): Promise<void> {
    await signInWithTicket(page);
    const viewerId = await readViewerAppId(page);
    const recipe = (id: string, title: string) =>
        makeRecipeDetail({ id, ownerId: viewerId, title, steps, currentVersion: 2 });
    const more = Array.from({ length: extra }, (_unused, index) =>
        recipe(`c0000000-0000-4000-8000-0000000001${String(index).padStart(2, '0')}`, `Stew ${String(index + 1)}`),
    );

    await mockRecipeApi(page, {
        viewerId,
        recipeVersions: {
            [SOUP_ID]: [1, 2].map((versionNumber) => makeRecipeVersion({ recipeId: SOUP_ID, versionNumber })),
        },
        recipes: [recipe(ROAST_ID, 'Roast'), recipe(SOUP_ID, 'Soup'), recipe(LONG_ID, LONG_TITLE), ...more],
        collections: [
            makeCollection({
                id: 'col_dinners',
                ownerId: viewerId,
                name: 'Weeknight dinners',
                recipeIds: [ROAST_ID, SOUP_ID, LONG_ID, ...more.map(({ id }) => id)],
            }),
        ],
    });
}

const undoButton = (page: Page): Locator => page.getByRole('button', { name: 'Undo' });
/** The bar's visible box: the Undo's parent. */
const bar = (page: Page): Locator => undoButton(page).locator('..');

async function boxOf(locator: Locator): Promise<{ x: number; y: number; width: number; height: number }> {
    const rect = await locator.boundingBox();

    if (rect === null) {
        throw new Error('The element has no box.');
    }

    return rect;
}

/**
 * The lowest edge of what covers the control from above: its scrolling region's top (cooking's top bar stands above the
 * region), and every bar pinned at the top of the window, one stacked under another included; what reaches the
 * window's foot (a scrim, a side bar) is not a top bar. 0 where nothing covers it.
 */
const pinnedTop = (control: Locator): Promise<number> =>
    control.evaluate((node) => {
        const own = node.getBoundingClientRect();
        const pinned = [...node.ownerDocument.body.querySelectorAll('*')]
            .filter((other) => {
                const { position } = getComputedStyle(other);

                return !other.contains(node) && (position === 'fixed' || position === 'sticky');
            })
            .map((other) => other.getBoundingClientRect())
            .filter((box) => box.height > 0 && box.bottom < window.innerHeight - 1)
            .filter((box) => box.left < own.right && box.right > own.left)
            .sort((a, b) => a.top - b.top);
        const region = node.closest('[data-snackbar-region]')?.getBoundingClientRect().top ?? 0;

        return pinned.reduce((edge, box) => (box.top <= edge + 1 ? Math.max(edge, box.bottom) : edge), region);
    });

/** The control and its ring are below the pinned top bar, and they and the house gap are above the snackbar. */
async function expectClearOfBar(control: Locator, page: Page): Promise<void> {
    await expect
        .poll(async () => {
            const target = await boxOf(control);
            const underBar = target.y + target.height + GAP_ABOVE_BAR - (await boxOf(bar(page))).y;
            const underTop = (await pinnedTop(control)) - (target.y - FOCUS_RING_WIDTH_PX - FOCUS_RING_OFFSET_PX);

            return Math.max(underBar, underTop);
        })
        .toBeLessThanOrEqual(1);
}

const scrollY = (page: Page): Promise<number> => page.evaluate(() => window.scrollY);

/** The computed foot scroll padding of the document. */
const footPadding = (page: Page): Promise<string> =>
    page.evaluate(() => getComputedStyle(document.documentElement).scrollPaddingBottom);

const scrollToEnd = (page: Page): Promise<void> =>
    page.evaluate(() => {
        window.scrollTo(0, document.documentElement.scrollHeight);
    });

const snackbarRoom = (page: Page): Promise<string> =>
    page.evaluate(() => document.documentElement.style.getPropertyValue('--snackbar-room'));

/** Makes the window as tall as puts the bar's top across the middle of the control. */
async function halfCover(page: Page, control: Locator): Promise<void> {
    const target = await boxOf(control);
    const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
    const top = (await boxOf(bar(page))).y;

    await page.setViewportSize({ width, height: Math.round(target.y + target.height / 2 + height - top) });
}

/** Presses Tab until the control has focus, as a cook's keyboard reaches it. */
async function tabTo(page: Page, control: Locator): Promise<void> {
    for (
        let press = 0;
        press < 12 && !(await control.evaluate((node) => node === document.activeElement));
        press += 1
    ) {
        await page.keyboard.press('Tab');
    }

    await expect(control).toBeFocused();
}

/** The bar's top edge crosses the control. */
async function expectHalfCovered(control: Locator, page: Page): Promise<void> {
    const target = await boxOf(control);
    const top = (await boxOf(bar(page))).y;

    expect(target.y).toBeLessThan(top);
    expect(target.y + target.height).toBeGreaterThan(top);
}

/** Removes a recipe from the collection, which raises the Undo bar; the pointer over it pauses its timer. */
async function remove(page: Page, title: string): Promise<void> {
    await page.getByRole('button', { name: `More actions for ${title}` }).click();
    await page.getByRole('menuitem', { name: 'Remove from collection' }).click();
    await expect(undoButton(page)).toBeVisible();
    await bar(page).hover();
}

async function openCollection(page: Page): Promise<void> {
    await page.goto(route('/collections/col_dinners'));
    await expect(page.getByRole('heading', { level: 1, name: 'Weeknight dinners' })).toBeVisible();
}

/** Opens step 2 and starts its timer, by keyboard: at 200% text the page's own chrome can cover a control. */
async function startTimer(page: Page): Promise<void> {
    await page.goto(route(`/recipes/${ROAST_ID}/cook`));
    const time = page.getByRole('button', { name: 'Time 20 min' });

    // A key press before hydration is lost, and Next step is not idempotent: press only while still on step 1.
    await expect(async () => {
        if (!(await time.isVisible())) {
            await page.getByRole('button', { name: 'Next step, step 2' }).press('Enter');
        }

        await expect(time).toBeVisible({ timeout: 1000 });
    }).toPass();
    await time.press('Enter');
}

test('P0: at a 32 px browser default the 50em query is false at 1024 and true at 1700', async ({ page }) => {
    await setBrowserFontSize(page, 32);
    await seed(page);
    const query = (): Promise<boolean> => page.evaluate(() => matchMedia('(min-width: 50em)').matches);

    await page.setViewportSize({ width: 1024, height: 800 });
    expect(await query()).toBe(false);
    await page.setViewportSize({ width: 1700, height: 900 });
    expect(await query()).toBe(true);
});

for (const [name, size] of [
    ['default text', { width: 375, height: 667 }],
    ['a sideways phone', { width: 844, height: 390 }],
] as const) {
    test(`cooking, ${name}: after Cancel the focused offer is clear of the bar`, async ({ page }) => {
        await page.setViewportSize(size);
        await seed(page);
        await startTimer(page);
        await page.getByRole('button', { name: /^Cancel / }).press('Enter');
        const offer = page.getByRole('button', { name: 'Time 20 min' });

        await expect(undoButton(page)).toBeVisible();
        await expect(offer).toBeFocused();
        await expectClearOfBar(offer, page);
    });

    test(`cooking, ${name}: Done after Cancel keeps the focused title clear of the bar`, async ({ page }) => {
        await page.setViewportSize(size);
        await seed(page);
        await startTimer(page);
        await page.getByRole('button', { name: 'Next step, step 3' }).press('Enter');
        await page.getByRole('button', { name: 'Finish' }).press('Enter');
        const title = page.getByRole('heading', { name: /steps done/u });

        await expect(title).toBeVisible();
        await page.getByRole('button', { name: /^Cancel / }).press('Enter');
        await expect(undoButton(page)).toBeVisible();
        await expect(title).toBeFocused();
        await expectClearOfBar(title, page);
    });
}

test('P2: with the bar showing, Tab to a covered control reveals it', async ({ page }) => {
    await setBrowserFontSize(page, 32);
    await seed(page);
    await openCollection(page);
    await remove(page, 'Roast');
    const last = page.getByRole('button', { name: `More actions for ${LONG_TITLE}` });

    // Tab from the control before it, so the browser moves focus.
    await page.getByRole('button', { name: 'More actions for Soup' }).focus();
    await tabTo(page, last);
    await expectClearOfBar(last, page);
    // A pushed page: the top edge the row checks is the pinned Back bar, not the window's.
    expect(await pinnedTop(last)).toBeGreaterThan(0);
});

test('P6: a short page whose last line the bar covers gets room, without moving', async ({ page }) => {
    await setBrowserFontSize(page, 32);
    await page.setViewportSize({ width: 375, height: 200 });
    await seed(page);
    await openCollection(page);
    const last = page.getByRole('link', { name: LONG_TITLE, exact: true });
    await expect(last).toBeVisible();
    // The window as tall as the page, so nothing overflows and only the covered content can ask for room. The bar is
    // the visibility one, which leaves the list as long as it was.
    const height = (): Promise<number> => page.evaluate(() => document.documentElement.scrollHeight);
    // A window 200 px tall lays the page out shorter than a tall one does, so measure again once it is tall.
    await page.setViewportSize({ width: 375, height: await height() });
    await page.setViewportSize({ width: 375, height: await height() });
    expect(await height()).toBeLessThanOrEqual(page.viewportSize()?.height ?? 0);

    await page.getByRole('button', { name: 'More actions for Weeknight dinners' }).click();
    await page.getByRole('menuitem', { name: /^Make (private|public)$/u }).click();
    await expect(undoButton(page)).toBeVisible();
    await bar(page).hover();
    const barTop = (await boxOf(bar(page))).y;
    const covered = await boxOf(last);
    expect(covered.y + covered.height).toBeGreaterThan(barTop);
    // The focused control, if any, is clear, so the room cannot come from it.
    const focusedBottom = await page.evaluate(() =>
        document.activeElement === document.body ? 0 : (document.activeElement?.getBoundingClientRect().bottom ?? 0),
    );
    expect(focusedBottom + GAP_ABOVE_BAR).toBeLessThanOrEqual(barTop + 1);
    const before = await scrollY(page);

    await scrollToEnd(page);
    await expectClearOfBar(last, page);
    expect(before).toBe(0);
});

test('P7: the editor’s last field, reached with the bar showing, stays clear', async ({ page }) => {
    await setBrowserFontSize(page, 32);
    await seed(page);
    await openCollection(page);
    await remove(page, 'Roast');
    // The host is above every page, so the bar follows the cook into the editor. The pointer keeps it.
    await page.getByRole('link', { name: 'Recipes', exact: true }).press('Enter');
    await page.getByRole('button', { name: 'New recipe' }).first().press('Enter');
    await expect(page).toHaveURL(/\/recipes\/new/u);
    await bar(page).hover();
    const field = page.getByRole('textbox').last();

    await field.focus();
    await expectClearOfBar(field, page);
});

test('P7: at the end of the editor, the action bar is clear of the snackbar', async ({ page }) => {
    await seed(page);
    await openCollection(page);
    await remove(page, 'Roast');
    await page.getByRole('link', { name: 'Recipes', exact: true }).press('Enter');
    await page.getByRole('button', { name: 'New recipe' }).first().press('Enter');
    await expect(page).toHaveURL(/\/recipes\/new/u);
    await bar(page).hover();
    const publish = page.getByRole('button', { name: 'Publish', exact: true });
    await expect(publish).toBeVisible();
    await scrollToEnd(page);

    // What makes the row mean something: a pinned bar, a page that overflows, room, and the scroll at its end.
    await expect(undoButton(page)).toBeVisible();
    const pinned = await publish.evaluate((node) => {
        const wrapper = node.closest('[role="group"]')?.parentElement;

        return wrapper === null || wrapper === undefined ? '' : getComputedStyle(wrapper).position;
    });
    expect(pinned).toBe('sticky');
    await expect.poll(async () => Number.parseFloat(await snackbarRoom(page))).toBeGreaterThan(0);
    await scrollToEnd(page);
    const end = await page.evaluate(() => ({
        left: document.documentElement.scrollHeight - window.innerHeight - window.scrollY,
        overflow: document.documentElement.scrollHeight - window.innerHeight,
    }));
    expect(end.overflow).toBeGreaterThan(0);
    expect(end.left).toBeLessThanOrEqual(1);

    // The pinned bar stands under the snackbar, and the last content above it.
    const drawn = await boxOf(bar(page));
    expect((await boxOf(publish)).y).toBeGreaterThanOrEqual(drawn.y + drawn.height - 1);
    const last = await boxOf(page.getByRole('region', { name: 'Photos & publish' }));
    expect(last.y + last.height).toBeLessThanOrEqual(drawn.y + 1);
});

test('P7: after a version is restored, the row’s menu stays clear of the Undo bar', async ({ page }) => {
    await setBrowserFontSize(page, 32);
    await seed(page);
    await page.goto(route(`/recipes/${SOUP_ID}/versions`));
    const menu = page.getByRole('button', { name: 'More actions for version 1' });

    await menu.press('Enter');
    await page.getByRole('menuitem', { name: 'Restore this version' }).press('Enter');
    await expect(undoButton(page)).toBeVisible();
    await bar(page).hover();
    await menu.focus();
    await expectClearOfBar(menu, page);
    expect(await pinnedTop(menu)).toBeGreaterThan(0);
});

for (const size of [
    { width: 1280, height: 800 },
    { width: 390, height: 844 },
] as const) {
    test(`P8: at default text a page that ends above the bar does not move (${String(size.width)})`, async ({
        page,
    }) => {
        await page.setViewportSize(size);
        await seed(page);
        await openCollection(page);
        const read = () =>
            page.evaluate(() => ({
                width: document.documentElement.clientWidth,
                mainWidth: document.querySelector('main')?.getBoundingClientRect().width,
                y: window.scrollY,
            }));
        const before = await read();

        await remove(page, LONG_TITLE);
        await expect.poll(() => snackbarRoom(page)).toBe('0px');
        const after = await read();

        expect({ width: after.width, y: after.y }).toStrictEqual({ width: before.width, y: before.y });
        expect(after.mainWidth).toBe(before.mainWidth);
        const main = await boxOf(page.getByRole('main'));
        const drawn = await boxOf(bar(page));

        expect(drawn.x + drawn.width / 2).toBeCloseTo(main.x + main.width / 2, 0);
    });
}

for (const [name, size, font] of [
    ['a phone at default text', { width: 390, height: 844 }, 16],
    ['a wide window at 200% text', { width: 1700, height: 900 }, 32],
] as const) {
    test(`AE20: on ${name} the bars stay where they are when the content scrolls`, async ({ page }) => {
        await setBrowserFontSize(page, font);
        await page.setViewportSize(size);
        // A first step long enough that the cooking region has something to scroll.
        const long = 'Stir the pot and taste it, then stir it again. '.repeat(40);
        await seed(page, 6, [{ stepNumber: 1, instruction: long }, ...ROAST_STEPS.slice(1)]);
        await openCollection(page);
        const navigation = page.getByRole('navigation').first();
        const bars = await boxOf(navigation);

        await scrollToEnd(page);
        await expect.poll(() => scrollY(page)).toBeGreaterThan(0);
        expect(await boxOf(navigation)).toStrictEqual(bars);

        await page.goto(route(`/recipes/${ROAST_ID}/cook`));
        // The page's own boxes settle once the step is drawn.
        await expect(page.getByText(/^Stir the pot/u).first()).toBeVisible();
        const next = page.getByRole('navigation').getByRole('button', { name: /^Next step/u });
        const foot = await boxOf(next);

        const scrolled = await next.evaluate((node) => {
            const region = node.ownerDocument.querySelector('[data-snackbar-region]');
            region?.scrollTo(0, region.scrollHeight);
            window.scrollTo(0, node.ownerDocument.documentElement.scrollHeight);

            return region?.scrollTop ?? 0;
        });
        expect(scrolled).toBeGreaterThan(0);
        expect(await boxOf(next)).toStrictEqual(foot);
    });
}

test('P9: the foot scroll padding is a length, the tab bar’s reserve plus the bar’s block', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await seed(page);
    // A page with the create button reserves the tab bar's height, then the button above it.
    await page.goto(route('/collections'));
    await expect(page.getByRole('link', { name: 'Weeknight dinners' })).toBeVisible();
    await expect.poll(() => footPadding(page)).toBe(`${String(64 + FAB_RESERVED_BOTTOM_PX)}px`);

    // A page where nothing floats reserves the tab bar and the focus ring alone.
    await openCollection(page);
    const reserve = await footPadding(page);

    expect(reserve).toBe('68px');
    await remove(page, 'Roast');
    const { height } = await boxOf(bar(page));

    // The bar, the 16 px gap under it and the clearance above it.
    await expect
        .poll(async () => Number.parseFloat(await footPadding(page)))
        .toBeCloseTo(Number.parseFloat(reserve) + height + 16 + GAP_ABOVE_BAR, 0);
});

test('P10: a taller bar, a resize and the bar leaving never cover or move a clear control', async ({ page }) => {
    await seed(page, 6);
    await openCollection(page);
    await remove(page, 'Roast');
    const clear = page.getByRole('button', { name: 'More actions for Soup' });

    await clear.focus();
    await expectClearOfBar(clear, page);
    await expect(clear).toBeFocused();
    const { height, y } = await boxOf(bar(page));
    const soup = await boxOf(clear);
    // A shorter window, so the control stands just above the bar: a taller bar then covers it.
    const short = Math.floor(667 - (y - (soup.y + soup.height + GAP_ABOVE_BAR)));
    await page.setViewportSize({ width: 375, height: short });
    await expectClearOfBar(clear, page);

    // Narrower, the message wraps and the bar grows, with focus left where it is.
    await page.setViewportSize({ width: 320, height: short });
    await expect.poll(async () => (await boxOf(bar(page))).height).toBeGreaterThan(height);
    await expect(clear).toBeFocused();
    await expectClearOfBar(clear, page);

    // Sideways, and still under 600 px: past it the focused button loses focus (issue 765), so AE10 stops short.
    await page.setViewportSize({ width: 568, height: 320 });
    await expect(clear).toBeFocused();
    await expectClearOfBar(clear, page);
    await page.setViewportSize({ width: 375, height: 667 });

    // The bar that leaves is one whose end changes no data: a removal's send would reflow the list under the measure.
    await page.getByRole('button', { name: 'More actions for Weeknight dinners' }).click();
    await page.getByRole('menuitem', { name: /^Make (private|public)$/u }).click();
    await expect(undoButton(page)).toBeVisible();
    await bar(page).hover();
    await clear.focus();
    await scrollToEnd(page);
    const top = (await boxOf(clear)).y;

    await page.mouse.move(0, 0);
    await expect(undoButton(page)).toHaveCount(0, { timeout: 15_000 });
    expect((await boxOf(clear)).y).toBeCloseTo(top, 0);
    // The room is given back once a scroll shows none of it.
    await page.evaluate(() => {
        window.scrollTo(0, 0);
    });
    await expect.poll(() => snackbarRoom(page)).toBe('0px');
});

test('P11: a control the cook scrolled under the bar is not pulled back when the bar grows', async ({ page }) => {
    await setBrowserFontSize(page, 32);
    await seed(page);
    await openCollection(page);
    await remove(page, 'Roast');
    const control = page.getByRole('button', { name: `More actions for ${LONG_TITLE}` });

    await control.focus();
    await expectClearOfBar(control, page);
    const gap = (await boxOf(bar(page))).y - (await boxOf(control)).y;

    await page.mouse.move(10, 100);
    await page.mouse.wheel(0, -gap);
    await expect.poll(async () => (await boxOf(control)).y).toBeGreaterThanOrEqual((await boxOf(bar(page))).y - 1);

    const under = async (): Promise<void> => {
        const { y, height } = await boxOf(control);
        expect(y + height).toBeGreaterThan((await boxOf(bar(page))).y);
    };

    await under();
    const { height } = await boxOf(bar(page));

    // Narrower, the message wraps to more lines.
    await page.setViewportSize({ width: 320, height: 667 });
    await expect.poll(async () => (await boxOf(bar(page))).height).toBeGreaterThan(height);
    // Still under the bar: nothing pulled it back. The browser may anchor the reflow, so `scrollY` itself can move.
    await under();
});

test('P12: a press on a half-covered control acts without scrolling; Tab to it reveals it', async ({ page }) => {
    await seed(page);
    await openCollection(page);
    await remove(page, 'Roast');
    const control = page.getByRole('button', { name: `More actions for ${LONG_TITLE}` });

    await halfCover(page, control);
    await expectHalfCovered(control, page);
    const covered = await boxOf(control);
    const before = await scrollY(page);

    await page.mouse.move(covered.x + covered.width / 2, covered.y + 4);
    await page.mouse.down();
    await page.mouse.up();
    await expect(page.getByRole('menuitem', { name: 'Remove from collection' })).toBeVisible();
    expect(await scrollY(page)).toBe(before);

    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'More actions for Soup' }).focus();
    await tabTo(page, control);
    await expectClearOfBar(control, page);
});

test('cooking, a wide window at 200% text: Tab to Next with the bar showing does not move the page', async ({
    page,
}) => {
    await setBrowserFontSize(page, 32);
    await page.setViewportSize({ width: 1700, height: 900 });
    // A long step 2, so the region has to scroll.
    const long = 'Stir the pot and taste it, then stir it again. '.repeat(40);
    await seed(
        page,
        0,
        ROAST_STEPS.map((step, index) => (index === 1 ? { ...step, instruction: long } : step)),
    );
    await startTimer(page);
    await page.getByRole('button', { name: /^Cancel / }).press('Enter');
    await expect(undoButton(page)).toBeVisible();
    await bar(page).hover();
    const foot = page.getByRole('navigation');
    const next = foot.getByRole('button', { name: /^Next step/u });

    await foot.getByRole('button', { name: /^Back to step/u }).focus();
    const before = await boxOf(next);
    await page.keyboard.press('Tab');

    await expect(next).toBeFocused();
    expect(await scrollY(page)).toBe(0);
    expect(await boxOf(next)).toStrictEqual(before);
});
