import { expect, test, type Locator, type Page } from '@playwright/test';

import { PSEUDO_LOCALE, pseudoString } from '@commise/i18n';
import { contrastRatio } from '@commise/test-utils';

import { BASE_PATH, route } from './utils/basePath';
import { SOURCES } from './utils/dataSourcesFixture';
import { mockFoodApi } from './utils/foodApi';
import { applyTextScale } from './utils/textScale';

/**
 * 003A-DATASOURCES2: the floating glass header of a public web page, on `/legal/sources` without a session. What only a
 * laid-out browser can say: that it stays, that its words can be read over anything, that it is solid where glass is not
 * wanted, and that large text makes it leave with the page. The food read is stubbed, so this proves the page, never a
 * deploy. Selectors are by role; a box or a style is read inside the page.
 */

test.use({ storageState: { cookies: [], origins: [] } });

/** Enough cards that the page scrolls at every width here. */
const LONG_LIST = {
    sources: Array.from({ length: 6 }, (_, copy) =>
        SOURCES.sources.map((source) => ({ ...source, id: `${source.id}-${String(copy)}` })),
    ).flat(),
};

/** The address of the page in the pseudo-locale: longer words, accented. */
const PSEUDO_PATH = `${BASE_PATH}/${PSEUDO_LOCALE}/legal/sources`;

/**
 * Opens the public page at a size, and waits for its list.
 *
 * @sideEffect Stubs the food routes, sizes the window and navigates.
 */
async function open(page: Page, width: number, height = 800, pseudo = false): Promise<void> {
    await mockFoodApi(page);
    await page.route('**/api/v1/foods/sources', (request) => request.fulfill({ json: LONG_LIST }));
    await page.setViewportSize({ width, height });
    await page.goto(pseudo ? PSEUDO_PATH : route('/legal/sources'));
    await expect(page.getByRole('main').getByRole('region').first()).toBeVisible();
}

/** One box, in window pixels. */
interface Box {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}

/** The boxes of the capsule and of its four parts, and what the capsule's style says. */
interface Header {
    readonly capsule: Box;
    readonly radius: number;
    /** The logo, the name, "Sign in" and "Create account". */
    readonly parts: readonly Box[];
    readonly filtered: number;
    readonly filter: string;
    readonly groundAlpha: number;
    readonly outlineWidth: number;
    readonly shadow: string;
    readonly inkColors: readonly string[];
    readonly cut: boolean;
    readonly sideways: boolean;
}

/** Reads the header as it is now drawn. */
function readHeader(page: Page): Promise<Header> {
    return page.getByRole('banner').evaluate((capsule) => {
        const boxOf = (element: Element): Box => {
            const { x, y, width, height } = element.getBoundingClientRect();

            return { x, y, width, height };
        };

        const [home, signIn, create] = [...capsule.querySelectorAll('a')];

        const [logo, name] = [...home.children];
        const words = [name, signIn.firstElementChild, create.firstElementChild];
        const style = getComputedStyle(capsule);
        const alpha = /rgba?\([^,]+,[^,]+,[^,]+(?:,\s*([\d.]+))?\)/u.exec(style.backgroundColor);

        return {
            capsule: boxOf(capsule),
            radius: Number.parseFloat(style.borderTopLeftRadius),
            parts: [logo, ...words].map((part) => {
                if (part === null) {
                    throw new Error('A part of the header is missing.');
                }

                return boxOf(part);
            }),
            filtered: [...document.querySelectorAll('*')].filter(
                (element) => getComputedStyle(element).backdropFilter !== 'none',
            ).length,
            filter: style.backdropFilter,
            groundAlpha: alpha === null ? 1 : Number.parseFloat(alpha.at(1) ?? '1'),
            outlineWidth: style.outlineStyle === 'none' ? 0 : Number.parseFloat(style.outlineWidth),
            shadow: style.boxShadow,
            inkColors: [
                getComputedStyle(logo).backgroundColor,
                ...[home, signIn, create].map((link) => getComputedStyle(link).color),
            ],
            cut: [home, signIn, create].some((link) => link.scrollWidth > link.clientWidth + 1),
            sideways: document.documentElement.scrollWidth > window.innerWidth,
        };
    });
}

