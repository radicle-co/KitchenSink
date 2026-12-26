import { PSEUDO_LOCALE } from '@commise/i18n';
import { expect, test, type Locator, type Page } from '@playwright/test';

import { signInWithTicket } from './utils/auth';
import { BASE_PATH, route } from './utils/basePath';
import { makeRecipeDetail, mockRecipeApi, readViewerAppId } from './utils/recipeApi';

/**
 * The cooking alarm in a real browser (S3a U5b): a ring opens the Stop dialog and the sound plays only once the cook has
 * tapped Start (the prime), Stop ends it, and the dialog takes a click at its centre over an open Ingredients sheet.
 *
 * Playwright's headless Chromium plays audio with no tap whatever the autoplay flag says (measured: with
 * `--autoplay-policy=user-gesture-required` and with `--mute-audio` dropped, `play()` still resolved). So this spec makes
 * the policy itself: `HTMLMediaElement.play` rejects with `NotAllowedError` until the page has had a trusted
 * pointer or key event (a real tap, as the spec's clicks are; `navigator.userActivation` reports activation here with
 * no tap, measured). It proves the app asks for
 * sound only after the Start tap; it cannot prove iOS Safari's per-element unlock, which E2E-WRAP checks on a phone.
 * `window.Audio` is wrapped to record each element the app builds. The recipe API is
 * mocked (`mockRecipeApi`), and the fake clock steps past the timer.
 */

const RECIPE_ID = 'c0000000-0000-4000-8000-0000000000b1';
// The offer reads the step's stored length, so step 2 carries 20 minutes.
const STEPS = ['Chop the onion.', 'Roast it for 20 min.', 'Serve.'].map((instruction, index) => ({
    stepNumber: index + 1,
    instruction,
    ...(index === 1 ? { timerSeconds: 1200 } : {}),
}));
const MINUTE_MS = 60_000;

test.use({ viewport: { width: 390, height: 844 } });

/** Make `play()` refuse until the page has had a user activation, as a strict autoplay policy does. */
async function strictAutoplay(page: Page): Promise<void> {
    await page.addInitScript(() => {
        // The original is called back with `.call(this)` below, so it is never used detached from its element.
        // eslint-disable-next-line @typescript-eslint/unbound-method
        const play = HTMLMediaElement.prototype.play;
        let tapped = false;

        // Playwright's pages report a user activation without any tap (measured), so the record is the spec's own:
        // a trusted pointer or key event, which only a real input (the spec's click) produces.
        for (const type of ['pointerdown', 'keydown']) {
            window.addEventListener(
                type,
                (event) => {
                    tapped ||= event.isTrusted;
                },
                true,
            );
        }

        HTMLMediaElement.prototype.play = function strictPlay(this: HTMLMediaElement) {
            if (!tapped) {
                return Promise.reject(new DOMException('play() needs a user gesture first', 'NotAllowedError'));
            }

            return play.call(this);
        };
    });
}

interface OpenOptions {
    /** The browser's own default font size doubles, as a cook's 200% text setting does (window rem queries follow it). */
    readonly largeText?: boolean;
    /** The `en-XA` pseudo-locale: every label is about 35% longer, accented. */
    readonly pseudo?: boolean;
    /** Step 2's text, when a case needs a long quote; it keeps step 2's 20 minute timer. */
    readonly stepTwo?: string;
}

/** Sets the browser's default (standard) font size before navigation, which media-query rem and `html` rem both follow. */
async function setBrowserFontSize(page: Page, px: number): Promise<void> {
    const session = await page.context().newCDPSession(page);

    await session.send('Page.setFontSizes', { fontSizes: { standard: px } });
}

/**
 * Presses a button with the keyboard. At a short window and 200% text the page's own chrome can cover a control (that
 * screen's business, not this spec's), so a click would wait for room; a key press is still a trusted event.
 */
async function pressWithKey(page: Page, name: string | RegExp): Promise<void> {
    await page.getByRole('button', { name }).focus();
    await page.keyboard.press('Enter');
}

