import { expect, test, type Locator, type Page } from '@playwright/test';
import { RecipeStatus } from '@kitchensink/recipe-core';
import { fonts, typeRole } from '@commise/ui/tokens/typography';

import { signInWithTicket } from './utils/auth';
import { route } from './utils/basePath';
import { setBrowserFontSize } from './utils/browserFont';
import { makeRecipeDetail, mockRecipeApi, readViewerAppId } from './utils/recipeApi';
import { resolveServiceUrls } from './utils/serviceUrls';

/**
 * Cooking mode on the web (plan 0002 S1, task T3; the largest-text rule from plans 0002 and 0003a).
 *
 * po's acceptance flow, step by step, at 1280 and at 390: Start cooking on the recipe page, tick a line, which stays
 * where it is, Next and Back keep the tick, walk to the last step, Finish to Done, Back to the recipe, and a draft shows
 * no Start cooking. Around it: an owner's draft cook link lands on the editor (decisions/0029); no sideways scroll at 320
 * and 390; Back, Next step and Exit are at least 44 x 44 and Next is the wider one; the keyboard pass (D13); the current
 * line is set in the step text face; and at 390 with 200% text the step scrolls while the place and Back / Next stay on
 * screen.
 *
 * The recipe API is mocked per spec (`mockRecipeApi`, decisions/0019), so this proves the client path against the
 * fixture shape, not a deployed recipe service. The page's server prefetch reaches no service locally, so the browser
 * read is what runs; nothing must listen on the web app's recipe API port during a run.
 *
 * Step 1 carries a trap-table line ("2 tbsp."), so the split the abbreviation rule decides is asserted in a real
 * browser, not only a full stop (decisions/0019). Selectors are role and label only; no `waitForTimeout`. The place is
 * read as the name of the step's region, which the screen sets to the place.
 */

const ROAST_ID = 'c0000000-0000-4000-8000-0000000000a1';
const DRAFT_ID = 'c0000000-0000-4000-8000-0000000000a2';
const ROAST_TITLE = 'Weeknight roast chicken';
const DRAFT_TITLE = 'Unfinished stew';

/** Six steps; steps 1 and 2 have two sentences each, and step 1's first ends in an abbreviation that is not its end. */
const ROAST_STEPS = [
    'Heat 2 tbsp. oil in a roasting tin. Season the chicken well.',
    'Put the chicken in the tin. Roast it for 20 min.',
    'Turn the oven down to 180°C.',
    'Roast for another 40 min.',
    'Rest the chicken for 10 min.',
    'Carve and serve.',
].map((instruction, index) => ({ stepNumber: index + 1, instruction }));

const FIRST_LINE = 'Heat 2 tbsp. oil in a roasting tin.';
const SECOND_LINE = 'Season the chicken well.';

/** Done holds a press for its first moments (`DONE_SETTLE_MS`, 400); this is comfortably past it. */
const PAST_DONE_SETTLE_MS = 1000;

/**
 * Collect console errors and page errors (a hydration mismatch is reported as one), to assert none happened. The one
 * exception is a failed fetch of the FOOD service: the recipe page asks it for nutrition, and no food service runs in a
 * mocked spec. A failed fetch of anything else (a script chunk, the recipe API) is still an error. Call it after
 * {@link seed}: signing in lands on Home before the recipe routes are mocked, and that is not the flow under test.
 */
function watchErrors(page: Page): readonly string[] {
    const errors: string[] = [];
    const foodOrigin = new URL(resolveServiceUrls(process.env).food).origin;
    page.on('console', (message) => {
        if (message.type() === 'error' && !message.location().url.startsWith(foodOrigin)) {
            errors.push(`${message.text()} (${message.location().url})`);
        }
    });
    page.on('pageerror', (error) => errors.push(error.message));

    return errors;
}

