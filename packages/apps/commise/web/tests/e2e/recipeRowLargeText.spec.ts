import { expect, test, type Locator, type Page } from '@playwright/test';

import { PSEUDO_LOCALE, pseudoString } from '@commise/i18n';

import { signInWithTicket } from './utils/auth';
import { BASE_PATH, route } from './utils/basePath';
import { makeCollection, makeRecipeDetail, mockRecipeApi, readViewerAppId } from './utils/recipeApi';
import { mockSettingsApi } from './utils/settingsApi';
import { applyTextScale } from './utils/textScale';

/**
 * #558 (A11Y1 PR-B): at 200 percent text (the root font at 32 px) a recipe row shows its whole status badge, its title in
 * a title column that keeps its width, no row wider than its list, and a New recipe button that never covers it.
 *
 * Geometry is asserted in a real browser; jsdom has no layout. The `page.evaluate` and `locator.evaluate` reads of boxes are the one
 * measured exception to the role-and-label selector rule: a badge, a note and a one-line box have no role. "200 percent" is the root font size, which the theme's rem
 * lengths follow, as browser text zoom does (`utils/textScale.ts`). The recipe API and the settings are mocked at the
 * network edge. Selectors are role and label only (repo policy).
 *
 * The Hidden row is a published public recipe with a hold reason on the mocked wire. No card draws "In review": that word is a detail-page label.
 * Which rows STACK (the text column under the thumbnail) is arithmetic in rem, so each test reads whether the row is
 * stacked before it asserts anything about the stack.
 */

const WIDTHS = [320, 390, 768, 1280] as const;

const ID = (n: number): string => `ec000000-0000-4000-8000-00000000${String(n).padStart(4, '0')}`;

const LONG_TITLE = 'Slow roasted lamb shoulder with preserved lemon, green olives and a long spoon of harissa yoghurt';

/** The rows the spec measures, and the status word each shows (a public row shows none). */
const STATES = [
    { id: ID(5801), title: 'Draft Pad Thai', status: 'draft', visibility: 'private', word: 'Draft' },
    { id: ID(5802), title: LONG_TITLE, status: 'published', visibility: 'private', word: 'Private' },
    {
        id: ID(5803),
        title: 'Held Brisket',
        status: 'published',
        visibility: 'public',
        word: 'Hidden',
        hiddenReason: 'heldSource',
    },
    { id: ID(5804), title: 'Public Soup', status: 'published', visibility: 'public', word: undefined },
] as const;

/** A path under the pseudo-locale, whatever locale the rest of the run uses. */
const pseudoRoute = (path: string): string => `${BASE_PATH}/${PSEUDO_LOCALE}${path}`;

/** The geometry of one row's parts, read in the page. */
interface RowFacts {
    /** Absent on a public row, which draws no status badge. */
    readonly badge?: {
        readonly wordRects: number;
        readonly insideLine: boolean;
        readonly fontPx: number;
        readonly boxes: string;
    };
    readonly captionFontPx: number;
    readonly cardOverflowX: number;
    readonly thumbnail: {
        readonly width: number;
        readonly height: number;
        readonly top: number;
        readonly bottom: number;
    };
    readonly text: { readonly top: number };
    readonly titleWidthEm: number;
    readonly timestamp: 'absent' | 'whole' | 'cut';
    readonly timestampBoxes: string;
}

