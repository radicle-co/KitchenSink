import { expect, test, type Locator, type Page } from '@playwright/test';

import { signInWithTicket } from './utils/auth';
import { route } from './utils/basePath';
import { makeCollection, makeRecipeDetail, mockRecipeApi, readViewerAppId } from './utils/recipeApi';
import { mockSettingsApi } from './utils/settingsApi';
import { applyTextScale } from './utils/textScale';

/**
 * #558 (A11Y1 PR-B): at 200 percent text (the root font at 32 px) a recipe row shows its whole status badge, its title in
 * at most two lines, no sideways scroll, and a New recipe button that never covers it.
 *
 * Geometry is asserted in a real browser; jsdom has no layout. "200 percent" is the root font size, which the theme's rem
 * lengths follow, as browser text zoom does (`utils/textScale.ts`). The recipe API and the settings are mocked at the
 * network edge. Selectors are role and label only (repo policy).
 *
 * What the web list cannot show: a Hidden row (the mocked wire carries no hold), so Hidden is proven by the component tests.
 * Which rows STACK (the text column under the thumbnail) is arithmetic in rem, so each test reads whether the row is
 * stacked before it asserts anything about the stack.
 */

const WIDTHS = [320, 390, 768, 1280] as const;

const ID = (n: number): string => `ec000000-0000-4000-8000-00000000${String(n).padStart(4, '0')}`;

const LONG_TITLE = 'Slow roasted lamb shoulder with preserved lemon, green olives and a long spoon of harissa yoghurt';

/** The Draft and Private rows the spec measures, and the word each shows. */
const STATES = [
    { id: ID(5801), title: 'Draft Pad Thai', status: 'draft', visibility: 'private', word: 'Draft' },
    { id: ID(5802), title: LONG_TITLE, status: 'published', visibility: 'private', word: 'Private' },
] as const;

/** The geometry of one row's parts, read in the page. */
interface RowFacts {
    readonly wordRects: number;
    readonly badgeInsideLine: boolean;
    readonly boxes: string;
    readonly badgeFontPx: number;
    readonly captionFontPx: number;
    readonly cardOverflowX: number;
    readonly thumbnail: {
        readonly width: number;
        readonly height: number;
        readonly top: number;
        readonly bottom: number;
    };
    readonly text: { readonly top: number };
    readonly titleLines: number;
    readonly timestamp: 'absent' | 'whole' | 'cut';
}