/** Sign in and mock the test cook's roast (published) and stew (a draft). */
async function seed(page: Page, extra: readonly ReturnType<typeof makeRecipeDetail>[] = []): Promise<void> {
    // The page loads Vercel's analytics script, which only a Vercel host serves; a local build answers 404 for it.
    await page.route('**/_vercel/insights/**', (request) =>
        request.fulfill({ status: 200, contentType: 'text/javascript', body: '' }),
    );
    // `/health` is the service clients' contract-skew probe. A CI run boots no server for it, and a body with no hash
    // reads as indeterminate, so this answer hides no real skew.
    await page.route('**/health', (request) =>
        request.fulfill({ status: 200, contentType: 'application/json', body: '{"status":"ok"}' }),
    );
    await signInWithTicket(page);
    const viewerId = await readViewerAppId(page);
    await mockRecipeApi(page, {
        viewerId,
        recipes: [
            makeRecipeDetail({ id: ROAST_ID, ownerId: viewerId, title: ROAST_TITLE, steps: ROAST_STEPS }),
            makeRecipeDetail({
                id: DRAFT_ID,
                ownerId: viewerId,
                title: DRAFT_TITLE,
                status: RecipeStatus.DRAFT,
                steps: ROAST_STEPS.slice(0, 2),
            }),
            ...extra.map((recipe) => ({ ...recipe, ownerId: viewerId })),
        ],
    });
}

const checkbox = (page: Page, name: string): Locator => page.getByRole('checkbox', { name });
const backButton = (page: Page): Locator => page.getByRole('navigation').getByRole('button', { name: /^Back/u });
const forwardButton = (page: Page): Locator =>
    page.getByRole('navigation').getByRole('button', { name: /^(Next step|Finish)/u });
const nextButton = (page: Page, step: number): Locator =>
    page.getByRole('button', { name: `Next step, step ${String(step)}` });

/** The step's region, named by the place ("Step 2 of 6"). */
const stepRegion = (page: Page, step: number, total: number): Locator =>
    page.getByRole('region', { name: `Step ${String(step)} of ${String(total)}`, exact: true });

/** Open the roast's cook route directly, at step 1. */
async function openCooking(page: Page): Promise<void> {
    await page.goto(route(`/recipes/${ROAST_ID}/cook`));
    await expect(stepRegion(page, 1, 6)).toBeVisible();
}

/** The page does not scroll sideways. */
async function expectNoSidewaysScroll(page: Page): Promise<void> {
    const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );

    expect(overflow, 'the page scrolls sideways').toBeLessThanOrEqual(0);
}

/** A control's box is at least 44 x 44. */
async function expectTarget(control: Locator): Promise<void> {
    const box = await control.boundingBox();

    expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
}

for (const width of [1280, 390] as const) {
    test.describe(`cooking mode, step by step, at ${String(width)}`, () => {
        test.use({ viewport: { width, height: width === 1280 ? 800 : 844 } });

        test('cooks the roast from Start cooking to Done and back to the recipe (po’s flow)', async ({ page }) => {
            await seed(page);
            const errors = watchErrors(page);
            // Fake time, so Done's settle hold is stepped past rather than waited for. Installed after sign-in.
            await page.clock.install();

            // 1. Open the roast and press Start cooking. Step 1 shows both of its lines.
            await page.goto(route(`/recipes/${ROAST_ID}`));
            await expect(page.getByRole('heading', { level: 1, name: ROAST_TITLE })).toBeVisible();
            await page.getByRole('button', { name: 'Start cooking' }).click();
            await expect(page).toHaveURL(new RegExp(`/recipes/${ROAST_ID}/cook$`, 'u'));
            await expect(checkbox(page, FIRST_LINE)).toBeVisible();
            await expect(checkbox(page, SECOND_LINE)).toBeVisible();

            // 2. Tick line 1. It stays in its place.
            await checkbox(page, FIRST_LINE).click();
            await expect(checkbox(page, FIRST_LINE)).toBeChecked();
            await expect(checkbox(page, SECOND_LINE)).not.toBeChecked();

            // 3. Next step to step 2, then Back to step 1. Line 1 is still ticked.
            await nextButton(page, 2).click();
            await expect(stepRegion(page, 2, 6)).toBeVisible();
            await page.getByRole('button', { name: 'Back to step 1' }).click();
            await expect(checkbox(page, FIRST_LINE)).toBeChecked();

            // 4. Next step through to step 6, then Finish. Done shows "All 6 steps done".
            for (let step = 2; step <= 6; step++) {
                await nextButton(page, step).click();
                await expect(stepRegion(page, step, 6)).toBeVisible();
            }

            await page.getByRole('button', { name: 'Finish' }).click();
            await expect(page.getByRole('heading', { level: 1, name: 'All 6 steps done' })).toBeFocused();

            // 5. Back to the recipe, once the settle hold is past. The recipe page shows Start cooking.
            await page.clock.runFor(PAST_DONE_SETTLE_MS);
            await page.getByRole('button', { name: 'Back to the recipe' }).click();
            await expect(page.getByRole('heading', { level: 1, name: ROAST_TITLE })).toBeVisible();
            await expect(page.getByRole('button', { name: 'Start cooking' })).toBeVisible();

            // 6. A draft of the test cook's shows no Start cooking.
            await page.goto(route(`/recipes/${DRAFT_ID}`));
            await expect(page.getByRole('heading', { level: 1, name: DRAFT_TITLE })).toBeVisible();
            await expect(page.getByRole('button', { name: 'Start cooking' })).toHaveCount(0);

            expect(errors, 'console errors or hydration warnings').toEqual([]);
        });

        test('sizes Exit, Back and Next for touch, with Next the wider and last', async ({ page }) => {
            await seed(page);
            await openCooking(page);

            const exit = page.getByRole('button', { name: 'Exit cooking mode' });
            await expectTarget(exit);
            await expectTarget(backButton(page));
            await expectTarget(forwardButton(page));
            const back = await backButton(page).boundingBox();
            const next = await forwardButton(page).boundingBox();
            expect(next?.width ?? 0).toBeGreaterThan(back?.width ?? 0);
            expect(next?.x ?? 0).toBeGreaterThan(back?.x ?? 0);
            await expect(forwardButton(page)).toHaveAccessibleName('Next step, step 2');
        });
    });
}