/** Whether the logo, the name and both links stand on one line, judged from their boxes alone. */
function inOneRow(parts: readonly Box[]): boolean {
    const top = Math.max(...parts.map((part) => part.y));
    const bottom = Math.min(...parts.map((part) => part.y + part.height));

    return top < bottom;
}

/** The middle of a box. */
const middleOf = (box: Box): { readonly x: number; readonly y: number } => ({
    x: box.x + box.width / 2,
    y: box.y + box.height / 2,
});

/**
 * The colors of a row of window pixels, as the browser painted them.
 *
 * @sideEffect Takes a screenshot and decodes it inside the page.
 */
async function pixels(page: Page, x: number, y: number, width = 1): Promise<readonly string[]> {
    const shot = await page.screenshot({ clip: { x: Math.round(x), y: Math.round(y), width, height: 1 } });

    return page.evaluate(
        async ({ base64, count }) => {
            const image = new Image();

            image.src = `data:image/png;base64,${base64}`;
            await image.decode();
            const canvas = document.createElement('canvas');

            canvas.width = count;
            canvas.height = 1;
            const context = canvas.getContext('2d');

            context?.drawImage(image, 0, 0, count, 1, 0, 0, count, 1);
            const data = context?.getImageData(0, 0, count, 1).data;

            return Array.from({ length: count }, (_, at) => {
                const [red, green, blue] = [0, 1, 2].map((channel) => String(data?.[at * 4 + channel]));

                return `rgb(${red}, ${green}, ${blue})`;
            });
        },
        { base64: shot.toString('base64'), count: width },
    );
}

/** Paints a box of the test's own behind the header, at the capsule's middle line. */
function paintBehind(page: Page, background: string): Promise<void> {
    return page.getByRole('banner').evaluate((capsule, paint) => {
        const box = capsule.getBoundingClientRect();
        const under = document.querySelector('[data-under]') ?? document.createElement('div');

        under.setAttribute('data-under', '');
        under.setAttribute(
            'style',
            `position:fixed;z-index:1;left:0;right:0;top:${String(box.top - 20)}px;height:${String(box.height + 40)}px;background:${paint}`,
        );
        capsule.before(under);
    }, background);
}

/** Takes away a style that the test added. */
const removeStyle = (style: Awaited<ReturnType<Page['addStyleTag']>>): Promise<void> =>
    style.evaluate((element) => {
        element.parentNode?.removeChild(element);
    });

/** Doubles the root font, as zoom of text alone does, and answers the style so that it can be taken away. */
const largeRootFont = (page: Page): ReturnType<Page['addStyleTag']> =>
    page.addStyleTag({ content: 'html { font-size: 200% !important; }' });

