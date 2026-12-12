import { expect, test, type Locator, type Page } from '@playwright/test';

import { signInWithTicket } from './utils/auth';
import { route } from './utils/basePath';
import { makeRecipeDetail, mockRecipeApi, readViewerAppId } from './utils/recipeApi';

/**
 * The cooking Undo snackbar over the step column (issue 643, plan 0015).
 *
 * Where cooking draws two panes the bar sits centred over the step column's foot, at most 27.5rem wide and inside a
 * 1rem gutter each side, never over the ingredients pane. Where one pane draws it sits as on any page that states no
 * column: centred on the viewport. The component tests stub every rectangle, so only a browser can see that the foot is
 * the drawn column, that the CSS hides the slot under the band, and that the 1rem gutter matches the host's padding.
 *
 * A cook's large text on the web is the browser's own default font size, which moves `rem` and the `em` in a media
 * query; the cases that need it set it through Chromium's DevTools protocol and run on Chromium only. The first of
 * them proves the mechanism moves the two-pane query. Selectors are role and label only; no `waitForTimeout`.
 */

const ROAST_ID = 'c0000000-0000-4000-8000-0000000000b1';

/** Step 2 carries a 20 min length, so it offers "Time 20 min". */
const ROAST_STEPS = ['Heat the oil in a roasting tin.', 'Roast the chicken in the tin.', 'Carve and serve.'].map(
    (instruction, index) => ({ stepNumber: index + 1, instruction, ...(index === 1 ? { timerSeconds: 1200 } : {}) }),
);

/** The ingredients slot's width at the default text size (`INGREDIENTS_COLUMN`). */
const SLOT_PX = 300;

test.skip(({ browserName }) => browserName !== 'chromium', 'The browser font size is set through Chromium’s CDP.');

/** Sets the browser's default (standard) font size, before any navigation. */
async function setBrowserFontSize(page: Page, px: number): Promise<void> {
    const session = await page.context().newCDPSession(page);

    await session.send('Page.setFontSizes', { fontSizes: { standard: px } });
}

async function seed(page: Page): Promise<void> {
    await page.route('**/_vercel/insights/**', (request) =>
        request.fulfill({ status: 200, contentType: 'text/javascript', body: '' }),
    );
    await page.route('**/health', (request) =>
        request.fulfill({ status: 200, contentType: 'application/json', body: '{"status":"ok"}' }),
    );
    await signInWithTicket(page);
    const viewerId = await readViewerAppId(page);

    await mockRecipeApi(page, {
        viewerId,
        recipes: [makeRecipeDetail({ id: ROAST_ID, ownerId: viewerId, title: 'Roast', steps: ROAST_STEPS })],
    });
}

const undoButton = (page: Page): Locator => page.getByRole('button', { name: 'Undo' });
/** The bar itself: the Undo's parent. */
const bar = (page: Page): Locator => undoButton(page).locator('..');
const feet = (page: Page): Locator => page.getByRole('navigation');

/** Opens step 2, starts its timer and cancels it, so the Undo bar shows; focus holds it so its timer is paused. */
async function showUndoBar(page: Page): Promise<void> {
    await page.goto(route(`/recipes/${ROAST_ID}/cook`));
    await page.getByRole('button', { name: 'Next step, step 2' }).click();
    await page.getByRole('button', { name: 'Time 20 min' }).click();
    await page.getByRole('button', { name: /^Cancel / }).click();
    await expect(undoButton(page)).toBeVisible();
    // Focus inside the bar pauses its timer (SC 2.2.1), so it cannot time out between the measurements.
    await undoButton(page).focus();
}

async function box(locator: Locator): Promise<{ x: number; width: number; centre: number; right: number }> {
    const rect = await locator.boundingBox();

    if (rect === null) {
        throw new Error('The element has no box.');
    }

    return { x: rect.x, width: rect.width, centre: rect.x + rect.width / 2, right: rect.x + rect.width };
}

/** The bar is centred on the foot and as wide as `min(27.5rem, foot - 2rem)`, within 1 px. */
async function expectOverStepColumn(page: Page, remPx: number): Promise<void> {
    const foot = await box(feet(page));
    const snack = await box(bar(page));

    expect(snack.centre).toBeCloseTo(foot.centre, 0);
    expect(Math.abs(snack.width - Math.min(27.5 * remPx, foot.width - 2 * remPx))).toBeLessThanOrEqual(1);
}

test.use({ viewport: { width: 1280, height: 800 } });

test('the browser default font size moves the two-pane query (the setup the other rows rely on)', async ({ page }) => {
    await setBrowserFontSize(page, 20);
    await seed(page);
    const query = (): Promise<boolean> => page.evaluate(() => matchMedia('(min-width: 50em)').matches);

    await page.setViewportSize({ width: 900, height: 800 });
    expect(await query()).toBe(false);
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).fontSize)).toBe('20px');

    await page.setViewportSize({ width: 1280, height: 800 });
    expect(await query()).toBe(true);
});

for (const width of [1280, 1024] as const) {
    test(`the bar sits over the step column at ${String(width)}, clear of the ingredients pane`, async ({ page }) => {
        await page.setViewportSize({ width, height: 800 });
        await seed(page);
        await showUndoBar(page);

        await expectOverStepColumn(page, 16);
        // At 1024 main's 576 px bar would reach into the pane; at 1280 it already clears it.
        expect((await box(bar(page))).x).toBeGreaterThanOrEqual(SLOT_PX);
    });
}

test('at a 20 px browser default and 1280 two panes draw, and the bar is min(27.5rem, foot - 2rem) wide', async ({
    page,
}) => {
    await setBrowserFontSize(page, 20);
    await seed(page);
    await showUndoBar(page);

    await expectOverStepColumn(page, 20);
});

test('at a 20 px browser default and 900 one pane draws, and the bar is centred on the viewport', async ({ page }) => {
    await setBrowserFontSize(page, 20);
    await page.setViewportSize({ width: 900, height: 800 });
    await seed(page);
    await showUndoBar(page);

    expect((await box(bar(page))).centre).toBeCloseTo(450, 0);
});

test('the bar follows the layout when the window crosses the band and back', async ({ page }) => {
    await seed(page);
    await showUndoBar(page);

    for (const [width, over] of [
        [900, 'column'],
        [700, 'viewport'],
        [1280, 'column'],
    ] as const) {
        await page.setViewportSize({ width, height: 800 });

        await expect
            .poll(async () => {
                const snack = await box(bar(page));
                const reference = over === 'column' ? await box(feet(page)) : { centre: width / 2 };

                return Math.abs(snack.centre - reference.centre) <= 1;
            })
            .toBe(true);
    }
});