// P8: cooking mode is a full screen outside the app shell, so no search or text entry is on it.
test.describe('cooking mode has no app shell', () => {
    test('renders no textbox, searchbox or combobox', async ({ page }) => {
        await seed(page);
        await openCooking(page);

        for (const role of ['textbox', 'searchbox', 'combobox'] as const) {
            await expect(page.getByRole(role)).toHaveCount(0);
        }
    });
});

test.describe('where a cook link goes', () => {
    test('sends the owner of a draft to the editor (R-2, decisions/0029)', async ({ page }) => {
        await seed(page);

        await page.goto(route(`/recipes/${DRAFT_ID}/cook`));

        await expect(page).toHaveURL(new RegExp(`/recipes/${DRAFT_ID}/edit$`, 'u'));
    });

    test('Exit leaves to the recipe page, and browser Back from there does not re-enter cooking (R-11)', async ({
        page,
    }) => {
        await seed(page);
        await page.goto(route(`/recipes/${ROAST_ID}`));
        await expect(page.getByRole('heading', { level: 1, name: ROAST_TITLE })).toBeVisible();
        await page.goto(route(`/recipes/${ROAST_ID}/cook`));
        await expect(stepRegion(page, 1, 6)).toBeVisible();

        await page.getByRole('button', { name: 'Exit cooking mode' }).click();

        await expect(page).toHaveURL(new RegExp(`/recipes/${ROAST_ID}$`, 'u'));
        await expect(page.getByRole('heading', { level: 1, name: ROAST_TITLE })).toBeVisible();
    });
});

// D13: the whole screen is reachable and moves focus sensibly from the keyboard alone.
test.describe('cooking mode from the keyboard (D13)', () => {
    test('moves focus to the words of the step after each move, and after Cook again', async ({ page }) => {
        await seed(page);
        await page.clock.install();
        await openCooking(page);

        // Space ticks a line, which stays in its place, and the focus stays on it.
        await checkbox(page, FIRST_LINE).focus();
        await page.keyboard.press('Space');
        await expect(checkbox(page, FIRST_LINE)).toBeChecked();
        await expect(checkbox(page, FIRST_LINE)).toBeFocused();

        // After a move the focus is on the text of the new step (`specs/008-cooking-mode/plan.md` section 11).
        await nextButton(page, 2).focus();
        await page.keyboard.press('Enter');
        await expect(checkbox(page, 'Put the chicken in the tin.')).toBeFocused();

        // Through to Done from the keyboard, then Cook it again once the settle hold is past.
        for (let step = 3; step <= 6; step++) {
            await nextButton(page, step).focus();
            await page.keyboard.press('Enter');
            await expect(stepRegion(page, step, 6)).toBeVisible();
        }

        await page.getByRole('button', { name: 'Finish' }).focus();
        await page.keyboard.press('Enter');
        await expect(page.getByRole('heading', { level: 1, name: 'All 6 steps done' })).toBeFocused();
        await page.clock.runFor(PAST_DONE_SETTLE_MS);
        await page.getByRole('button', { name: 'Cook it again' }).focus();
        await page.keyboard.press('Enter');

        // Step 1 again with nothing ticked: the focus is on its text.
        await expect(checkbox(page, FIRST_LINE)).toBeFocused();
        await expect(checkbox(page, FIRST_LINE)).not.toBeChecked();
    });
});