/** Read the facts of the row named `title`, which shows `word` as its status. */
async function readRow(page: Page, title: string, word: string): Promise<RowFacts> {
    return page.evaluate(
        ({ title: wanted, word: status }) => {
            const article = [...document.querySelectorAll('article')].find(
                (a) => a.getAttribute('aria-label') === wanted,
            );

            if (article === undefined) {
                throw new Error(`no row named ${wanted}`);
            }

            const heading = article.querySelector('h1, h2, h3, h4') as HTMLElement;
            const column = heading.parentElement as HTMLElement;
            const thumbnail = column.previousElementSibling as HTMLElement;
            const wordEl = [...article.querySelectorAll('span')].find(
                (s) => s.children.length === 0 && s.textContent === status,
            ) as HTMLElement;
            const badge = wordEl.parentElement as HTMLElement;
            let line = badge.parentElement as HTMLElement;

            while (getComputedStyle(line).overflowY !== 'hidden') {
                line = line.parentElement as HTMLElement;
            }

            const range = document.createRange();
            range.selectNodeContents(wordEl);
            const box = badge.getBoundingClientRect();
            const lineBox = line.getBoundingClientRect();
            const probe = document.createElement('span');
            probe.className = 'text-caption';
            document.body.append(probe);
            const captionFontPx = parseFloat(getComputedStyle(probe).fontSize);
            probe.remove();
            const lineHeight = parseFloat(getComputedStyle(heading).lineHeight);
            const stamp = [...article.querySelectorAll('span')].find((s) =>
                /^(Created|Edited) /u.test(s.textContent ?? ''),
            );
            let timestamp: RowFacts['timestamp'] = 'absent';

            if (stamp !== undefined) {
                const rect = stamp.getBoundingClientRect();
                const dropped = rect.top >= lineBox.bottom - 0.5;
                const whole =
                    stamp.scrollWidth <= stamp.clientWidth &&
                    rect.left >= article.getBoundingClientRect().left &&
                    rect.right <= article.getBoundingClientRect().right + 0.5 &&
                    rect.bottom <= lineBox.bottom + 0.5;

                timestamp = dropped ? 'absent' : whole ? 'whole' : 'cut';
            }

            const t = thumbnail.getBoundingClientRect();

            return {
                boxes: JSON.stringify({
                    badge: [box.left, box.right, box.top, box.bottom],
                    line: [lineBox.left, lineBox.right, lineBox.top, lineBox.bottom],
                }),
                wordRects: range.getClientRects().length,
                badgeInsideLine:
                    box.left >= lineBox.left - 0.5 &&
                    box.right <= lineBox.right + 0.5 &&
                    box.top >= lineBox.top - 0.5 &&
                    box.bottom <= lineBox.bottom + 0.5,
                badgeFontPx: parseFloat(getComputedStyle(wordEl).fontSize),
                captionFontPx,
                cardOverflowX: article.scrollWidth - article.clientWidth,
                thumbnail: { width: t.width, height: t.height, top: t.top, bottom: t.bottom },
                text: { top: column.getBoundingClientRect().top },
                titleLines: Math.round(heading.getBoundingClientRect().height / lineHeight),
                timestamp,
            };
        },
        { title, word },
    );
}

/** Whether two boxes meet. */
async function meet(a: Locator, b: Locator): Promise<boolean> {
    const [one, two] = await Promise.all([a.boundingBox(), b.boundingBox()]);

    if (one === null || two === null) {
        return false;
    }

    return (
        one.x < two.x + two.width &&
        two.x < one.x + one.width &&
        one.y < two.y + two.height &&
        two.y < one.y + one.height
    );
}

/** Show the list as rows: the narrow widths open on it, the wide ones on the grid, so press List view there. */
async function showRows(page: Page): Promise<void> {
    const article = page.getByRole('article', { name: STATES[0].title });

    await expect(article).toHaveAttribute('data-card-variant', /^(row|grid)$/u);

    if ((await article.getAttribute('data-card-variant')) === 'grid') {
        await page.getByRole('radiogroup', { name: 'View' }).getByRole('radio', { name: 'List view' }).click();
    }

    await expect(article).toHaveAttribute('data-card-variant', 'row');
}

async function arrange(page: Page, width: number, extra: number): Promise<string> {
    await page.setViewportSize({ width, height: 800 });
    await signInWithTicket(page);
    const viewerId = await readViewerAppId(page);
    const filler = Array.from({ length: extra }, (_, index) =>
        makeRecipeDetail({
            id: ID(5900 + index),
            ownerId: viewerId,
            title: `Filler recipe ${String(index + 1)}`,
            status: 'published',
            visibility: 'private',
        }),
    );

    await mockRecipeApi(page, {
        viewerId,
        paidFeatures: 'granted',
        recipes: [
            ...STATES.map((state) =>
                makeRecipeDetail({
                    id: state.id,
                    ownerId: viewerId,
                    title: state.title,
                    status: state.status,
                    visibility: state.visibility,
                }),
            ),
            ...filler,
        ],
        collections: [
            makeCollection({
                id: 'col_wide',
                ownerId: viewerId,
                name: 'Large text',
                recipeIds: STATES.map((state) => state.id),
            }),
        ],
    });

    // Registered last, so it answers before the recipe mock's own catch-all.
    await mockSettingsApi(page, { recipeViewMode: 'list' });

    return viewerId;
}

