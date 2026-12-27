import { expect, test, type Page, type Request } from '@playwright/test';

import { signInWithTicket } from './utils/auth';
import { footerActions, openStatementSheet } from './utils/statementSheet';
import { mockFoodApi } from './utils/foodApi';
import { makeRecipeDetail, mockRecipeApi, readViewerAppId } from './utils/recipeApi';
import { addStep, chooseCuisine, editorSection, openNewRecipe, openRecipeEditor } from './utils/recipeEditor';

const LINK = 'https://www.allrecipes.com/recipe/1/soup/';

/** What a write to the recipes API carried: its method, its path and its JSON body, if it had one. */
interface RecipeWrite {
    readonly method: string;
    readonly path: string;
    readonly body: Record<string, unknown> | null;
}

/** Record every write to the recipes API the page makes, so the spec can read what the editor sent. */
function recordRecipeWrites(page: Page): RecipeWrite[] {
    const writes: RecipeWrite[] = [];

    page.on('request', (request: Request) => {
        const { pathname } = new URL(request.url());

        if (request.method() !== 'GET' && pathname.includes('/api/v1/recipes')) {
            const body: unknown = request.postDataJSON();

            writes.push({
                method: request.method(),
                path: pathname,
                body: typeof body === 'object' && body !== null ? Object.fromEntries(Object.entries(body)) : null,
            });
        }
    });

    return writes;
}

/**
 * A web link pasted with the steps becomes the recipe's Source (ADR-0089): the link line is not a step, the Source row
 * shows the site, Public becomes unavailable with its reason, and the recipe is published private with its source. The
 * recipe-service HTTP contract is intercepted (`utils/recipeApi`, which persists `statement` as the service does); the real
 * service's own create and PATCH are covered by its integration and e2e suites. Selectors are role/label only. Serial
 * (Clerk-authed).
 */
test.describe('a pasted web link sets the recipe’s Source (ADR-0089)', () => {
    /**
     * The statement the editor sends carries NO wording for now: a wording is sent only when a screen showed it, and the
     * Source row does not show that line yet. This expectation changed from the one that asserted an English wording sent
     * without a screen. The step that shows the line restores the wording here.
     */
    test('paste steps with a link → Source shown, Public unavailable → publish → a private recipe with its source', async ({
        page,
    }) => {
        await signInWithTicket(page);
        const viewerId = await readViewerAppId(page);
        await mockRecipeApi(page, { viewerId, paidFeatures: 'granted' });
        await mockFoodApi(page);
        const writes = recordRecipeWrites(page);

        await openNewRecipe(page);
        await page.getByLabel('Title').fill('E2E Soup from the web');
        await chooseCuisine(page);
        await page.getByRole('combobox', { name: 'Add an ingredient' }).fill('salt');
        await page
            .getByRole('group', { name: 'Food catalog' })
            .getByRole('option', { name: 'Salt', exact: true })
            .click();

        // Paste steps with a link line under them.
        await page.getByRole('button', { name: 'Paste steps' }).click();
        await page.getByRole('textbox', { name: 'Steps', exact: true }).fill(`Simmer the stock.\n${LINK}`);
        // The link is not a step: the count leaves it out.
        await page.getByRole('button', { name: 'Add 1 step' }).click();

        // A sighted cook is told, under the control they used, that the recipe became private, and can undo it there.
        const stepsSection = editorSection(page, 'Steps');

        await expect(
            stepsSection.getByText('Source set to allrecipes.com. This recipe will be private.'),
        ).toBeVisible();
        await expect(stepsSection.getByRole('button', { name: 'Remove', exact: true })).toBeVisible();

        // The Source is filled, says which site, and the recipe can only be private.
        const photosAndPublish = editorSection(page, 'Photos & publish');

        await expect(photosAndPublish.getByRole('textbox', { name: 'Source' })).toHaveValue(LINK);
        await expect(photosAndPublish.getByText('Copied from a public web page · allrecipes.com')).toBeVisible();
        await expect(photosAndPublish.getByRole('radio', { name: /^Public/u })).toHaveAttribute(
            'aria-disabled',
            'true',
        );
        await expect(
            photosAndPublish.getByText('This recipe stays private because it’s from a web page.'),
        ).toBeVisible();
        await expect(photosAndPublish.getByRole('radio', { name: /^Private/u })).toBeChecked();
        await expect(page.getByRole('textbox', { name: /^Step 1$/u })).toHaveValue('Simmer the stock.');
        await expect(page.getByRole('textbox', { name: /^Step 2$/u })).toHaveCount(0);

        await page.getByRole('button', { name: 'Publish', exact: true }).click();

        // The recipe was published, with the source on the detail page and never as a public recipe.
        await expect(page.getByRole('heading', { name: 'E2E Soup from the web' })).toBeVisible();
        await expect(page.getByText('Recipe published. Only you can see it.')).toBeVisible();
        await expect(page.getByRole('link', { name: 'www.allrecipes.com' })).toHaveAttribute('href', LINK);

        const withStatement = writes.filter((write) => write.body?.['statement'] !== undefined);

        expect(withStatement.length).toBeGreaterThan(0);

        for (const write of withStatement) {
            expect(write.body?.['statement']).toEqual({
                kind: 'public_web',
                citation: LINK,
            });
            // The server refuses a public web copy: the editor never sends Public with a statement.
            expect(write.body?.['visibility']).not.toBe('public');
        }

        // The recipe ended Private: a draft saved before the link was pasted may have been created Public, and the Publish
        // moves it to Private first (the visibility write comes BEFORE the first publish).
        expect(writes.some((write) => write.body?.['status'] === 'published')).toBe(true);
        expect(writes.some((write) => write.body?.['visibility'] === 'private')).toBe(true);
    });
});