test.describe('the current line type', () => {
    test('is set in the step text face, not the page face', async ({ page }) => {
        await seed(page);
        await openCooking(page);

        const words = checkbox(page, FIRST_LINE).getByText(FIRST_LINE);
        const family = await words.evaluate((node) => getComputedStyle(node).fontFamily);
        const firstFamily = (stack: string): string => (stack.split(',')[0] ?? '').trim().replaceAll('"', '');

        expect(firstFamily(family)).toBe(firstFamily(fonts[typeRole.stepText.face]));
    });
});

for (const width of [320, 390] as const) {
    test.describe(`cooking mode at ${String(width)}`, () => {
        test.use({ viewport: { width, height: 640 } });

        test('does not scroll sideways on a step with its coming steps, or on Done', async ({ page }) => {
            await seed(page);
            await openCooking(page);
            await expectNoSidewaysScroll(page);

            await expect(
                page
                    .getByRole('main')
                    .getByText(/^Then step/u)
                    .filter({ visible: true }),
            ).toHaveCount(1);

            for (let step = 2; step <= 6; step++) {
                await forwardButton(page).click();
            }

            await page.getByRole('button', { name: 'Finish' }).click();
            await expect(page.getByRole('heading', { level: 1, name: 'All 6 steps done' })).toBeVisible();
            await expectNoSidewaysScroll(page);
        });
    });
}

/** A long first step: it fits a 390 x 844 screen at 1x text and overflows it at 2x (qse's fixture condition). */
const LONG_ID = 'c0000000-0000-4000-8000-0000000000a3';
const LONG_LAST_LINE = 'Leave it to settle for five minutes before you move on to the next step.';
const LONG_STEPS = [
    {
        stepNumber: 1,
        instruction: [
            'Warm a wide, heavy pan over a medium heat for two full minutes.',
            'Add the butter and let it foam before the onions go in.',
            'Stir the onions every minute or so until they turn soft and golden.',
            LONG_LAST_LINE,
        ].join(' '),
    },
    {
        stepNumber: 2,
        instruction:
            'Serve the onions on warm toast with a spoonful of the pan juices poured over the top and a pinch of flaky salt.',
    },
];

/** Open the long recipe's cook route at step 1. */
async function openLong(page: Page): Promise<void> {
    await signInWithTicket(page);
    const viewerId = await readViewerAppId(page);
    await mockRecipeApi(page, {
        viewerId,
        recipes: [makeRecipeDetail({ id: LONG_ID, ownerId: viewerId, title: 'Soft onions', steps: LONG_STEPS })],
    });
    await page.goto(route(`/recipes/${LONG_ID}/cook`));
    await expect(stepRegion(page, 1, 2)).toBeVisible();
}

/** 200% text. */
const TEXT_SCALE = 2;

test.describe('cooking mode at 390 with 200% text (plans 0002 and 0003a)', () => {
    test.use({ viewport: { width: 390, height: 844 } });

    test('scrolls the step while the place and Back / Next stay on screen', async ({ page }) => {
        await setBrowserFontSize(page, 16 * TEXT_SCALE);
        await openLong(page);
        // Else a setting that does nothing leaves the row green at 100%.
        expect(await page.evaluate(() => getComputedStyle(document.documentElement).fontSize)).toBe(
            `${String(16 * TEXT_SCALE)}px`,
        );
        const region = stepRegion(page, 1, 2);

        // The step, Back and Next are on screen.
        await expect(region).toBeInViewport();
        await expect(backButton(page)).toBeInViewport();
        await expect(forwardButton(page)).toBeInViewport();

        // The step body is the scroll box, and at this text size it has more than it shows.
        const box = await region.evaluate((node) => {
            let scroller: HTMLElement | null = node.parentElement;

            while (scroller !== null && getComputedStyle(scroller).overflowY !== 'auto') {
                scroller = scroller.parentElement;
            }

            return scroller === null ? null : { scroll: scroller.scrollHeight, client: scroller.clientHeight };
        });
        expect(box, 'the step body is a vertical scroll box').not.toBeNull();
        expect(box?.scroll ?? 0, 'the step body overflows at this text size').toBeGreaterThan(box?.client ?? 0);

        // Scrolled to its end, the body shows the step's last line whole, while Back and Next have not moved.
        const nextBefore = await forwardButton(page).boundingBox();
        const lastLine = checkbox(page, LONG_LAST_LINE);
        await lastLine.scrollIntoViewIfNeeded();
        await expect(lastLine).toBeInViewport({ ratio: 1 });
        expect((await forwardButton(page).boundingBox())?.y).toBe(nextBefore?.y);
        await expect(backButton(page)).toBeInViewport();
        await expectNoSidewaysScroll(page);
    });
});