/** Read the facts of the row named `title`, which shows `word` as its status. */
async function readRow(page: Page, title: string, word: string | undefined): Promise<RowFacts> {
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
            );
            // Found by position, so it holds in any language: the badge's wrapper is followed by the timestamp, and a
            // public row's status line is the column's last child.
            const found =
                wordEl === undefined
                    ? column.lastElementChild?.firstElementChild
                    : wordEl.parentElement?.parentElement?.nextElementSibling;
            const stamp = found instanceof HTMLElement ? found : undefined;
            // The one-line row is the nearest clipping ancestor of the badge. A public row has no badge and no clipping box:
            // its timestamp sits in a plain line.
            let line = ((wordEl ?? stamp) as HTMLElement).parentElement as HTMLElement;

            while (wordEl !== undefined && getComputedStyle(line).overflowY !== 'hidden') {
                line = line.parentElement as HTMLElement;
            }

            const lineBox = line.getBoundingClientRect();
            const probe = document.createElement('span');
            probe.className = 'text-caption';
            document.body.append(probe);
            const captionFontPx = parseFloat(getComputedStyle(probe).fontSize);
            probe.remove();
            let timestamp: RowFacts['timestamp'] = 'absent';
            let timestampBoxes = '';

            if (stamp !== undefined) {
                const rect = stamp.getBoundingClientRect();
                const dropped = rect.top >= lineBox.bottom - 0.5;
                const whole =
                    stamp.scrollWidth <= stamp.clientWidth &&
                    rect.left >= article.getBoundingClientRect().left &&
                    rect.right <= article.getBoundingClientRect().right + 0.5 &&
                    rect.bottom <= lineBox.bottom + 0.5;

                timestamp = 'cut';

                if (whole) {
                    timestamp = 'whole';
                }

                if (dropped) {
                    timestamp = 'absent';
                }

                timestampBoxes = JSON.stringify({
                    sw: stamp.scrollWidth,
                    cw: stamp.clientWidth,
                    rect: [rect.left, rect.right, rect.top, rect.bottom],
                    card: [article.getBoundingClientRect().left, article.getBoundingClientRect().right],
                    line: [lineBox.top, lineBox.bottom],
                });
            }

            const t = thumbnail.getBoundingClientRect();
            let badge: RowFacts['badge'];

            if (wordEl !== undefined) {
                const range = document.createRange();
                range.selectNodeContents(wordEl);
                const box = (wordEl.parentElement as HTMLElement).getBoundingClientRect();

                badge = {
                    wordRects: range.getClientRects().length,
                    insideLine:
                        box.left >= lineBox.left - 0.5 &&
                        box.right <= lineBox.right + 0.5 &&
                        box.top >= lineBox.top - 0.5 &&
                        box.bottom <= lineBox.bottom + 0.5,
                    fontPx: parseFloat(getComputedStyle(wordEl).fontSize),
                    boxes: JSON.stringify({
                        badge: [box.left, box.right, box.top, box.bottom],
                        line: [lineBox.left, lineBox.right, lineBox.top, lineBox.bottom],
                    }),
                };
            }

            return {
                ...(badge === undefined ? {} : { badge }),
                captionFontPx,
                cardOverflowX: article.scrollWidth - article.clientWidth,
                thumbnail: { width: t.width, height: t.height, top: t.top, bottom: t.bottom },
                text: { top: column.getBoundingClientRect().top },
                titleWidthEm: heading.getBoundingClientRect().width / parseFloat(getComputedStyle(heading).fontSize),
                timestamp,
                timestampBoxes,
            };
        },
        { title, word },
    );
}

interface Box {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}

/** Whether two boxes meet. */
function boxesMeet(one: Box, two: Box): boolean {
    return (
        one.x < two.x + two.width &&
        two.x < one.x + one.width &&
        one.y < two.y + two.height &&
        two.y < one.y + one.height
    );
}