/**
 * ADR-0095: a recipe whose steps were pasted asks where it is from before it goes public, and the answer decides what is
 * sent. The recipe-service HTTP contract is intercepted; the service's own rule is covered by its e2e suite.
 */
test.describe('a pasted recipe asks where it is from before it goes public (ADR-0095)', () => {
    /** A new recipe with one pasted step, ready to publish public. */
    async function pastedRecipeReady(page: Page): Promise<RecipeWrite[]> {
        await signInWithTicket(page);
        const viewerId = await readViewerAppId(page);
        await mockRecipeApi(page, { viewerId, paidFeatures: 'granted' });
        await mockFoodApi(page);
        const writes = recordRecipeWrites(page);

        await openNewRecipe(page);
        await page.getByLabel('Title').fill('E2E Pasted Soup');
        await chooseCuisine(page);
        await page.getByRole('combobox', { name: 'Add an ingredient' }).fill('salt');
        await page
            .getByRole('group', { name: 'Food catalog' })
            .getByRole('option', { name: 'Salt', exact: true })
            .click();
        await page.getByRole('button', { name: 'Paste steps' }).click();
        await page.getByRole('textbox', { name: 'Steps', exact: true }).fill('Simmer the stock.');
        await page.getByRole('button', { name: 'Add 1 step' }).click();

        return writes;
    }

    const sheetOf = (page: Page) => page.getByRole('dialog', { name: 'Where is this recipe from?' });
    const published = (writes: readonly RecipeWrite[]) =>
        writes.filter((write) => write.body?.['status'] === 'published');

    test('⛔ Publish opens the sheet and publishes nothing; "I wrote this" then publishes it public with that statement', async ({
        page,
    }) => {
        const writes = await pastedRecipeReady(page);

        await page.getByRole('button', { name: 'Publish', exact: true }).click();

        await expect(sheetOf(page)).toBeVisible();
        expect(published(writes)).toEqual([]);

        await sheetOf(page).getByRole('radio', { name: 'I wrote this' }).click();
        await sheetOf(page).getByRole('button', { name: 'Publish', exact: true }).click();

        await expect(page.getByText('Recipe published.', { exact: true })).toBeVisible();
        const [write] = published(writes);

        expect(write?.body).toMatchObject({
            contentPasted: true,
            statement: { kind: 'authored', wording: { version: 'statementAuthored.v1' } },
        });
        expect(write?.body).not.toHaveProperty('publicConfirmation');
        // Public stays public: no write moved it to Private.
        expect(writes.some((w) => w.body?.['visibility'] === 'private')).toBe(false);
    });

    test('a book answer with no title shows the field error and sends nothing; with the title it publishes private', async ({
        page,
    }) => {
        const writes = await pastedRecipeReady(page);

        await page.getByRole('button', { name: 'Publish', exact: true }).click();
        await sheetOf(page).getByRole('radio', { name: 'From a cookbook or magazine' }).click();
        await sheetOf(page).getByRole('button', { name: 'Publish', exact: true }).click();

        await expect(sheetOf(page).getByText('Add the book or magazine title.')).toBeVisible();
        await expect(sheetOf(page).getByLabel('Title')).toBeFocused();
        expect(published(writes)).toEqual([]);

        await sheetOf(page).getByLabel('Title').fill('Joy of Cooking');
        await sheetOf(page).getByRole('button', { name: 'Publish', exact: true }).click();

        await expect(page.getByText('Recipe published. Only you can see it.')).toBeVisible();
        expect(published(writes)[0]?.body).toMatchObject({
            statement: { kind: 'book', citation: 'Joy of Cooking' },
        });
        // A third-party answer moves the recipe to Private before it publishes.
        expect(writes.some((w) => w.body?.['visibility'] === 'private')).toBe(true);
    });

    // AE6 (#374): the paid website is the sixth choice, under "From a web page", and locks at the confirm.
    test('a paid-website answer with no citation shows the field error; with one it publishes private with that statement', async ({
        page,
    }) => {
        const writes = await pastedRecipeReady(page);

        await page.getByRole('button', { name: 'Publish', exact: true }).click();
        await expect(sheetOf(page).getByRole('radio')).toHaveCount(6);
        await sheetOf(page)
            .getByRole('radio', { name: /From a paid website/u })
            .click();
        await expect(sheetOf(page).getByRole('radio', { name: /From a paid website/u })).toContainText(
            'Once you confirm, this answer is locked.',
        );
        await sheetOf(page).getByRole('button', { name: 'Publish', exact: true }).click();

        const citation = sheetOf(page).getByLabel('Website name or address');

        await expect(citation).toHaveAccessibleDescription('Add the website’s name or address.');
        await expect(citation).toBeFocused();
        expect(published(writes)).toEqual([]);

        await sheetOf(page).getByLabel('Website name or address').fill('Sam’s Subscription Kitchen');
        await sheetOf(page).getByRole('button', { name: 'Publish', exact: true }).click();

        await expect(
            page.getByRole('status').filter({ hasText: 'Recipe published. Only you can see it.' }),
        ).toBeVisible();
        expect(published(writes)[0]?.body).toMatchObject({
            statement: {
                kind: 'paid_site',
                citation: 'Sam’s Subscription Kitchen',
                wording: { version: 'statementPaidSite.v1' },
            },
        });
        expect(writes.some((w) => w.body?.['visibility'] === 'private')).toBe(true);
    });

    test('AE11: at 390 px and 200 percent text the actions stack, Publish on top, each as wide as the footer, one line each', async ({
        page,
    }) => {
        await openStatementSheet(page, { width: 390, height: 900, scale: 2 });
        const { dismiss, confirm } = await footerActions(page);

        await expect(sheetOf(page)).toContainText(
            'If your answer isn’t true, we can remove the recipe and limit your account.',
        );
        expect(confirm.box.y + confirm.box.height).toBeLessThanOrEqual(dismiss.box.y);
        expect(Math.abs(confirm.box.width - dismiss.box.width)).toBeLessThanOrEqual(1);
        expect(Math.abs(confirm.box.x - dismiss.box.x)).toBeLessThanOrEqual(1);
        expect(Math.abs(confirm.box.width - confirm.rowWidth)).toBeLessThanOrEqual(1);
        expect(dismiss.oneLine).toBe(true);
        expect(confirm.oneLine).toBe(true);
    });

    // At 320 px the pinned footer takes a third of the sheet, so the field and its message sat partly under it.
    test('at 320 px the title field and its error scroll into view above the pinned footer', async ({ page }) => {
        await page.setViewportSize({ width: 320, height: 640 });
        await pastedRecipeReady(page);

        await page.getByRole('button', { name: 'Publish', exact: true }).click();
        await sheetOf(page).getByRole('radio', { name: 'From a cookbook or magazine' }).click();
        await sheetOf(page).getByRole('button', { name: 'Publish', exact: true }).click();

        const error = sheetOf(page).getByText('Add the book or magazine title.');
        const footerNote = sheetOf(page).getByText(
            'If your answer isn’t true, we can remove the recipe and limit your account.',
        );

        const field = sheetOf(page).getByLabel('Book or magazine title');

        await expect(field).toBeInViewport({ ratio: 1 });
        await expect(error).toBeInViewport({ ratio: 1 });
        const fieldBox = await field.boundingBox();
        const errorBox = await error.boundingBox();
        const footerBox = await footerNote.boundingBox();

        expect(fieldBox).not.toBeNull();
        expect(errorBox).not.toBeNull();
        expect(footerBox).not.toBeNull();
        expect(fieldBox!.y + fieldBox!.height).toBeLessThanOrEqual(footerBox!.y);
        expect(errorBox!.y + errorBox!.height).toBeLessThanOrEqual(footerBox!.y);
    });

    test('Publish privately sends no statement; Keep as draft sends nothing and leaves the draft as it was', async ({
        page,
    }) => {
        const writes = await pastedRecipeReady(page);

        await page.getByRole('button', { name: 'Publish', exact: true }).click();
        await sheetOf(page).getByRole('button', { name: 'Keep as draft' }).click();

        await expect(sheetOf(page)).toHaveCount(0);
        expect(published(writes)).toEqual([]);

        await page.getByRole('button', { name: 'Publish', exact: true }).click();
        await sheetOf(page).getByRole('radio', { name: 'Publish privately' }).click();
        await sheetOf(page).getByRole('button', { name: 'Publish', exact: true }).click();

        await expect(page.getByText('Recipe published. Only you can see it.')).toBeVisible();
        const [write] = published(writes);

        expect(writes.some((w) => w.body?.['visibility'] === 'private')).toBe(true);
        expect(write?.body).not.toHaveProperty('statement');
    });

    test('a typed recipe is never asked: the passive line shows under Public and rides the publish', async ({
        page,
    }) => {
        await signInWithTicket(page);
        const viewerId = await readViewerAppId(page);
        await mockRecipeApi(page, { viewerId, paidFeatures: 'granted' });
        await mockFoodApi(page);
        const writes = recordRecipeWrites(page);

        await openNewRecipe(page);
        await page.getByLabel('Title').fill('E2E Typed Soup');
        await chooseCuisine(page);
        await page.getByRole('combobox', { name: 'Add an ingredient' }).fill('salt');
        await page
            .getByRole('group', { name: 'Food catalog' })
            .getByRole('option', { name: 'Salt', exact: true })
            .click();
        await addStep(page, 'Simmer the stock.');

        await expect(
            page.getByText(
                'By making this public, you confirm it’s your own recipe in your own words, or that you have the right to share it.',
            ),
        ).toBeVisible();
        await page.getByRole('button', { name: 'Publish', exact: true }).click();

        await expect(page.getByText('Recipe published.', { exact: true })).toBeVisible();
        await expect(sheetOf(page)).toHaveCount(0);
        expect(published(writes)[0]?.body).toMatchObject({
            publicConfirmation: { version: 'publicConfirm.v1', locale: 'en' },
        });
    });
});

