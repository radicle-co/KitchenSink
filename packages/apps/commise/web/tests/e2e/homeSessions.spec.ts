import AxeBuilder from '@axe-core/playwright';
import { AXE_TAGS } from '@commise/ui/testing/axe-tags';
import { expect, test, type Locator, type Page } from '@playwright/test';

import { signInWithTicket } from './utils/auth';
import { route } from './utils/basePath';
import { makeRecipeDetail, mockRecipeApi, readViewerAppId } from './utils/recipeApi';
import { applyTextScale } from './utils/textScale';

/**
 * Home's cards of the open dishes (plan 0006, U3), where only a browser can answer: the way from cooking to Home and
 * back, the strip's geometry and snap, the grid beside the side bar, and where "New recipe" stands on a low window (D4).
 * The card's states and words are proven by component tests. Sessions are made through the cooking screen, because the
 * kept record is device storage that a seeder does not write.
 */

const DISHES = [
    { id: 'c0000000-0000-4000-8000-0000000000b1', title: 'Weeknight roast chicken' },
    {
        id: 'c0000000-0000-4000-8000-0000000000b2',
        title: 'Slow tomato and white bean stew with charred lemon and garden herbs',
    },
    { id: 'c0000000-0000-4000-8000-0000000000b3', title: 'Lemon tart' },
] as const;

const STEPS = ['Heat the oven.', 'Put it in.', 'Take it out.', 'Rest it.'].map((instruction, index) => ({
    stepNumber: index + 1,
    instruction,
}));

const SECTION = 'Pick up where you left off';

const section = (page: Page): Locator => page.getByRole('list', { name: SECTION });
const cards = (page: Page): Locator => section(page).getByRole('listitem');
const continueButton = (page: Page, title: string): Locator =>
    page.getByRole('link', { name: `Continue cooking ${title}` });
const newRecipe = (page: Page): Locator => page.getByRole('button', { name: 'New recipe' }).filter({ visible: true });

async function moveToStepTwo(page: Page, id: string): Promise<void> {
    await page.goto(route(`/recipes/${id}/cook`));
    await page.getByRole('button', { name: 'Next step, step 2' }).click();
    await expect(page.getByRole('region', { name: /^Step 2 of 4/u })).toBeVisible();
}

/** Sign in, mock the cook's three recipes, and move each of the first `count` to its second step. */
async function cook(page: Page, count: number): Promise<void> {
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
        recipes: DISHES.map(({ id, title }) => makeRecipeDetail({ id, title, ownerId: viewerId, steps: STEPS })),
    });

    for (const { id } of DISHES.slice(0, count)) {
        await moveToStepTwo(page, id);
    }

    await page.goto(route('/'));
    await expect(cards(page)).toHaveCount(count);
}

const boxOf = async (locator: Locator): Promise<{ x: number; y: number; width: number; height: number }> => {
    const box = await locator.boundingBox();

    if (box === null) {
        throw new Error('the element has no layout box');
    }

    return box;
};

const pageScrollsSideways = (page: Page): Promise<boolean> =>
    page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);

