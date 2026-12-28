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

/** One drawn character: what it is, and where its box sits. */
interface Drawn {
    readonly char: string;
    readonly top: number;
    readonly right: number;
    readonly height: number;
}

/** The drawn characters of an element, in order, with its right edge. A soft hyphen keeps no box of its own. */
const drawnIn = (locator: Locator): Promise<{ readonly limit: number; readonly characters: readonly Drawn[] }> =>
    locator.evaluate((element) => {
        const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        const characters: { char: string; top: number; right: number; height: number }[] = [];

        for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
            Array.from(node.textContent ?? '').forEach((char, index) => {
                const range = document.createRange();
                range.setStart(node, index);
                range.setEnd(node, index + 1);
                // The last rect: the character after a drawn hyphen reports the hyphen's box first.
                const box = [...range.getClientRects()].filter((rect) => rect.width > 0).at(-1);
                characters.push({
                    char,
                    top: box?.top ?? Number.NaN,
                    right: box?.right ?? Number.NaN,
                    height: box?.height ?? Number.NaN,
                });
            });
        }

        return { limit: element.getBoundingClientRect().right, characters };
    });

/** Whether `next` starts a line below `previous`. */
const startsLine = (previous: Drawn, next: Drawn): boolean => next.top > previous.top + previous.height / 2;

/** What is wrong with the drawn words of one element: a character past its edge, or an unmarked break. */
async function problemsOf(locator: Locator): Promise<readonly string[]> {
    const { limit, characters } = await drawnIn(locator);
    const text = characters.map(({ char }) => char).join('');
    const past = characters.filter(({ right }) => right > limit + 0.5);
    const boxed = characters.filter(({ char, top }) => char !== '\u00ad' && !Number.isNaN(top));
    const unmarked = boxed.filter((next, index) => {
        const previous = boxed[index - 1];
        const before = characters[characters.indexOf(next) - 1]?.char ?? '';

        return previous !== undefined && startsLine(previous, next) && !/[\s\u00ad-]/u.test(before);
    });

    return [
        ...past.map(({ char }) => `"${char}" runs past the edge of ${text}`),
        ...unmarked.map(({ char }) => `an unmarked break before "${char}" in ${text}`),
    ];
}

/** Whether a word is drawn on one line, which `temperature` and, from 360 wide, `Worcestershire` must be. */
async function onOneLine(locator: Locator, word: string): Promise<boolean> {
    const { characters } = await drawnIn(locator);
    const shown = characters.filter(({ char }) => char !== '\u00ad');
    const start = shown
        .map(({ char }) => char)
        .join('')
        .indexOf(word);
    const drawn = shown.slice(start, start + word.length);
    const first = drawn[0];

    return start >= 0 && first !== undefined && drawn.every((next) => !startsLine(first, next));
}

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

            expect(await onOneLine(page.getByRole('checkbox', { name: LINES[0] }), 'temperature')).toBe(true);

            if (width >= 360) {
                expect(await onOneLine(page.getByRole('checkbox', { name: LINES[1] }), 'Worcestershire')).toBe(true);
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