/**
 * ADR-0095: taking a SAVED source off. The recipe stays held out of Public by the source the server holds, so the Public card
 * keeps its one note; the cook is told "Source removed."; and focus goes to "Who can see it", where that note is read next. It
 * never goes into the emptied link field, which would raise a keyboard over the note on a phone.
 */
test.describe('removing a saved source (ADR-0095)', () => {
    const HELD_NOTE = 'This recipe stays private because it was saved with a source.';
    const WEB_ID = 'ec000000-0000-4000-8000-0000000000f4';

    test('says Source removed., keeps Public unavailable with the one note, and moves focus to Who can see it', async ({
        page,
    }) => {
        await signInWithTicket(page);
        const viewerId = await readViewerAppId(page);
        const saved = makeRecipeDetail({
            id: WEB_ID,
            ownerId: viewerId,
            title: 'Web Stew',
            visibility: 'private',
            status: 'published',
            sourceType: 'imported_public',
            sourceKind: 'public_web',
            sourceUrl: LINK,
        });
        await mockRecipeApi(page, { viewerId, paidFeatures: 'granted', recipes: [saved] });
        await mockFoodApi(page);
        await openRecipeEditor(page, WEB_ID);
        const section = editorSection(page, 'Photos & publish');

        // Before: the one note (a saved web copy reads "from a web page"), on a Public card that is unavailable.
        await expect(section.getByRole('radio', { name: /^Public/u })).toBeVisible();
        await expect(section.getByRole('radio', { name: /^Public/u })).toHaveAccessibleDescription(
            'This recipe stays private because it’s from a web page.',
        );
        await expect(section.getByRole('radio', { name: /^Public/u })).toHaveAttribute('aria-disabled', 'true');

        await section.getByRole('button', { name: 'Remove source' }).click();

        await expect(page.getByText('Source removed.')).toBeVisible();
        // After: the source is held by what was saved, so the note says so; the same unavailable card.
        await expect(section.getByRole('radio', { name: /^Public/u })).toBeVisible();
        await expect(section.getByRole('radio', { name: /^Public/u })).toHaveAccessibleDescription(HELD_NOTE);
        await expect(section.getByRole('radio', { name: /^Public/u })).toHaveAttribute('aria-disabled', 'true');
        await expect(section.getByRole('group', { name: 'Who can see it' })).toBeFocused();
        await expect(section.getByRole('textbox', { name: 'Source' })).not.toBeFocused();
    });
});