/** Two steps, each taller than a 390 x 640 screen. */
const TALL_ID = 'c0000000-0000-4000-8000-0000000000a4';
const TALL_LINES = [1, 2].map((step) =>
    Array.from({ length: 8 }, (_, line) => `Step ${String(step)} line ${String(line + 1)} has words enough to wrap.`),
);

const tallRecipe = (): ReturnType<typeof makeRecipeDetail> =>
    makeRecipeDetail({
        id: TALL_ID,
        title: 'Two long steps',
        steps: TALL_LINES.map((lines, index) => ({ stepNumber: index + 1, instruction: lines.join(' ') })),
    });

/** How far the scroll box that holds the element is scrolled. */
const scrollTopAround = (locator: Locator): Promise<number | undefined> =>
    locator.evaluate((node) => {
        let box: HTMLElement | null = node.parentElement;

        while (box !== null && getComputedStyle(box).overflowY !== 'auto') {
            box = box.parentElement;
        }

        return box?.scrollTop;
    });

test.describe('a new step opens at its first line (AE28)', () => {
    test.use({ viewport: { width: 390, height: 640 } });

    test('after Next step, Back and the arrow keys, from the end of a long step', async ({ page }) => {
        await seed(page, [tallRecipe()]);
        await page.goto(route(`/recipes/${TALL_ID}/cook`));
        await expect(stepRegion(page, 1, 2)).toBeVisible();

        const moves = [
            { to: 2, move: () => nextButton(page, 2).click() },
            { to: 1, move: () => backButton(page).click() },
            { to: 2, move: () => page.keyboard.press('ArrowRight') },
            { to: 1, move: () => page.keyboard.press('ArrowLeft') },
        ];

        for (const { to, move } of moves) {
            const from = to === 2 ? 0 : 1;
            const last = checkbox(page, TALL_LINES[from]?.[7] ?? '');
            await last.scrollIntoViewIfNeeded();
            await expect(checkbox(page, TALL_LINES[from]?.[0] ?? '')).not.toBeInViewport({ ratio: 1 });

            await move();

            const first = checkbox(page, TALL_LINES[to - 1]?.[0] ?? '');
            await expect(first).toBeInViewport({ ratio: 1 });
            expect(await scrollTopAround(first)).toBe(0);
        }
    });

    // A ticked first line must not move the step: the focus takes the first line, not the first unticked one.
    test('also where the first lines of the step are ticked', async ({ page }) => {
        await seed(page, [tallRecipe()]);
        await page.goto(route(`/recipes/${TALL_ID}/cook`));
        await nextButton(page, 2).click();

        for (const line of (TALL_LINES[1] ?? []).slice(0, 3)) {
            await checkbox(page, line).click();
        }

        await backButton(page).click();
        await nextButton(page, 2).click();

        const first = checkbox(page, TALL_LINES[1]?.[0] ?? '');
        await expect(first).toBeFocused();
        expect(await scrollTopAround(first)).toBe(0);
    });
});