test.describe('the public header over the page', () => {
    for (const width of [390, 768]) {
        test(`AE1: at ${String(width)} it stays, is one filtered part, and shows what passes under it`, async ({
            page,
        }) => {
            await open(page, width);
            const before = await readHeader(page);

            await page.mouse.wheel(0, 400);
            await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(300);
            const after = await readHeader(page);

            expect(after.capsule).toEqual(before.capsule);
            expect(after.filtered).toBe(1);

            // The empty glass between the name and "Sign in".
            const [, name, signIn] = after.parts;
            const x = (name.x + name.width + signIn.x) / 2;
            const { y } = middleOf(after.capsule);

            await paintBehind(page, '#c00');
            const [overRed] = await pixels(page, x, y);
            await paintBehind(page, '#00c');
            const [overBlue] = await pixels(page, x, y);

            expect(overRed).not.toBe(overBlue);

            // A hard edge under the glass is spread by the blur.
            await paintBehind(page, `linear-gradient(90deg, #000 ${String(x)}px, #fff ${String(x)}px)`);
            const strip = await pixels(page, x - 20, y, 40);
            const ends = new Set([strip[0], strip.at(-1)]);

            expect(strip.filter((color) => !ends.has(color)).length).toBeGreaterThanOrEqual(8);
        });
    }

    test('R7: with less motion the fade has no transition', async ({ page }) => {
        const duration = (): Promise<string> =>
            page.evaluate(() => {
                const fade = document.querySelector('[data-public-fade]');

                return fade === null ? 'no fade' : getComputedStyle(fade).transitionDuration;
            });

        await open(page, 390);
        expect(await duration()).toBe('0.2s');
        await page.emulateMedia({ reducedMotion: 'reduce' });
        expect(await duration()).toBe('0s');
    });
});

/** Black, white and the six pure colors: the hardest even grounds. */
const GROUNDS = ['#000', '#fff', '#f00', '#0f0', '#00f', '#ff0', '#0ff', '#f0f'];

test.describe('the public header’s contrast (AE2)', () => {
    for (const colorScheme of ['light', 'dark'] as const) {
        test(`${colorScheme}: words, logo, focus line and pressed word over every ground, at the top and scrolled`, async ({
            page,
        }) => {
            test.slow();
            await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
            await open(page, 390);
            const links = await page.getByRole('banner').getByRole('link').all();

            for (const scrolled of [false, true]) {
                await scrollAndAwaitFade(page, scrolled);

                for (const ground of GROUNDS) {
                    await expectReadableOver(page, ground, scrolled, links);
                }
            }
        });
    }
});

/**
 * Scrolls to the top or well down the page, and waits for the fade to say the same.
 *
 * @sideEffect Scrolls the window.
 */
async function scrollAndAwaitFade(page: Page, scrolled: boolean): Promise<void> {
    await page.evaluate(
        (top) => {
            window.scrollTo(0, top);
        },
        scrolled ? 400 : 0,
    );

    await expect
        .poll(() =>
            page.evaluate(() => document.querySelector('[data-public-fade]')?.getAttribute('data-scrolled') ?? null),
        )
        .toBe(String(scrolled));
}

/**
 * The painted box is really under the header: the page beside the capsule has its color.
 *
 * @sideEffect Takes a screenshot.
 */
async function expectGroundBehind(page: Page, header: Header, ground: string, where: string): Promise<void> {
    const [beside] = await pixels(page, header.capsule.x - 4, middleOf(header.capsule).y);

    // Not exactly the ground: the capsule's own shadow falls there. A card over it would be far off.
    expect(contrastRatio(beside, ground), `the ground itself, ${where}`).toBeLessThan(1.2);
}

/**
 * Each part of the header reads against what is mixed behind it. The caller has hidden the words.
 *
 * @sideEffect Takes screenshots.
 */
async function expectPartsRead(page: Page, header: Header, where: string): Promise<void> {
    for (const [index, part] of header.parts.entries()) {
        const { x, y } = middleOf(part);
        const [mixed] = await pixels(page, x, y);

        expect(
            contrastRatio(header.inkColors[index], mixed),
            `part ${String(index)} over ${where}`,
        ).toBeGreaterThanOrEqual(index === 0 ? 3 : 4.5);
    }
}

/**
 * Over one ground: the ground is really there, each part of the header reads against it, and over black and white so
 * do the focus line and the pressed word of each link.
 *
 * @sideEffect Paints behind the header, adds and removes a style, and focuses and presses the links.
 */