test.describe('the recipe row at 200 percent text (#558)', () => {
    for (const width of WIDTHS) {
        test(`shows each status badge whole, the title in two lines at most and no sideways scroll at ${String(width)} px`, async ({
            page,
        }) => {
            await arrange(page, width, 0);
            await page.goto(route('/recipes'));
            await showRows(page);
            await applyTextScale(page, 2);

            for (const state of STATES) {
                const row = await readRow(page, state.title, state.word);

                expect(row.wordRects, `${state.word}: its word breaks inside the badge`).toBe(1);
                expect(row.badgeInsideLine, `${state.word}: the badge leaves its line ${row.boxes}`).toBe(true);
                expect(row.badgeFontPx, `${state.word}: the badge shrank its text`).toBe(row.captionFontPx);
                expect(row.cardOverflowX, `${state.word}: the card scrolls sideways`).toBeLessThanOrEqual(0);
                expect(row.thumbnail.width).toBe(80);
                expect(row.thumbnail.height).toBe(80);
                expect(row.titleLines, `${state.word}: the title runs past two lines`).toBeLessThanOrEqual(2);
                expect(row.timestamp, `${state.word}: the timestamp is cut`).not.toBe('cut');
            }

            // The row region only (po ruling, #588 owns the page-level check): no row, and nothing inside one, is wider than
            // its list or runs past the right edge of the page. The list toolbar above the rows overflows the page here.
            const pastEdge = await page.evaluate(() =>
                [...document.querySelectorAll('article')].flatMap((card) => {
                    const list = card.closest('ul, ol') ?? (card.parentElement as HTMLElement);
                    const limit =
                        Math.min(list.getBoundingClientRect().right, document.documentElement.clientWidth) + 0.5;

                    return [card, ...card.querySelectorAll('*')]
                        .filter((el) => el.getBoundingClientRect().right > limit)
                        .slice(0, 2)
                        .map(
                            (el) =>
                                `${card.getAttribute('aria-label') ?? ''}: ${el.tagName.toLowerCase()}.${String(el.className).slice(0, 40)}`,
                        );
                }),
            );

            expect(pastEdge, 'a row, or something in it, is wider than its list or the page').toEqual([]);
        });

        test(`keeps the New recipe button off the last row's badge and a focused row at ${String(width)} px`, async ({
            page,
        }) => {
            for (const extra of [0, 14]) {
                await arrange(page, width, extra);
                await page.goto(route('/recipes'));
                await showRows(page);
                await applyTextScale(page, 2);

                const button = page.getByRole('button', { name: 'New recipe' });
                const lastTitle = extra === 0 ? STATES[1].title : `Filler recipe ${String(extra)}`;
                const last = page.getByRole('article', { name: lastTitle });
                const badges = last.getByText('Private', { exact: true });

                await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
                await expect(badges.first()).toBeVisible();
                expect(await meet(badges.first(), button), `extra ${String(extra)}: the button covers a badge`).toBe(
                    false,
                );

                await page.getByRole('link', { name: new RegExp(`^${lastTitle.slice(0, 20)}`, 'u') }).focus();
                expect(await meet(last, button), `extra ${String(extra)}: a focused row is under the button`).toBe(
                    false,
                );
            }
        });
    }

    test('stacks the collection member row under its thumbnail, and keeps the control at the top end, at 320 px', async ({
        page,
    }) => {
        await arrange(page, 320, 0);
        await page.goto(route('/collections/col_wide'));
        await showRows(page);
        await applyTextScale(page, 2);

        const row = await readRow(page, STATES[0].title, STATES[0].word);
        const more = page.getByRole('button', { name: `More actions for ${STATES[0].title}` });
        const moreBox = await more.boundingBox();

        expect(moreBox).not.toBeNull();
        // First assert that the row IS stacked: the text column starts below the thumbnail.
        expect(row.text.top, 'the row did not stack').toBeGreaterThanOrEqual(row.thumbnail.bottom - 0.5);
        expect(Math.abs((moreBox?.y ?? 0) - row.thumbnail.top), 'the control left the top end').toBeLessThan(16);
        expect(row.wordRects).toBe(1);
        expect(row.badgeInsideLine).toBe(true);
    });
});
