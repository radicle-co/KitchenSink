import { expect, test, type Locator, type Page } from '@playwright/test';

import { setBrowserFontSize } from './utils/browserFont';
import { signInWithTicket } from './utils/auth';
import { route } from './utils/basePath';
import { makeRecipeDetail, mockRecipeApi, readViewerAppId } from './utils/recipeApi';

/**
 * The timer section in a real browser (S6; AE10, AE20, AE21, AE45). Only a browser can see whether the focused Undo and
 * the end screen's title stay whole at 200% text, and whether the focus really moves. Selectors are role only.
 */

const RECIPE_ID = 'c0000000-0000-4000-8000-0000000000c2';

const STEPS = ['Roast the chicken for 20 min.', 'Carve and serve.'].map((instruction, index) => ({
    stepNumber: index + 1,
    instruction,
    ...(index === 0 ? { timerSeconds: 1200 } : {}),
}));

const FOUR_TIMERS = [1, 2, 3, 4].map((stepNumber) => ({
    stepNumber,
    instruction: 'Roast the chicken for 20 min.',
    timerSeconds: 1200,
}));

/** Opens step 1 and presses Start by keyboard: at 200% text the page's own chrome can cover a control. */
async function startOnStepOne(page: Page, steps = STEPS): Promise<void> {
    await signInWithTicket(page);
    const viewerId = await readViewerAppId(page);
    await mockRecipeApi(page, {
        viewerId,
        recipes: [makeRecipeDetail({ id: RECIPE_ID, ownerId: viewerId, title: 'Sunday dinner', steps })],
    });
    await page.goto(route(`/recipes/${RECIPE_ID}/cook`));

    // A key press before hydration is lost: press again until the bar shows.
    await expect(async () => {
        const start = page.getByRole('button', { name: 'Start 20 min' });

        if (await start.isVisible()) {
            await start.press('Enter');
        }

        await expect(closedBar(page)).toBeVisible({ timeout: 1000 });
    }).toPass();
}

const closedBar = (page: Page): Locator => page.getByRole('button', { name: /Open\.$/u });
const cancel = (page: Page): Locator => page.getByRole('button', { name: /^Cancel .* timer$/u });
const undo = (page: Page): Locator => page.getByRole('button', { name: /^Undo, .* timer$/u });
const endTitle = (page: Page): Locator => page.getByRole('heading', { name: /steps? done/u });

const press = async (control: Locator): Promise<void> => control.press('Enter');

/** To the last step and Finish, where the question asks about the running timer. */
async function finish(page: Page): Promise<void> {
    await press(page.getByRole('button', { name: 'Next step, step 2' }));
    await press(page.getByRole('button', { name: /^Finish/u }));
    await expect(page.getByText('1 timer still running')).toBeVisible();
}

/** The control is whole in the window, with room for its focus ring, and nothing covers its middle. */
async function expectWhole(control: Locator): Promise<void> {
    await expect(control).toBeInViewport({ ratio: 1 });
    const uncovered = await control.evaluate((element) => {
        const box = element.getBoundingClientRect();
        const ring = 4;
        const inside =
            box.left >= ring &&
            box.top >= ring &&
            box.right <= window.innerWidth - ring &&
            box.bottom <= window.innerHeight - ring;
        const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);

        return inside && hit !== null && element.contains(hit);
    });

    expect(uncovered).toBe(true);
}

/** Twelve steps with a timer on the first, to the end page with that timer kept. */
async function finishTwelve(page: Page): Promise<void> {
    const steps = Array.from({ length: 12 }, (_, n) => ({
        stepNumber: n + 1,
        instruction: n === 0 ? 'Roast the chicken for 20 min.' : 'Carve and serve.',
        ...(n === 0 ? { timerSeconds: 1200 } : {}),
    }));
    await startOnStepOne(page, steps);

    for (let step = 2; step <= 12; step += 1) {
        await press(page.getByRole('button', { name: `Next step, step ${String(step)}` }));
    }

    await press(page.getByRole('button', { name: /^Finish/u }));
    await press(page.getByRole('button', { name: /^Keep/u }));
}