async function expectReadableOver(
    page: Page,
    ground: string,
    scrolled: boolean,
    links: readonly Locator[],
): Promise<void> {
    const where = `${ground}, ${scrolled ? 'scrolled' : 'at the top'}`;

    await paintBehind(page, ground);
    const header = await readHeader(page);

    if (!scrolled) {
        await expectGroundBehind(page, header, ground, where);
    }

    const hide = await page.addStyleTag({
        content:
            'header a, header a > span { color: transparent !important; } header a > span[aria-hidden] { visibility: hidden; }',
    });

    await expectPartsRead(page, header, where);

    if (ground === '#000' || ground === '#fff') {
        for (const [index, link] of links.entries()) {
            await expectFocusAndPress(page, link, header.inkColors[index + 1], where);
        }
    }

    await removeStyle(hide);
}

/**
 * A link's focus line reads against the glass beside it, and its word against the pressed shape behind it.
 *
 * @sideEffect Focuses the link, and holds the pointer down on it.
 */
async function expectFocusAndPress(page: Page, link: Locator, ink: string, where: string): Promise<void> {
    const word = link.locator('span:not([aria-hidden])');

    await link.focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    const line = await link.evaluate((element) => getComputedStyle(element).outlineColor);
    const box = await link.boundingBox();
    const [beside] = await pixels(page, (box?.x ?? 0) + (box?.width ?? 0) / 2, (box?.y ?? 0) + 5);

    expect(contrastRatio(line, beside), `focus line over ${where}`).toBeGreaterThanOrEqual(3);
    await link.blur();

    const inside = await word.boundingBox();
    const centre = middleOf(inside ?? { x: 0, y: 0, width: 0, height: 0 });

    await page.mouse.move(centre.x, centre.y);
    await page.mouse.down();
    const [pressed] = await pixels(page, centre.x, centre.y);

    // Away before the release, so the press follows no link.
    await page.mouse.move(1, 700);
    await page.mouse.up();

    expect(contrastRatio(ink, pressed), `pressed word over ${where}`).toBeGreaterThanOrEqual(4.5);
}

