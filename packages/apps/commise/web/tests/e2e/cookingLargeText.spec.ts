import { expect, test, type Locator, type Page } from '@playwright/test';

import { signInWithTicket } from './utils/auth';
import { route } from './utils/basePath';
import { makeRecipeDetail, mockRecipeApi, readViewerAppId } from './utils/recipeApi';
import { applyTextScale } from './utils/textScale';

/**
 * CL-651 (issue #651): at large text no word of a cooking line runs past its row, and a word breaks only where a soft
 * hyphen is drawn. Only a real layout answers this: the component tiers lay nothing out. The recipe API is mocked, as in
 * `cookingMode.spec.ts`.
 */
const ID = 'c0000000-0000-4000-8000-0000000000b1';
const LINES = [
    'Bring the butter to room temperature.',
    'Add Worcestershire.',
    'Die Schwarzwälderkirschtorte servieren.',
];
const STEPS = [LINES.join(' '), LINES.join(' ')].map((instruction, index) => ({ stepNumber: index + 1, instruction }));

/** What is wrong with the drawn words of one element, inside the box it may not leave. */
const problemsOf = (locator: Locator): Promise<readonly string[]> =>
    locator.evaluate((element) => {
        const problems: string[] = [];
        const limit = element.getBoundingClientRect().right;
        const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        let previous = '';
        let top: number | undefined;

        for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
            const text = node.textContent ?? '';

            for (let index = 0; index < text.length; index++) {
                const char = text.charAt(index);
                const range = document.createRange();
                range.setStart(node, index);
                range.setEnd(node, index + 1);
                // The last rect: the character after a drawn hyphen reports the hyphen's box first.
                const rect = [...range.getClientRects()].filter((box) => box.width > 0).at(-1);

                if (char !== '\u00ad' && rect !== undefined) {
                    if (rect.right > limit + 0.5) {
                        problems.push(`"${char}" runs past the edge of ${text}`);
                    }

                    if (top !== undefined && rect.top > top + rect.height / 2 && !/[\s\u00ad-]/u.test(previous)) {
                        problems.push(`an unmarked break before "${char}" in ${text}`);
                    }

                    top = rect.top;
                }

                previous = char;
            }
        }

        return problems;
    });

async function openCooking(page: Page): Promise<void> {
    await page.route('**/health', (request) =>
        request.fulfill({ status: 200, contentType: 'application/json', body: '{"status":"ok"}' }),
    );
    await signInWithTicket(page);
    const viewerId = await readViewerAppId(page);
    await mockRecipeApi(page, {
        viewerId,
        recipes: [makeRecipeDetail({ id: ID, ownerId: viewerId, title: 'Long words', steps: STEPS })],
    });
    await page.goto(route(`/recipes/${ID}/cook`));
    await expect(page.getByRole('checkbox', { name: LINES[0] })).toBeVisible();
}

for (const { width, height, scale } of [
    { width: 320, height: 568, scale: 2 },
    { width: 390, height: 844, scale: 2 },
    { width: 390, height: 844, scale: 1 },
]) {
    test.describe(`cooking lines at ${String(width)} and ${String(scale * 100)}% text`, () => {
        test.use({ viewport: { width, height } });

        test('cut no word and break none unmarked, on the lines and on Up next', async ({ page }) => {
            await openCooking(page);
            await applyTextScale(page, scale);

            for (const name of LINES) {
                expect(await problemsOf(page.getByRole('checkbox', { name }))).toEqual([]);
            }

            for (const name of LINES) {
                await page.getByRole('checkbox', { name }).click();
            }

            const upNext = page.getByRole('region', { name: /^Step 1 of 2/u }).getByRole('paragraph');

            for (const paragraph of await upNext.all()) {
                expect(await problemsOf(paragraph)).toEqual([]);
            }
        });
    });
}