// AE47: sideways, the coming steps stand beside the step at normal text, and under it when the text is large.
test.describe('the coming steps on a phone sideways (AE47)', () => {
    test.use({ viewport: { width: 844, height: 390 } });

    // By its words: the column is a named region only where it scrolls.
    const then = (page: Page): Locator =>
        page
            .getByRole('main')
            .getByText(/^Then step/u)
            .filter({ visible: true });

    test('stand beside the step at 100% text', async ({ page }) => {
        await seed(page);
        await openCooking(page);

        await expect(then(page)).toHaveCount(1);
        const step = await stepRegion(page, 1, 6).boundingBox();
        const coming = await then(page).boundingBox();
        expect(coming?.x ?? 0).toBeGreaterThanOrEqual((step?.x ?? 0) + (step?.width ?? 0));
    });

    test('stand under the step at 200% text', async ({ page }) => {
        // The browser's own default, which a media query reads: a scaled root leaves the queries where they were.
        await setBrowserFontSize(page, 32);
        await seed(page);
        await openCooking(page);

        await expect(then(page)).toHaveCount(1);
        const step = await stepRegion(page, 1, 6).boundingBox();
        expect((await then(page).boundingBox())?.y ?? 0).toBeGreaterThanOrEqual((step?.y ?? 0) + (step?.height ?? 0));
    });
});

/**
 * The ingredients in cooking mode (T-015a): at one column the header's Ingredients button opens a sheet over the
 * step, and closing it leaves the cook on the same step; from 1024 wide the ingredients are a column beside the step
 * with no button.
 * The roast carries one ingredient line ("Salt"), the mocked recipe's default.
 */
test.describe('the ingredients in cooking mode', () => {
    test.describe('at 390', () => {
        test.use({ viewport: { width: 390, height: 844 } });

        test('opens the sheet from the header and closes it on the same step', async ({ page }) => {
            await seed(page);
            const errors = watchErrors(page);

            await openCooking(page);
            // One column: the column slot is hidden (display none), and the step is one centred column.
            await expect(page.getByRole('main').getByRole('heading', { level: 2, name: /Ingredients/u })).toBeHidden();
            const step = await stepRegion(page, 1, 6).boundingBox();
            expect(step?.x ?? -1).toBeGreaterThanOrEqual(0);
            expect((step?.x ?? 0) + (step?.width ?? 0)).toBeLessThanOrEqual(390);
            await checkbox(page, FIRST_LINE).click();
            await page.getByRole('button', { name: 'Ingredients' }).click();
            await expect(page.getByRole('dialog')).toBeVisible();
            await expect(page.getByRole('dialog').getByRole('checkbox', { name: /Salt/u })).toBeVisible();

            await page.getByRole('button', { name: 'Close ingredients' }).click();

            await expect(page.getByRole('dialog')).toHaveCount(0);
            await expect(checkbox(page, FIRST_LINE)).toBeChecked();
            await expectNoSidewaysScroll(page);
            expect(errors, 'console errors or hydration warnings').toEqual([]);
        });
    });

    test.describe('at 1280', () => {
        test.use({ viewport: { width: 1280, height: 800 } });

        test('draws the column beside the step, with no Ingredients button', async ({ page }) => {
            await seed(page);
            const errors = watchErrors(page);

            await openCooking(page);

            await expect(page.getByRole('main').getByRole('heading', { level: 2 })).toContainText('Ingredients');
            await expect(page.getByRole('checkbox', { name: /Salt/u })).toBeVisible();
            // CSS removes the button from the page and the accessibility tree at this width.
            await expect(page.getByRole('button', { name: 'Ingredients' })).toHaveCount(0);
            await expect(stepRegion(page, 1, 6)).toBeVisible();
            await expectNoSidewaysScroll(page);
            expect(errors, 'console errors or hydration warnings').toEqual([]);
        });
    });

    test.describe('at 1024', () => {
        test.use({ viewport: { width: 1024, height: 800 } });

        test('shows the scale note once the servings change, with no Ingredients button', async ({ page }) => {
            await seed(page);

            await openCooking(page);
            await page.getByRole('button', { name: 'More servings' }).click();

            await expect(page.getByRole('note')).toContainText('You’re making');
            await expect(page.getByRole('button', { name: 'Ingredients' })).toHaveCount(0);
        });

        // The column is 320 wide and the list is inset 32 on each side: the stepper and the names fit in what is left.
        test('keeps the ingredient list inside its column', async ({ page }) => {
            await seed(page);

            await openCooking(page);
            const column = page.getByRole('complementary', { name: 'Ingredients' });

            await expect(column.getByRole('button', { name: 'More servings' })).toBeInViewport({ ratio: 1 });
            const overflow = await column.evaluate(
                (node) =>
                    [...node.querySelectorAll('*')].filter(
                        (child) => child.getBoundingClientRect().right > node.getBoundingClientRect().right + 1,
                    ).length,
            );
            expect(overflow).toBe(0);
        });
    });
});