test.describe('Home: pick up where you left off', () => {
    test('takes the cook back to the kept step, and End is undone', async ({ page }) => {
        await page.setViewportSize({ width: 1280, height: 800 });
        await cook(page, 2);

        await continueButton(page, DISHES[0].title).click();
        await expect(page.getByRole('region', { name: /^Step 2 of 4/u })).toBeVisible();
        await page.goto(route('/'));

        await page.getByRole('button', { name: `More actions for ${DISHES[1].title}` }).click();
        await page.getByRole('menuitem', { name: 'End this session' }).click();
        await expect(cards(page)).toHaveCount(1);
        await page.getByRole('button', { name: 'Undo' }).click();
        await expect(cards(page)).toHaveCount(2);
    });

    test('is a strip at 320 px: one card to a swipe, no sideways scroll of the page', async ({ page }) => {
        await page.setViewportSize({ width: 320, height: 800 });
        await cook(page, 3);

        const first = await boxOf(cards(page).nth(0));

        expect(first.width).toBeCloseTo(264, 0);
        expect(first.x).toBeCloseTo(16, 0);
        expect(await pageScrollsSideways(page)).toBe(false);

        // Two thirds of a card of sideways wheel: the strip snaps on to the second card.
        await page.mouse.move(first.x + first.width / 2, first.y + 20);
        await page.mouse.wheel((first.width * 2) / 3, 0);
        await expect.poll(async () => Math.abs((await boxOf(cards(page).nth(1))).x - 16)).toBeLessThanOrEqual(1);

        const { violations } = await new AxeBuilder({ page })
            .withTags([...AXE_TAGS])
            .include(`[aria-label="${SECTION}"]`)
            .analyze();
        expect(violations).toEqual([]);
    });

    test('shows a card whole when Tab reaches it, without moving the page up or down', async ({ page }) => {
        await page.setViewportSize({ width: 320, height: 800 });
        await cook(page, 2);

        await continueButton(page, DISHES[1].title).focus();
        const before = await page.evaluate(() => window.scrollY);
        await page.keyboard.press('Tab');

        await expect
            .poll(async () => {
                const box = await boxOf(cards(page).nth(1));

                return box.x >= 0 && box.x + box.width <= 320;
            })
            .toBe(true);
        expect(await page.evaluate(() => window.scrollY)).toBe(before);
    });

    test('is a grid beside the side bar, with no cut label at 200% text', async ({ page }) => {
        await page.setViewportSize({ width: 1280, height: 900 });
        await cook(page, 3);

        const columns = async (): Promise<number> => {
            const boxes = await Promise.all([0, 1, 2].map((at) => boxOf(cards(page).nth(at))));

            return new Set(boxes.map(({ x }) => Math.round(x))).size;
        };

        await expect.poll(columns).toBe(3);

        // One name takes two lines, and its button still stands on the line of its neighbours’.
        const names = await Promise.all(
            DISHES.map(
                async ({ title }) => (await boxOf(cards(page).getByRole('link', { name: title, exact: true }))).height,
            ),
        );
        const buttons = await Promise.all(
            DISHES.map(async ({ title }) => (await boxOf(continueButton(page, title))).y),
        );

        expect(new Set(names.map(Math.round)).size).toBeGreaterThan(1);
        expect(new Set(buttons.map(Math.round)).size).toBe(1);

        await page.getByRole('button', { name: 'Collapse' }).click();
        await expect.poll(columns).toBe(3);

        await applyTextScale(page, 2);

        for (const { title } of DISHES) {
            const button = continueButton(page, title);

            await expect(button).toBeVisible();
            expect(await button.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
        }
    });

    test('starts at the right side in a right-to-left page, and one card takes the whole width', async ({ page }) => {
        await page.setViewportSize({ width: 320, height: 800 });
        await cook(page, 1);
        expect((await boxOf(cards(page).nth(0))).width).toBeCloseTo(288, 0);

        // A lone card has the same right edge in both directions, so the direction needs a second one.
        await moveToStepTwo(page, DISHES[1].id);
        await page.goto(route('/'));
        await expect(cards(page)).toHaveCount(2);
        await page.evaluate(() => {
            document.documentElement.dir = 'rtl';
        });
        const box = await boxOf(cards(page).nth(0));
        expect(box.x + box.width).toBeCloseTo(304, 0);
        expect(await pageScrollsSideways(page)).toBe(false);
    });

    test('keeps “New recipe” off “Continue cooking” on a low window until the first scroll', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 639 });
        await cook(page, 1);

        await expect(continueButton(page, DISHES[0].title)).toBeVisible();
        await expect(newRecipe(page)).toHaveCount(0);
        await page.mouse.wheel(0, 200);
        await expect(newRecipe(page)).toHaveCount(1);

        await page.evaluate(() => {
            window.scrollTo(0, 0);
        });
        await expect(newRecipe(page)).toHaveCount(0);
        await page.setViewportSize({ width: 390, height: 640 });
        await expect(newRecipe(page)).toHaveCount(1);
    });
});