test('AE10: on a 667 by 375 window the open row shows the whole name', async ({ page }) => {
    await page.setViewportSize({ width: 667, height: 375 });
    await startOnStepOne(page);

    await press(closedBar(page));

    const name = page.getByText('Roast the chicken', { exact: true });
    await expect(name).toBeVisible();
    expect(await name.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
});

for (const [row, size] of [
    ['AE20', { width: 375, height: 667 }],
    ['AE21', { width: 320, height: 568 }],
] as const) {
    test.describe(`${row}: ${String(size.width)} by ${String(size.height)} at 200% text`, () => {
        test.use({ viewport: size });

        test('after Cancel the focused Undo in the row is whole', async ({ page }) => {
            await setBrowserFontSize(page, 32);
            await startOnStepOne(page);
            await press(closedBar(page));

            await press(cancel(page));

            await expect(undo(page)).toBeFocused();
            await expectWhole(undo(page));
        });

        test('the end title is whole with a kept timer, closed and after it is cancelled', async ({ page }) => {
            await setBrowserFontSize(page, 32);
            await startOnStepOne(page);
            await finish(page);

            await press(page.getByRole('button', { name: /^Keep/u }));

            await expect(endTitle(page)).toBeFocused();
            await expectWhole(endTitle(page));

            await press(closedBar(page));
            await press(cancel(page));

            await expectWhole(endTitle(page));
        });
    });
}

for (const size of [
    { width: 844, height: 390, gap: 32, limit: 226 },
    { width: 1280, height: 800, gap: 64, limit: undefined },
]) {
    test(`four timers open beside Next step at ${String(size.width)} by ${String(size.height)}`, async ({ page }) => {
        await page.setViewportSize({ width: size.width, height: size.height });
        await startOnStepOne(page, FOUR_TIMERS);

        for (const step of [2, 3, 4]) {
            await press(page.getByRole('button', { name: `Next step, step ${String(step)}` }));
            await press(page.getByRole('button', { name: 'Start 20 min' }));
        }

        await press(closedBar(page));

        const next = page.getByRole('button', { name: /^Finish/u });
        await expect(cancel(page)).toHaveCount(4);
        await expectWhole(next);
        const dock = await next.evaluate((element) => {
            const foot = element.closest('[data-cooking-foot]')!;
            const row = foot.firstElementChild!;
            const section = row.firstElementChild!.getBoundingClientRect();
            const buttons = row.lastElementChild!.getBoundingClientRect();

            const scroller = Array.from(foot.querySelectorAll('*')).find((node) =>
                ['auto', 'scroll'].includes(getComputedStyle(node).overflowY),
            )!;

            return {
                // How far the rows' scroller ends under the foot: a dock that cannot give height cuts its rows there.
                below: scroller.getBoundingClientRect().bottom - foot.getBoundingClientRect().bottom,
                limit: Number.parseFloat(getComputedStyle(foot).maxHeight),
                gap: buttons.left - section.right,
            };
        });

        expect(dock.below).toBeLessThanOrEqual(0);
        expect(dock.gap).toBe(size.gap);

        if (size.limit !== undefined) {
            expect(dock.limit).toBe(size.limit);
        }
    });
}

for (const size of [
    { width: 844, height: 390, bar: 424, pair: 340 },
    { width: 1280, height: 800, bar: 640, pair: 512 },
]) {
    test(`the closed bar has its width at ${String(size.width)} by ${String(size.height)}`, async ({ page }) => {
        await page.setViewportSize({ width: size.width, height: size.height });
        await startOnStepOne(page);

        expect((await closedBar(page).boundingBox())?.width).toBe(size.bar);
        const pair = page.getByRole('navigation').filter({ has: page.getByRole('button', { name: /^Next step/u }) });
        expect((await pair.boundingBox())?.width).toBe(size.pair);
    });
}

test('the Finish question leaves the closed bar its width on a sideways phone', async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await startOnStepOne(page);
    await finish(page);

    expect((await closedBar(page).boundingBox())?.width).toBe(424);
});

/** Starts a timer on each of the first `count` steps and opens the section over them. */
async function openOver(page: Page, count: number): Promise<void> {
    await startOnStepOne(page, FOUR_TIMERS);

    for (const step of [2, 3].slice(0, count - 1)) {
        await press(page.getByRole('button', { name: `Next step, step ${String(step)}` }));
        await press(page.getByRole('button', { name: 'Start 20 min' }));
    }

    await press(closedBar(page));
    await expect(cancel(page)).toHaveCount(count);
}

for (const { width, height, font, timers } of [
    { width: 667, height: 375, font: 16, timers: 3 },
    { width: 844, height: 390, font: 32, timers: 1 },
]) {
    test(`Close, Back and Next step stay whole at ${String(width)} by ${String(height)}`, async ({ page }) => {
        await setBrowserFontSize(page, font);
        await page.setViewportSize({ width, height });
        await openOver(page, timers);

        await expectWhole(page.getByRole('button', { name: 'Close' }));
        await expectWhole(page.getByRole('button', { name: /^Back/u }));
        await expectWhole(page.getByRole('button', { name: /^Next step/u }));
    });
}

test('AE21: twelve steps at 320 by 568 and 200% text end on a whole title', async ({ page }) => {
    await setBrowserFontSize(page, 32);
    await page.setViewportSize({ width: 320, height: 568 });
    await finishTwelve(page);

    const title = page.getByRole('heading', { name: 'All done' });
    await expect(title).toBeFocused();
    await expectWhole(title);
});

test('AE45: Cancel during the question shows the end screen, with the focus on Undo', async ({ page }) => {
    await setBrowserFontSize(page, 32);
    await page.setViewportSize({ width: 320, height: 568 });
    await startOnStepOne(page);
    await finish(page);
    await press(closedBar(page));

    await press(cancel(page));

    await expect(endTitle(page)).toBeVisible();
    await expect(undo(page)).toBeFocused();

    await press(undo(page));

    await expect(endTitle(page)).toBeVisible();
    await expect(cancel(page)).toBeVisible();
});