/** The number of text lines a control's label occupies: a wrapped label has text boxes at more than one top. */
const labelLines = (control: Locator): Promise<number> =>
    control.evaluate((element) => {
        const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        const tops = new Set<number>();

        for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
            const range = document.createRange();

            range.selectNodeContents(node);

            for (const rect of range.getClientRects()) {
                if (rect.width > 0) {
                    tops.add(Math.round(rect.top));
                }
            }
        }

        return tops.size;
    });

async function openCooking(page: Page, options: OpenOptions = {}): Promise<void> {
    if (options.largeText === true) {
        await setBrowserFontSize(page, 32);
    }

    await strictAutoplay(page);
    await page.addInitScript(() => {
        const made: HTMLAudioElement[] = [];
        const Original = window.Audio;
        Object.assign(window, { __alarmAudio: made });
        // The page calls `new Audio(src)`: a subclass of the real constructor that records each element it builds.
        window.Audio = class extends Original {
            constructor(src?: string) {
                super(src);
                made.push(this);
            }
        };
    });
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
        recipes: [
            makeRecipeDetail({
                id: RECIPE_ID,
                ownerId: viewerId,
                title: 'Roast',
                steps: STEPS.map((step) =>
                    step.stepNumber === 2 && options.stepTwo !== undefined
                        ? { ...step, instruction: options.stepTwo }
                        : step,
                ),
            }),
        ],
    });
    await page.clock.install();

    const pseudo = options.pseudo === true;

    await page.goto(
        pseudo ? `${BASE_PATH}/${PSEUDO_LOCALE}/recipes/${RECIPE_ID}/cook` : route(`/recipes/${RECIPE_ID}/cook`),
    );
    // A key press before hydration is lost, and `focus()` does not wait for it: press again until its effect shows.
    // Next step is not idempotent, so a press is made only while the page is still on step 1.
    const time = page.getByRole('button', { name: pseudo ? /Tímé/u : 'Time 20 min' });

    await expect(async () => {
        if (!(await time.isVisible())) {
            await pressWithKey(page, pseudo ? /Ñéxt śtép.*2/u : 'Next step, step 2');
        }

        await expect(time).toBeVisible({ timeout: 1000 });
    }).toPass();
    await pressWithKey(page, pseudo ? /Tímé/u : 'Time 20 min');
}

/** The state of the alarm element the app built: undefined while none exists. */
const alarmPaused = (page: Page): Promise<boolean | undefined> =>
    page.evaluate(() => {
        const made: unknown = Reflect.get(window, '__alarmAudio');

        return Array.isArray(made) && made[0] instanceof HTMLAudioElement ? made[0].paused : undefined;
    });

/** A 160 grapheme doneness sentence that states a range, so the alarm quotes it and adds the range note. */
const LONG_STEP =
    'Roast the seasoned lamb chops with the garlic and oregano and lemons in hot oven on a wide and very heavy tray ' +
    'for 20 to 25 minutes, until the juices run clear.';

/** How far the box of `element` sits outside `container`, in px: 0 when it is inside it. */
async function overflowOf(element: Locator, container: Locator): Promise<number> {
    const inner = await element.boundingBox();
    const outer = await container.boundingBox();

    if (inner === null || outer === null) {
        return Number.POSITIVE_INFINITY;
    }

    return Math.max(
        outer.y - inner.y,
        inner.y + inner.height - (outer.y + outer.height),
        outer.x - inner.x,
        inner.x + inner.width - (outer.x + outer.width),
        0,
    );
}

/** How many of the quote's first two line boxes lie inside the words region, on open. */
const quoteLinesInView = (words: Locator): Promise<number> =>
    words.getByText(/From the step:/u).evaluate((quote) => {
        const range = document.createRange();

        range.selectNodeContents(quote);

        const tops = new Map<number, number>();

        for (const rect of range.getClientRects()) {
            tops.set(Math.round(rect.top), Math.max(rect.bottom, tops.get(Math.round(rect.top)) ?? 0));
        }

        const clip = quote.closest('[role="region"]')?.getBoundingClientRect();

        return [...tops.entries()]
            .sort(([a], [b]) => a - b)
            .slice(0, 2)
            .filter(([top, bottom]) => top >= (clip?.top ?? 0) - 1 && bottom <= (clip?.bottom ?? 0) + 1).length;
    });