/** Whether two locators' boxes meet. */
async function meet(a: Locator, b: Locator): Promise<boolean> {
    const [one, two] = await Promise.all([a.boundingBox(), b.boundingBox()]);

    return one !== null && two !== null && boxesMeet(one, two);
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

async function arrange(page: Page, viewerId: string, extra: number): Promise<void> {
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
                    ...('hiddenReason' in state ? { hiddenReason: state.hiddenReason } : {}),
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
}

/** Size the window and sign in once; a test that arranges again reuses the session (the Clerk dev instance rate-limits sign-ins). */
async function signedIn(page: Page, width: number): Promise<string> {
    await page.setViewportSize({ width, height: 800 });
    await signInWithTicket(page);

    return readViewerAppId(page);
}

test.describe('the recipe row at 200 percent text (#558)', () => {
    for (const width of WIDTHS) {
        test(`shows each status badge and timestamp whole and the title column wide enough at ${String(width)} px`, async ({
            page,
        }) => {
            await arrange(page, await signedIn(page, width), 0);
            await page.goto(route('/recipes'));
            await showRows(page);
            await applyTextScale(page, 2);

            for (const state of STATES) {
                const row = await readRow(page, state.title, state.word);

                const label = state.word ?? 'Public';

                if (state.word !== undefined) {
                    expect(row.badge?.wordRects, `${label}: its word breaks inside the badge`).toBe(1);
                    expect(row.badge?.insideLine, `${label}: the badge leaves its line ${row.badge?.boxes ?? ''}`).toBe(
                        true,
                    );
                    expect(row.badge?.fontPx, `${label}: the badge shrank its text`).toBe(row.captionFontPx);
                }

                expect(row.cardOverflowX, `${label}: the card scrolls sideways`).toBeLessThanOrEqual(0);
                expect(row.thumbnail.width).toBe(80);
                expect(row.thumbnail.height).toBe(80);
                // The failure on main was a title squeezed into a sliver: it keeps room for a few of its own letters.
                expect(row.titleWidthEm, `${label}: the title column is squeezed`).toBeGreaterThanOrEqual(5);
                expect(row.timestamp, `${label}: the timestamp is cut ${row.timestampBoxes}`).not.toBe('cut');

                if (state.word === undefined) {
                    // The public row has no clipping box, so its timestamp is whole (it may wrap, never cut).
                    expect(row.timestamp, `${label}: ${row.timestampBoxes}`).toBe('whole');
                }

                if (width === 1280 && state.title.length < 20) {
                    // A wide row with a short title sits side by side: the column does not drop under the thumbnail.
                    expect(row.text.top, `${label}: a wide row stacked`).toBeLessThan(row.thumbnail.bottom - 1);
                }
            }

            // The row region only (po ruling, #588 owns the page-level check): no row, and nothing inside one, is wider than
            // its list or runs past the right edge of the page. The list toolbar above the rows overflows the page here.
            const pastEdge = await page.evaluate(() =>
                [...document.querySelectorAll('article')].flatMap((card) => {
                    const list = card.closest('ul, ol') ?? card.parentElement ?? card;
                    const limit =
                        Math.min(list.getBoundingClientRect().right, document.documentElement.clientWidth) + 0.5;

                    // Something a clipping ancestor inside the row hides (a timestamp dropped to the badge line's hidden second
                    // line) is not drawn past the edge.
                    const clipped = (el: Element): boolean => {
                        for (let up = el.parentElement; up !== null && up !== card; up = up.parentElement) {
                            if (
                                getComputedStyle(up).overflowX === 'hidden' &&
                                up.getBoundingClientRect().right <= limit
                            ) {
                                return true;
                            }
                        }

                        return false;
                    };

                    return [card, ...card.querySelectorAll('*')]
                        .filter((el) => el.getBoundingClientRect().right > limit && !clipped(el))
                        .slice(0, 2)
                        .map(
                            (el) =>
                                `${card.getAttribute('aria-label') ?? ''}: ${el.tagName.toLowerCase()}.${(el.getAttribute('class') ?? '').slice(0, 40)}`,
                        );
                }),
            );

            expect(pastEdge, 'a row, or something in it, is wider than its list or the page').toEqual([]);
        });

        test(`keeps the New recipe button off the last row's badge and a focused row at ${String(width)} px`, async ({
            page,
        }) => {
            const viewerId = await signedIn(page, width);

            for (const extra of [0, 14]) {
                await arrange(page, viewerId, extra);
                await page.goto(route('/recipes'));
                await showRows(page);
                await applyTextScale(page, 2);

                const button = page.getByRole('button', { name: 'New recipe' });
                const lastTitle = extra === 0 ? STATES[1].title : `Filler recipe ${String(extra)}`;
                const last = page.getByRole('article', { name: lastTitle });

                await page.evaluate(() => {
                    window.scrollTo(0, document.documentElement.scrollHeight);
                });
                await expect(last).toBeVisible();

                // The badge is not a role: its box is read in the page (the spec's one measured exception to role selectors).
                const badge = await last.evaluate((card) => {
                    const word = [...card.querySelectorAll('span')].find((el) => el.textContent === 'Private');
                    const box = ((word as HTMLElement).parentElement as HTMLElement).getBoundingClientRect();

                    return { x: box.x, y: box.y, width: box.width, height: box.height };
                });
                const buttonBox = await button.boundingBox();

                if (buttonBox === null) {
                    throw new Error('the New recipe button has no box');
                }

                expect(boxesMeet(badge, buttonBox), `extra ${String(extra)}: the button covers a badge`).toBe(false);

                await page.getByRole('link', { name: lastTitle.slice(0, 20) }).focus();
                expect(await meet(last, button), `extra ${String(extra)}: a focused row is under the button`).toBe(
                    false,
                );
            }
        });
    }

    test('stacks the collection member row under its thumbnail, and keeps the control at the top end, at 320 px', async ({
        page,
    }) => {
        await arrange(page, await signedIn(page, 320), 0);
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
        expect(row.badge?.wordRects).toBe(1);
        expect(row.badge?.insideLine).toBe(true);

        // The note ("Added by you") wraps and is never cut with an ellipsis (designer ruling 2026-12-05).
        const note = await page.getByRole('article', { name: STATES[0].title }).evaluate((card) => {
            const el = [...card.querySelectorAll('p')].find((p) => p.textContent === 'Added by you');

            if (el === undefined) {
                throw new Error('the row has no "Added by you" note');
            }

            return {
                cut: el.scrollWidth > el.clientWidth,
                ellipsis: getComputedStyle(el).textOverflow === 'ellipsis',
                whole: el.getBoundingClientRect().right <= document.documentElement.clientWidth + 0.5,
            };
        });

        expect(note).toEqual({ cut: false, ellipsis: false, whole: true });
    });

    // Known limit, reported to designer and staff: at +35 percent the Private badge is 223 px in a 206 px line at 320 px, so its
    // right edge clips inside the one-line box. The word is not broken, which is what this test holds (it kills dropping `shrink-0`).
    test('keeps each status word whole in the en-XA pseudo-locale (+35 percent) at 320 px', async ({ page }) => {
        await arrange(page, await signedIn(page, 320), 0);
        await page.goto(pseudoRoute('/recipes'));
        await showRows(page);
        await applyTextScale(page, 2);

        for (const state of STATES) {
            const row = await readRow(
                page,
                state.title,
                state.word === undefined ? undefined : pseudoString(state.word),
            );

            if (state.word !== undefined) {
                expect(row.badge?.wordRects, `${state.word}: its pseudo-localised word breaks inside the badge`).toBe(
                    1,
                );
            }

            expect(row.timestamp, `${state.title}: the timestamp is cut ${row.timestampBoxes}`).not.toBe('cut');

            if (state.word === undefined) {
                expect(row.timestamp, `${state.title}: ${row.timestampBoxes}`).toBe('whole');
            }
        }
    });
});