/** The four ways a reader gets a solid header, and how each is asked for. */
const SOLID = [
    {
        name: 'less transparency',
        ask: async (page: Page, colorScheme: string): Promise<void> => {
            const session = await page.context().newCDPSession(page);

            // Both in one call: a second call would drop the theme that the first one set.
            await session.send('Emulation.setEmulatedMedia', {
                features: [
                    { name: 'prefers-reduced-transparency', value: 'reduce' },
                    { name: 'prefers-color-scheme', value: colorScheme },
                ],
            });
        },
        outline: 0,
        shadow: true,
    },
    {
        name: 'more contrast',
        ask: (page: Page): Promise<void> => page.emulateMedia({ contrast: 'more' }),
        outline: 1,
        shadow: false,
    },
    {
        name: 'a contrast theme',
        ask: (page: Page): Promise<void> => page.emulateMedia({ forcedColors: 'active' }),
        outline: 1,
        shadow: false,
    },
    {
        name: 'a browser with no filter',
        ask: async (page: Page): Promise<void> => {
            await page.route('**/*.css', async (intercepted) => {
                const response = await intercepted.fetch();
                const sheet = await response.text();
                const without = sheet.replace(
                    /@supports[^{]*backdrop-filter[^{]*\{/gu,
                    '@supports (display:none-such){',
                );

                await intercepted.fulfill({ response, body: without });
            });
        },
        outline: 0,
        shadow: true,
    },
] as const;

test.describe('the solid header (AE3)', () => {
    for (const colorScheme of ['light', 'dark'] as const) {
        for (const solid of SOLID) {
            test(`${colorScheme}, ${solid.name}: solid, in the same box`, async ({ page }) => {
                await page.emulateMedia({ colorScheme });
                await open(page, 390);
                const glass = await readHeader(page);

                expect(glass.filter).not.toBe('none');
                await solid.ask(page, colorScheme);
                await page.reload();
                await expect(page.getByRole('main').getByRole('region').first()).toBeVisible();
                const header = await readHeader(page);

                expect(
                    await page.evaluate(
                        (scheme) => matchMedia(`(prefers-color-scheme: ${scheme})`).matches,
                        colorScheme,
                    ),
                ).toBe(true);
                expect(header.filter).toBe('none');
                expect(header.groundAlpha).toBe(1);
                expect(header.capsule).toEqual(glass.capsule);
                expect(header.outlineWidth).toBe(solid.outline);
                expect(header.shadow !== 'none').toBe(solid.shadow);
                expect(header.inkColors[0]).not.toBe('rgba(0, 0, 0, 0)');

                if (solid.name === 'a contrast theme') {
                    // The logo and the words both take the system's link color, and focus its highlight.
                    expect(header.inkColors[0]).toBe(header.inkColors[1]);
                    await page.keyboard.press('Tab');
                    const focused = page.getByRole('banner').locator(':focus');

                    expect(await focused.evaluate((link) => getComputedStyle(link).outlineColor)).toBe(
                        await page.evaluate(() => {
                            const probe = document.createElement('span');

                            probe.style.color = 'Highlight';
                            document.body.append(probe);
                            const color = getComputedStyle(probe).color;

                            probe.remove();

                            return color;
                        }),
                    );
                }
            });
        }
    }
});

test.describe('the public header’s sizes (AE4)', () => {
    for (const width of [320, 390, 640, 768, 1000, 1280]) {
        test(`at ${String(width)} the logo has its height and each link room for a finger`, async ({ page }) => {
            await open(page, width);
            const header = await readHeader(page);

            expect(header.parts[0]?.height).toBeCloseTo(width < 640 ? 30 : 34, 1);

            for (const link of await page.getByRole('banner').getByRole('link').all()) {
                expect((await link.boundingBox())?.height).toBeGreaterThanOrEqual(44);
            }

            if (width === 1280) {
                expect(header.capsule).toEqual({ x: 60, y: 12, width: 1160, height: 56 });
                expect(
                    await page
                        .getByRole('banner')
                        .evaluate((capsule) => capsule.parentElement?.getBoundingClientRect().top),
                ).toBe(0);
                await applyTextScale(page, 2);
                const large = await readHeader(page);

                expect(inOneRow(large.parts)).toBe(true);
                expect(large.parts[0]?.height).toBeCloseTo(44, 1);
            }
        });
    }

    test('at 320 with longer words it stands in two rows, the logo still 30', async ({ page }) => {
        await open(page, 320, 800, true);
        await expect(page.getByRole('link', { name: pseudoString('Create account') })).toBeVisible();
        const header = await readHeader(page);

        expect(inOneRow(header.parts)).toBe(false);
        expect(header.parts[0]?.height).toBeCloseTo(30, 1);
    });
});

const cardAt = (page: Page, card: number): Locator => page.getByRole('main').getByRole('region').nth(card);

/** The top and bottom of an element in the window. */
const edges = (target: Locator): Promise<{ readonly top: number; readonly bottom: number }> =>
    target.evaluate((element) => {
        const { top, bottom } = element.getBoundingClientRect();

        return { top, bottom };
    });

/** Where the window has scrolled to. */
const scrollY = (page: Page): Promise<number> => page.evaluate(() => window.scrollY);

test.describe('room for focus and taps (AE5)', () => {
    test('Shift+Tab onto a link that lies under the capsule brings it out whole', async ({ page }) => {
        await open(page, 390, 640);
        const card = cardAt(page, 2);
        const first = card.getByRole('link').first();
        const second = card.getByRole('link').nth(1);

        await second.focus();
        const capsule = await edges(page.getByRole('banner'));
        const link = await edges(first);

        await page.evaluate(
            (by) => {
                window.scrollBy(0, by);
            },
            link.top - capsule.top - 8,
        );
        const under = await edges(first);

        expect(under.top).toBeGreaterThanOrEqual(capsule.top);
        expect(under.bottom).toBeLessThanOrEqual(capsule.bottom);

        await page.keyboard.press('Shift+Tab');

        await expect(first).toBeFocused();
        expect((await edges(first)).top).toBeGreaterThanOrEqual((await edges(page.getByRole('banner'))).bottom);
    });

    test('a title that takes focus on a scrolled page stands below the capsule', async ({ page }) => {
        await open(page, 390, 640);
        const title = page.getByRole('heading', { level: 1 });

        await page.evaluate(() => {
            window.scrollTo(0, 100);
        });
        expect((await edges(title)).top).toBeLessThan((await edges(page.getByRole('banner'))).bottom);
        await title.focus();

        expect((await edges(title)).top).toBeGreaterThanOrEqual((await edges(page.getByRole('banner'))).bottom);
    });

    test('the capsule takes the taps on its own glass, and none outside it', async ({ page }) => {
        await open(page, 390);
        await page.mouse.wheel(0, 400);
        const { capsule } = await readHeader(page);
        const hits = (x: number, y: number): Promise<boolean> =>
            page.getByRole('banner').evaluate((header, at) => header.contains(document.elementFromPoint(at.x, at.y)), {
                x,
                y,
            });
        const middle = middleOf(capsule);

        expect(await hits(middle.x, capsule.y + 2)).toBe(true);

        for (const [x, y] of [
            [middle.x, capsule.y - 1],
            [middle.x, capsule.y + capsule.height + 1],
            [capsule.x - 1, middle.y],
            [capsule.x + capsule.width + 1, middle.y],
        ] as const) {
            expect(await hits(x, y), `${String(x)},${String(y)}`).toBe(false);
        }

        // A tap below the capsule reaches the page: a probe there is what takes it.
        const below = { x: middle.x, y: capsule.y + capsule.height + 12 };
        const tapped = await page.evaluateHandle(() => {
            const got = { page: false };

            document.addEventListener(
                'click',
                (event) => {
                    got.page = event.target instanceof Element && event.target.closest('main') !== null;
                },
                { capture: true, once: true },
            );

            return got;
        });

        await page.mouse.click(below.x, below.y);
        expect(await tapped.evaluate((got) => got.page)).toBe(true);
        const address = page.url();

        await page.mouse.click(middle.x, capsule.y + 2);
        expect(page.url()).toBe(address);
    });

    test('Shift+Tab into the capsule and Tab inside it do not move the page', async ({ page }) => {
        await open(page, 390, 640);
        await page.getByRole('main').getByRole('link').first().focus();
        await page.mouse.wheel(0, 900);
        await expect.poll(() => scrollY(page)).toBeGreaterThanOrEqual(600);
        // The wheel can still move the page: take the place once two reads agree.
        let at = -1;

        await expect
            .poll(async () => {
                const before = at;

                at = await scrollY(page);

                return at === before;
            })
            .toBe(true);

        for (const key of ['Shift+Tab', 'Shift+Tab', 'Tab']) {
            await page.keyboard.press(key);
            await expect(page.getByRole('banner').locator(':focus')).toHaveCount(1);
            expect(await scrollY(page), key).toBe(at);
        }
    });
});

/** What AE6 asks of one drawing: whole words, nothing over anything, and pinned only with one row. */
async function expectShape(page: Page, where: string): Promise<boolean> {
    await page.evaluate(() => {
        window.scrollTo(0, 0);
    });
    // The page marks the row after it is drawn: wait until the mark agrees with the boxes, then read.
    await expect
        .poll(
            async () =>
                (await page.getByRole('banner').getAttribute('data-one-row')) ===
                String(inOneRow((await readHeader(page)).parts)),
            { message: `the mark follows the boxes, ${where}` },
        )
        .toBe(true);
    const header = await readHeader(page);
    const oneRow = inOneRow(header.parts);
    const { capsule, parts } = header;

    for (const [index, part] of parts.entries()) {
        for (const other of parts.slice(index + 1)) {
            const apart =
                part.x + part.width <= other.x + 0.5 ||
                other.x + other.width <= part.x + 0.5 ||
                part.y + part.height <= other.y + 0.5 ||
                other.y + other.height <= part.y + 0.5;

            expect(apart, `overlap of ${JSON.stringify(part)} and ${JSON.stringify(other)}, ${where}`).toBe(true);
        }
    }

    const [logo] = parts;
    const radius = Math.min(header.radius, capsule.height / 2, capsule.width / 2);

    for (const [x, y] of [
        [logo.x, logo.y],
        [logo.x, logo.y + logo.height],
    ] as const) {
        const dx = Math.max(capsule.x + radius - x, 0);
        const dy = Math.max(capsule.y + radius - y, y - (capsule.y + capsule.height - radius), 0);

        expect(Math.hypot(dx, dy), `logo past the round shape, ${where}`).toBeLessThanOrEqual(radius + 0.5);
    }

    expect(header.cut, `cut word, ${where}`).toBe(false);
    expect(header.sideways, `sideways scroll, ${where}`).toBe(false);

    await page.evaluate(() => {
        window.scrollTo(0, 600);
    });
    await expect
        .poll(async () => (await readHeader(page)).capsule.y >= 0, { message: `pinned iff one row, ${where}` })
        .toBe(oneRow);

    return oneRow;
}

/** The room a control in the page keeps above itself when it takes focus. */
const roomForFocus = (page: Page): Promise<string> =>
    page.getByRole('heading', { level: 1 }).evaluate((title) => getComputedStyle(title).scrollMarginTop);

test.describe('large text and narrow windows (AE6)', () => {
    for (const [language, pseudo] of [
        ['en', false],
        [PSEUDO_LOCALE, true],
    ] as const) {
        test(`${language}: every width and text size keeps its words, and only one row stays`, async ({ page }) => {
            test.slow();
            await open(page, 320, 800, pseudo);
            const session = await page.context().newCDPSession(page);

            for (const width of [320, 390, 768, 1280]) {
                await page.setViewportSize({ width, height: 800 });

                for (const percent of [100, 125, 150, 175, 200]) {
                    await session.send('Page.setFontSizes', { fontSizes: { standard: (16 * percent) / 100 } });
                    await expect
                        .poll(() => page.evaluate(() => getComputedStyle(document.documentElement).fontSize))
                        .toBe(`${String((16 * percent) / 100)}px`);
                    await expectShape(page, `${String(width)} at ${String(percent)}%`);
                }

                // The second way to large text: the root font alone, as page zoom of text does.
                await session.send('Page.setFontSizes', { fontSizes: { standard: 16 } });
                const style = await largeRootFont(page);

                await expectShape(page, `${String(width)} at a root font of 200%`);
                await removeStyle(style);
            }
        });
    }

    test('an open page follows its text size and its height without a reload', async ({ page }) => {
        await open(page, 390);
        const room = await roomForFocus(page);

        expect(await expectShape(page, 'at first')).toBe(true);
        const style = await largeRootFont(page);

        expect(await expectShape(page, 'large')).toBe(false);
        expect(await roomForFocus(page)).toBe('0px');
        await removeStyle(style);
        expect(await expectShape(page, 'small again')).toBe(true);
        expect(await roomForFocus(page)).toBe(room);

        await page.setViewportSize({ width: 390, height: 319 });
        await page.evaluate(() => {
            window.scrollTo(0, 600);
        });
        await expect.poll(async () => (await readHeader(page)).capsule.y).toBeLessThan(0);
        expect(await roomForFocus(page)).toBe('0px');

        await page.setViewportSize({ width: 390, height: 320 });
        await expect.poll(async () => (await readHeader(page)).capsule.y).toBeGreaterThanOrEqual(0);
    });
});