test.describe('the cooking alarm', () => {
    test('rings with the dialog up, after the Start tap primed the sound, and Stop alarm ends it', async ({ page }) => {
        await openCooking(page);

        await page.clock.fastForward(21 * MINUTE_MS);

        const dialog = page.getByRole('alertdialog');

        await expect(dialog).toBeVisible();
        await expect(dialog.getByRole('button', { name: /^Stop alarm/u })).toBeFocused();
        await expect.poll(() => alarmPaused(page)).toBe(false);

        await dialog.getByRole('button', { name: /^Stop alarm/u }).click();

        await expect(dialog).toBeHidden();
        await expect.poll(() => alarmPaused(page)).toBe(true);
    });

    test('harness check: the strict-autoplay stub refuses a play that no tap unlocked', async ({ page }) => {
        await strictAutoplay(page);
        await page.goto(route('/'));

        const refusal = await page.evaluate(() =>
            new Audio('/sounds/cookingAlarm.wav').play().then(
                () => 'played',
                (error: unknown) => (error instanceof Error ? error.name : 'other'),
            ),
        );

        expect(refusal).toBe('NotAllowedError');
    });

    test('keeps the dialog and Stop in view, and the add buttons reachable, on a 320 by 568 window at 200% text', async ({
        page,
    }) => {
        await page.setViewportSize({ width: 320, height: 568 });
        await openCooking(page, { largeText: true });
        await page.clock.fastForward(21 * MINUTE_MS);

        const dialog = page.getByRole('alertdialog');

        await expect(dialog).toBeVisible();

        await expect(dialog).toBeInViewport({ ratio: 1 });
        await expect(dialog.getByRole('button', { name: /^Stop alarm/u })).toBeInViewport({ ratio: 1 });

        // The add buttons sit in a scroll region of their own. A click scrolls to a button and fails if anything covers
        // it, so a click that lands proves it is reachable; adding time ends the ring and closes the dialog.
        await dialog.getByRole('button', { name: /^\+ 5 min/u }).click();
        await expect(dialog).toBeHidden();
    });

    for (const size of [
        { width: 320, height: 568 },
        { width: 568, height: 320 },
        { width: 844, height: 390 },
    ]) {
        test(`keeps every button label on one line on a ${String(size.width)} by ${String(size.height)} window at 200% text`, async ({
            page,
        }) => {
            await page.setViewportSize(size);
            await openCooking(page, { largeText: true });
            await page.clock.fastForward(21 * MINUTE_MS);

            const dialog = page.getByRole('alertdialog');

            await expect(dialog).toBeVisible();

            for (const name of [/^Stop alarm/u, /^\+ 5 min/u, /^\+ 10 min/u]) {
                const button = dialog.getByRole('button', { name });

                const textLines = await labelLines(button);

                expect(textLines, `${String(name)} wraps`).toBe(1);
            }
        });
    }

    // `componentFixes.md` §10c, the web proof jsdom cannot give: the secondary pills on the inverse alarm press to
    // `press-paper` (light #E5E6E9, dark #303941), not the surface's charcoal wash, on hover and on press.
    for (const [scheme, pressed] of [
        ['light', 'rgb(229, 230, 233)'],
        ['dark', 'rgb(48, 57, 65)'],
    ] as const) {
        test(`presses + 5 min to the paper wash on hover and on a held press, ${scheme} theme`, async ({ page }) => {
            await page.emulateMedia({ colorScheme: scheme });
            await page.setViewportSize({ width: 390, height: 844 });
            await openCooking(page);
            await page.clock.fastForward(21 * MINUTE_MS);

            const five = page.getByRole('alertdialog').getByRole('button', { name: /^\+ 5 min/u });
            const fill = (): Promise<string> => five.evaluate((node) => getComputedStyle(node).backgroundColor);

            await five.hover();
            await expect.poll(fill).toBe(pressed);

            await page.mouse.move(0, 0);
            await expect.poll(fill).not.toBe(pressed);

            // :active without :hover: the pointer is away and a held Space presses the focused button.
            await five.focus();
            await page.keyboard.down('Space');
            await expect.poll(fill).toBe(pressed);
            await page.keyboard.up('Space');
        });
    }

    test('keeps + 5 min first in the focus order: + 10 min on top when stacked on a phone, + 5 min left when side by side on a tall tablet', async ({
        page,
    }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await openCooking(page);
        await page.clock.fastForward(21 * MINUTE_MS);

        const dialog = page.getByRole('alertdialog');
        const five = await dialog.getByRole('button', { name: /^\+ 5 min/u }).boundingBox();
        const ten = await dialog.getByRole('button', { name: /^\+ 10 min/u }).boundingBox();

        expect(five).not.toBeNull();
        expect(ten).not.toBeNull();
        expect(ten?.y).toBeLessThan(five?.y ?? 0);
        await expect(dialog.getByRole('button', { name: /^\+ (5|10) min/u })).toHaveText([/^\+ 5 min/u, /^\+ 10 min/u]);

        await page.setViewportSize({ width: 768, height: 1024 });

        const wideFive = await dialog.getByRole('button', { name: /^\+ 5 min/u }).boundingBox();
        const wideTen = await dialog.getByRole('button', { name: /^\+ 10 min/u }).boundingBox();

        expect(wideFive?.x).toBeLessThan(wideTen?.x ?? 0);
    });

    for (const size of [
        { width: 568, height: 270 },
        { width: 568, height: 320 },
        { width: 844, height: 390 },
    ]) {
        test(`on a ${String(size.width)} by ${String(size.height)} window at 200% text, Stop stays in view at the top of the actions column and a focused add button is fully visible`, async ({
            page,
        }) => {
            await page.setViewportSize(size);
            await openCooking(page, { largeText: true });
            await page.clock.fastForward(21 * MINUTE_MS);

            const dialog = page.getByRole('alertdialog');
            const stop = dialog.getByRole('button', { name: /^Stop alarm/u });
            const words = dialog.getByRole('region');

            await expect(stop).toBeInViewport({ ratio: 1 });

            // D114: wider than tall, the words are on the start side and the actions on the end side.
            const wordsBox = await words.boundingBox();
            const stopBox = await stop.boundingBox();

            expect(wordsBox?.x ?? Infinity).toBeLessThan(stopBox?.x ?? 0);

            for (const name of [/^\+ 5 min/u, /^\+ 10 min/u]) {
                const add = dialog.getByRole('button', { name });

                await add.focus();
                await page.keyboard.press('Shift+Tab');
                await page.keyboard.press('Tab');

                // The ring is 4 px outside the box: the focused button and its ring sit inside the dialog and the window.
                const box = await add.boundingBox();
                // The ring sits inside the scroll box that holds the button, so it is not clipped by it.
                const regionBox = await add
                    .locator('xpath=ancestor::div[contains(@class,"overflow-y-auto")][1]')
                    .boundingBox();

                // The floor: the region never shrinks below one medium button (2.75 rem, 88 px at 200%) and its ring.
                expect(regionBox?.height ?? 0).toBeGreaterThanOrEqual(2.75 * 32 + 8);
                expect(box).not.toBeNull();
                expect((box?.y ?? 0) - 4).toBeGreaterThanOrEqual(regionBox?.y ?? 0);
                expect((box?.y ?? 0) + (box?.height ?? 0) + 4).toBeLessThanOrEqual(
                    (regionBox?.y ?? 0) + (regionBox?.height ?? 0),
                );
                await expect(add).toBeInViewport({ ratio: 1 });
                // Stop is still in view while the cook works the add buttons.
                await expect(stop).toBeInViewport({ ratio: 1 });
            }
        });
    }

    test('stays one column on a 1280 by 800 desktop window at the default text size (D123)', async ({ page }) => {
        await page.setViewportSize({ width: 1280, height: 800 });
        await openCooking(page);
        await page.clock.fastForward(21 * MINUTE_MS);

        const dialog = page.getByRole('alertdialog');
        const words = await dialog.getByRole('region').boundingBox();
        const stop = await dialog.getByRole('button', { name: /^Stop alarm/u }).boundingBox();
        const box = await dialog.boundingBox();

        // One column: Stop is under the words, not beside them, and the dialog keeps its 448 px width.
        expect((words?.y ?? 0) + (words?.height ?? 0)).toBeLessThanOrEqual(stop?.y ?? 0);
        expect(box?.width).toBe(448);
    });

    test('keeps every button label on one line in en-XA on a 568 by 320 window at 200% text', async ({ page }) => {
        await page.setViewportSize({ width: 568, height: 320 });
        await openCooking(page, { largeText: true, pseudo: true });
        await page.clock.fastForward(21 * MINUTE_MS);

        const dialog = page.getByRole('alertdialog');

        await expect(dialog).toBeVisible();

        // Stop, +5 and +10 in that order: the names are pseudo-text, so the buttons are found by position.
        const buttons = dialog.getByRole('button');

        await expect(buttons).toHaveCount(3);

        for (const index of [0, 1, 2]) {
            const textLines = await labelLines(buttons.nth(index));

            expect(textLines, `button ${String(index)} wraps in en-XA`).toBe(1);
        }

        // The dialog scrolls vertically, so a too-wide column would be clipped, not visible: none is, and Stop stays
        // inside the dialog's padding.
        const fit = await dialog.evaluate((element) => ({
            overflowX: element.scrollWidth - element.clientWidth,
            stopRight: element.querySelector('button')?.getBoundingClientRect().right ?? 0,
            dialogRight: element.getBoundingClientRect().right,
        }));

        expect(fit.overflowX).toBeLessThanOrEqual(0);
        expect(fit.stopRight).toBeLessThanOrEqual(fit.dialogRight - 16);
    });

    test('is two columns on a 1280 by 800 desktop window at 200% text, and keeps a 16 px gutter at 844 by 390', async ({
        page,
    }) => {
        await page.setViewportSize({ width: 1280, height: 800 });
        await openCooking(page, { largeText: true });
        await page.clock.fastForward(21 * MINUTE_MS);

        const dialog = page.getByRole('alertdialog');
        const words = await dialog.getByRole('region').boundingBox();
        const stop = await dialog.getByRole('button', { name: /^Stop alarm/u }).boundingBox();

        // D123: the height runs out at 200% text, so the same window that is one column at 100% is two.
        expect(words?.x ?? Infinity).toBeLessThan(stop?.x ?? 0);

        await page.setViewportSize({ width: 844, height: 390 });

        const box = await dialog.boundingBox();

        expect(box?.x).toBe(16);
        expect(box?.width).toBe(844 - 32);
    });

    test('is one column on a 400 by 380 window at 200% text, with Stop focused and +10 min reachable by keyboard', async ({
        page,
    }) => {
        await page.setViewportSize({ width: 400, height: 380 });
        await openCooking(page, { largeText: true });
        await page.clock.fastForward(21 * MINUTE_MS);

        const dialog = page.getByRole('alertdialog');
        const stop = dialog.getByRole('button', { name: /^Stop alarm/u });
        const words = await dialog.getByRole('region').boundingBox();
        const stopBox = await stop.boundingBox();

        // Below 560 wide the columns would leave the words a sliver: one column, Stop under the words.
        expect((words?.y ?? 0) + (words?.height ?? 0)).toBeLessThanOrEqual(stopBox?.y ?? 0);
        await expect(stop).toBeFocused();
        await page.keyboard.press('Tab');
        await page.keyboard.press('Tab');
        await expect(dialog.getByRole('button', { name: /^\+ 10 min/u })).toBeFocused();
        await expect(dialog.getByRole('button', { name: /^\+ 10 min/u })).toBeInViewport({ ratio: 1 });
    });

    test('keeps +10 min reachable by keyboard on a 568 by 240 window at 200% text, below the supported height', async ({
        page,
    }) => {
        await page.setViewportSize({ width: 568, height: 240 });
        await openCooking(page, { largeText: true });
        await page.clock.fastForward(21 * MINUTE_MS);

        const dialog = page.getByRole('alertdialog');

        await expect(dialog.getByRole('button', { name: /^Stop alarm/u })).toBeFocused();
        await expect(dialog.getByRole('button', { name: /^Stop alarm/u })).toBeInViewport({ ratio: 1 });

        const ten = dialog.getByRole('button', { name: /^\+ 10 min/u });

        await page.keyboard.press('Tab');
        await page.keyboard.press('Tab');

        // Below the floor the dialog scrolls as a whole, so nothing is out of reach.
        await expect(ten).toBeFocused();
        await expect(ten).toBeInViewport({ ratio: 1 });
    });

    for (const size of [
        { width: 320, height: 568 },
        { width: 568, height: 320 },
    ]) {
        test(`shows the top add button in the first view on a ${String(size.width)} by ${String(size.height)} window at 200% text (D123)`, async ({
            page,
        }) => {
            await page.setViewportSize(size);
            await openCooking(page, { largeText: true });
            await page.clock.fastForward(21 * MINUTE_MS);

            const dialog = page.getByRole('alertdialog');
            const notYet = dialog.getByText('Not yet? Add time. The oven sets the pace.');

            // When short, the "Not yet?" line moves to the end of the words, so the actions hold only buttons and the
            // first view of the add region shows a button, not text with the button behind a scroll. The pair is stacked
            // with + 10 min on top, like every footer's main action.
            await expect(dialog.getByRole('button', { name: /^\+ 10 min/u })).toBeInViewport({ ratio: 1 });
            await expect(notYet.locator('visible=true')).toHaveCount(1);
            // The one visible copy (above) is the one that ends the words.
            await expect(dialog.getByRole('region').getByText('Not yet?', { exact: false })).toBeVisible();
        });
    }

    test('keeps at least two lines of the headline in view on a 320 by 568 window at 200% text (D113)', async ({
        page,
    }) => {
        await page.setViewportSize({ width: 320, height: 568 });
        await openCooking(page, { largeText: true });
        await page.clock.fastForward(21 * MINUTE_MS);

        const dialog = page.getByRole('alertdialog');
        // The part of the headline itself that is inside the words region: the overline above it does not count.
        const visibleHeadline = await dialog.getByRole('heading').evaluate((heading) => {
            const region = heading.closest('[role="region"]');
            const box = heading.getBoundingClientRect();
            const clip = region?.getBoundingClientRect();
            const lineHeight = Number.parseFloat(getComputedStyle(heading).lineHeight);

            return {
                lines: (Math.min(box.bottom, clip?.bottom ?? 0) - Math.max(box.top, clip?.top ?? 0)) / lineHeight,
            };
        });

        // The words give up height last: two lines of the headline stay in view while Stop and one add button fit.
        expect(visibleHeadline.lines).toBeGreaterThanOrEqual(2);
        await expect(dialog.getByRole('button', { name: /^Stop alarm/u })).toBeInViewport({ ratio: 1 });
    });

    test('lets a keyboard reach and scroll the words region on a 320 by 568 window at 200% text', async ({ page }) => {
        await page.setViewportSize({ width: 320, height: 568 });
        await openCooking(page, { largeText: true });
        await page.clock.fastForward(21 * MINUTE_MS);

        const dialog = page.getByRole('alertdialog');
        const words = dialog.getByRole('region', { name: /timer done/u });

        await expect(dialog.getByRole('button', { name: /^Stop alarm/u })).toBeFocused();
        await page.keyboard.press('Shift+Tab');
        await expect(words).toBeFocused();

        // Scrolling by keyboard only means something when the words overflow at this size.
        expect(await words.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);
        await page.keyboard.press('ArrowDown');
        await expect.poll(() => words.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
    });

    for (const size of [
        { width: 320, height: 568 },
        { width: 390, height: 844 },
        { width: 568, height: 320 },
    ]) {
        for (const scheme of ['light', 'dark'] as const) {
            test(`opens with Stop, an add button, the headline, the name and two quote lines on ${String(size.width)} by ${String(size.height)} at 200% text, ${scheme} (CL-707)`, async ({
                page,
            }) => {
                await page.emulateMedia({ colorScheme: scheme });
                await page.setViewportSize(size);
                await openCooking(page, { largeText: true, stepTwo: LONG_STEP });
                await page.clock.fastForward(21 * MINUTE_MS);

                // The name is the headline then the whole overline, though the short window draws it in two parts.
                const dialog = page.getByRole('alertdialog', {
                    name: '20 min timer done Step\u00a02 timer \u00b7 rang 1 min ago',
                    exact: true,
                });
                const words = dialog.getByRole('region');
                const stop = dialog.getByRole('button', { name: /^Stop alarm/u });
                const ten = dialog.getByRole('button', { name: /^\+ 10 min/u });

                await expect(dialog).toBeVisible();
                await expect(stop).toBeInViewport({ ratio: 1 });
                await expect(ten).toBeInViewport({ ratio: 1 });
                expect(
                    await overflowOf(ten, ten.locator('xpath=ancestor::div[contains(@class,"overflow-y-auto")][1]')),
                ).toBeLessThanOrEqual(1);
                expect(await overflowOf(dialog.getByRole('heading'), words)).toBeLessThanOrEqual(1);
                expect(await overflowOf(words.getByText('Step 2 timer', { exact: true }), words)).toBeLessThanOrEqual(
                    1,
                );
                expect(await quoteLinesInView(words)).toBe(2);

                // Everything left is one scroll away, the rang part and "Not yet?" among it.
                await words.evaluate((element) => {
                    element.scrollTop = element.scrollHeight;
                });
                expect(await overflowOf(words.getByText('rang 1 min ago', { exact: true }), words)).toBeLessThanOrEqual(
                    1,
                );
                await expect(words.getByText('Not yet?', { exact: false })).toBeInViewport({ ratio: 1 });
            });
        }
    }

    // The last two are under 30rem tall but at least 40rem wide: a phone held sideways and a low desktop window.
    for (const size of [
        { width: 390, height: 844 },
        { width: 932, height: 430 },
        { width: 1280, height: 450 },
    ]) {
        test(`draws the whole overline above the headline on ${String(size.width)} by ${String(size.height)}, which is not short (CL-707)`, async ({
            page,
        }) => {
            await page.setViewportSize(size);
            await openCooking(page, { stepTwo: LONG_STEP });
            await page.clock.fastForward(21 * MINUTE_MS);

            const dialog = page.getByRole('alertdialog', {
                name: '20 min timer done Step\u00a02 timer \u00b7 rang 1 min ago',
                exact: true,
            });
            const overline = dialog
                .getByRole('region')
                .getByText('Step 2 timer \u00b7 rang 1 min ago', { exact: true });
            const heading = dialog.getByRole('heading');

            await expect(overline).toBeVisible();
            await expect(dialog.getByText('Step 2 timer', { exact: true })).toBeHidden();
            await expect(dialog.getByText('rang 1 min ago', { exact: true })).toBeHidden();
            expect((await overline.boundingBox())?.y).toBeLessThan((await heading.boundingBox())?.y ?? 0);
        });
    }

    test('takes a click at its centre over the open Ingredients sheet, and the sheet stays', async ({ page }) => {
        await openCooking(page);
        await page.getByRole('button', { name: 'Ingredients' }).click();
        const sheetClose = page.getByRole('button', { name: /^Close ingredients/iu });

        await expect(sheetClose).toBeVisible();
        await page.clock.fastForward(21 * MINUTE_MS);

        const stop = page.getByRole('alertdialog').getByRole('button', { name: /^Stop alarm/u });
        const box = await stop.boundingBox();

        expect(box).not.toBeNull();

        if (box === null) {
            return;
        }

        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);

        await expect(page.getByRole('alertdialog')).toBeHidden();
        await expect(sheetClose).toBeVisible();
    });
});