/**
 * A recipe stored as "From another person" is locked for the cook (P7, ADR-0097, AE8): the cook answers it on the Publish sheet,
 * the recipe saves private, and reopened in the editor the Source row says the answer and why it cannot change, with no field to
 * type a link into and no Remove control. The recipes API is intercepted (`utils/recipeApi`, which stores the answer as the
 * service does); the service's own lock is covered by its integration and LOCAL e2e suites.
 */
test.describe('a recipe stored as "From another person" reopens with its Source locked', () => {
    test('answer it on the Publish sheet, save, reopen: the row names the answer and the reason, with no field and no Remove', async ({
        page,
    }) => {
        await signInWithTicket(page);
        const viewerId = await readViewerAppId(page);
        await mockRecipeApi(page, { viewerId, paidFeatures: 'granted' });
        await mockFoodApi(page);
        const writes = recordRecipeWrites(page);

        await openNewRecipe(page);
        await page.getByLabel('Title').fill('E2E Gran Stew');
        await chooseCuisine(page);
        await page.getByRole('combobox', { name: 'Add an ingredient' }).fill('salt');
        await page
            .getByRole('group', { name: 'Food catalog' })
            .getByRole('option', { name: 'Salt', exact: true })
            .click();
        await page.getByRole('button', { name: 'Paste steps' }).click();
        await page.getByRole('textbox', { name: 'Steps', exact: true }).fill('Simmer the stock.');
        await page.getByRole('button', { name: 'Add 1 step' }).click();
        await page.getByRole('button', { name: 'Publish', exact: true }).click();

        const sheet = page.getByRole('dialog', { name: 'Where is this recipe from?' });

        await sheet.getByRole('radio', { name: 'From another person' }).click();
        await sheet.getByRole('button', { name: 'Publish', exact: true }).click();
        await expect(page.getByText('Recipe published. Only you can see it.')).toBeVisible();

        const published = writes.filter((write) => write.body?.['status'] === 'published');

        expect(published[0]?.body).toMatchObject({ statement: { kind: 'fromPerson' } });

        // Reopen: the editor reads the stored recipe, not the draft.
        await page.waitForURL(/\/recipes\/[0-9a-f-]{36}/u);
        const recipeId = /\/recipes\/([0-9a-f-]{36})/u.exec(page.url())?.[1] ?? '';

        await openRecipeEditor(page, recipeId);
        const section = editorSection(page, 'Photos & publish');

        await expect(section.getByText('From another person', { exact: true })).toBeVisible();
        await expect(section.getByText('The source of this recipe can’t be changed.')).toBeVisible();
        await expect(section.getByRole('textbox', { name: 'Source' })).toHaveCount(0);
        await expect(section.getByRole('button', { name: 'Remove source' })).toHaveCount(0);
    });
});
