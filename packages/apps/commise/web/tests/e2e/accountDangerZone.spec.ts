import { expect, test, type Locator, type Page } from '@playwright/test';
import { makeRecipeDetail } from '@kitchensink/recipe-core/testing';

import { hasDoublePrefix, isRoute, pathnameOf, route } from './utils/basePath';
import { mockRecipeApi, readViewerAppId } from './utils/recipeApi';
import { signInWithTicket } from './utils/auth';
import { applyTextScale } from './utils/textScale';

/**
 * A UUID, not a `rec_*` slug: this id is elected into the erasure body, and
 * `publishRecipeIds` is `z.array(z.uuid())`. Because the client parses outbound, a slug throws
 * `InvalidRequestError` before the request, so the spec's captured body would simply be `undefined`.
 */
const PRIVATE_RECIPE_ID = 'b1111111-1111-4111-8111-111111111111';

/** The line the foot shows while the recipe list is still being read. */
const WAIT_LINE = 'You can erase your data once your recipes have loaded.';
const WARNING_LINE = 'Your recipes didn’t load. If you erase now, all your private recipes are deleted.';

/** The seen line of a refused erase. A hidden alert region holds the same words, so take the first match. */
const ERASE_REFUSED = /We couldn’t start erasing your data/;

/** The sentence over a choice that can no longer be changed. */
const LOCKED_LINE = 'This part of your request is already sent, so you can’t change it.';

/**
 * Account danger-zone happy path (CR-002 / U4b): the Profile page's danger zone must present CLOSURE and ERASURE as two
 * DISTINCT, non-conflatable actions — closure recoverable, erasure irreversible — and drive the
 * phrase-gated, donate-election erasure end to end. Driven through the real web UI (Next dev server + Clerk
 * session + client hooks + routing) with the recipe-service HTTP contract intercepted (`utils/recipeApi`) so
 * the destructive erasure hits a MOCK, not the live backend; the real erasure worker is covered by the
 * recipe-service's own e2e. Selectors are role/label only (repo policy). Serial (Clerk-authed).
 *
 * ⛔ THE ERASURE IS **TWO** CALLS, AND THIS SPEC ASSERTS BOTH (plan U2).
 *
 * `POST /api/v1/account/erasure` (RECIPE) erases recipes and reaches no other service. `POST
 * /api/v1/users/me/erasure` (IDENTITY) is what scrubs the identity row, deletes the Clerk account and fans
 * the erasure out to food. While the flow issued only the first, "erase my data" destroyed the viewer's
 * recipes, left the account fully alive, and signed them out — which looks exactly like success. The flow
 * now leaves only once BOTH are accepted.
 *
 * Two consequences for this spec, both learned the hard way:
 *
 * - **The identity call MUST be intercepted.** It was not, so it fell through `mockRecipeApi`'s
 *   `route.continue()` to a `NEXT_PUBLIC_IDENTITY_API_URL` nothing is serving in CI. The mutation never
 *   succeeded, `onSuccess` never fired, the viewer was never signed out, and this spec failed on all three
 *   attempts at the landing assertion below — a real red, not a flake.
 * - **The landing assertion alone cannot guard the regression.** Deleting the identity call and going
 *   straight to the sign-out would land on `/sign-in` and pass. So the spec asserts, separately, that the
 *   identity erasure endpoint was actually reached.
 */
test.describe('account danger zone — closure vs erasure (CR-002/U4b)', () => {
    test('presents closure as recoverable and drives the phrase-gated erasure with a donate election', async ({
        page,
    }) => {
        // Long by nature: a Clerk sign-in, the two-dialog danger-zone flow, and a post-sign-out landing on a
        // route Next dev may still have to compile — all in one user story that cannot be split.
        test.slow();

        await signInWithTicket(page);
        const viewerId = await readViewerAppId(page);
        await mockRecipeApi(page, {
            viewerId,
            paidFeatures: 'granted',
            recipes: [
                // Owner-only (private) — OFFERED in the donate election.
                makeRecipeDetail({
                    id: PRIVATE_RECIPE_ID,
                    ownerId: viewerId,
                    title: 'My Private Recipe',
                    visibility: 'private',
                }),
                // Already public + published — survives regardless, so it is NOT offered.
                makeRecipeDetail({
                    id: 'ec000000-0000-4000-8000-00000000001b',
                    ownerId: viewerId,
                    title: 'My Public Recipe',
                    visibility: 'public',
                }),
            ],
        });

        // Intercept the RECIPE erasure POST (registered AFTER mockRecipeApi so it wins) — mock the 202 so the
        // test account is never actually destroyed, and capture the body to assert the election reached the wire.
        let erasureBody: unknown;
        await page.route('**/api/v1/account/erasure', async (routeReq) => {
            erasureBody = routeReq.request().postDataJSON();
            await routeReq.fulfill({
                status: 202,
                contentType: 'application/json',
                body: JSON.stringify({ jobId: 'job_e2e', status: 'queued' }),
            });
        });

        // Intercept the ACCOUNT-level erasure POST — the identity call the flow gained in U2. Also mocked, for
        // the same reason: this spec's fixture user must survive the run. The `202` body is the real
        // `eraseUserMeResponseSchema` shape, because `ProfileServiceClient.eraseMe` PARSES it — a stand-in
        // body would reject, the mutation would error, and the flow would (correctly) refuse to sign out.
        const accountErasureRequests: string[] = [];
        await page.route('**/api/v1/users/me/erasure', async (routeReq) => {
            accountErasureRequests.push(routeReq.request().method());
            await routeReq.fulfill({
                status: 202,
                contentType: 'application/json',
                body: JSON.stringify({
                    sub: viewerId,
                    erasedAt: '2026-08-16T00:00:00.000Z',
                    message: 'Account erasure initiated.',
                }),
            });
        });

        await page.goto(route('/profile'));
        await expect(page.getByRole('heading', { level: 1, name: 'Profile' })).toBeVisible();

        // CLOSURE reads as recoverable — never "permanently deleted".
        await page.getByRole('button', { name: 'Close account' }).click();
        await expect(page.getByRole('alertdialog', { name: 'Close account?' })).toBeVisible();
        await expect(page.getByText(/not permanent deletion/i)).toBeVisible();
        await expect(page.getByText(/permanently deleted/i)).toHaveCount(0);
        await page.getByRole('button', { name: 'Cancel' }).click();

        // ERASURE reads as irreversible and explicitly distinct from closing.
        await page.getByRole('button', { name: 'Erase my data' }).click();
        const dialog = page.getByRole('dialog', { name: 'Erase my data' });
        await expect(dialog.getByText(/cannot be undone/i)).toBeVisible();
        await expect(dialog.getByText(/not the same as closing your account/i)).toBeVisible();

        // The donate election offers ONLY owner-only recipes.
        await expect(dialog.getByRole('checkbox', { name: 'My Private Recipe' })).toBeVisible();
        await expect(dialog.getByRole('checkbox', { name: 'My Public Recipe' })).toHaveCount(0);

        // The confirm is gated on the exact confirmation phrase.
        const confirm = dialog.getByRole('button', { name: 'Erase my data' });
        await expect(confirm).toBeDisabled();
        await dialog.getByRole('checkbox', { name: 'My Private Recipe' }).check();
        await dialog.getByLabel('Confirmation phrase').fill('ERASE MY DATA');
        await expect(confirm).toBeEnabled();
        await confirm.click();

        // The typed phrase + donate election reached the erasure endpoint…
        await expect
            .poll(() => erasureBody)
            .toEqual({
                confirmationPhrase: 'ERASE MY DATA',
                publishRecipeIds: [PRIVATE_RECIPE_ID],
            });

        // …the ACCOUNT-level erasure was requested too, so the erasure reached identity, Clerk and food — not
        // only the recipe service. This is the U2 regression guard at the e2e tier: the landing assertion
        // below would still pass if this call were deleted, because signing out is what it observes.
        await expect.poll(() => accountErasureRequests).toEqual(['POST']);

        // …and the viewer was signed out to the app's PUBLIC FRONT DOOR: `signOut({ redirectUrl: '/' })` lands
        // on the locale root, which bounces a signed-out caller to the sign-in form (`[locale]/page.tsx`).
        //
        // ⚠️ This assertion CHANGED MEANING, it was not merely relaxed. It used to pin the U8 branded welcome
        // hero and noted that /sign-in would be the wrong destination after erasure (the account is gone). The
        // owner deleted the welcome surface on 2026-07-28, so the app has exactly one signed-out destination
        // now and this flow shares it — the residual UX wrinkle (a just-erased user is shown a sign-in form for
        // an account that no longer exists) is a deliberate consequence of that decision, not a regression this
        // spec should hide. What still MUST hold is that nothing authenticated survives, asserted below.
        //
        // The pathname check also guards the double-prefix class (a redirect target manually prefixed AND run
        // through the prefix-aware router). Generous timeouts absorb Next dev's on-demand compilation.
        await expect.poll(() => isRoute(pathnameOf(page), '/sign-in'), { timeout: 20_000 }).toBe(true);
        await expect(page.getByRole('textbox', { name: /email/i })).toBeVisible({ timeout: 20_000 });
        await expect(page.getByRole('navigation', { name: 'Main' })).toHaveCount(0);
        await expect(page.getByRole('navigation', { name: 'Tabs' })).toHaveCount(0);
        expect(hasDoublePrefix(pathnameOf(page))).toBe(false);
    });
});

/**
 * The recipe step is accepted and the account step refused, so the choice is sent and can no longer be changed. That
 * holds after the person left the page by a link and came back, which keeps the app loaded.
 */
test('the recipe choice stays locked, and is sent again, after the account step fails', async ({ page }) => {
    test.slow();

    await signInWithTicket(page);
    const viewerId = await readViewerAppId(page);
    await mockRecipeApi(page, {
        viewerId,
        paidFeatures: 'granted',
        recipes: [
            makeRecipeDetail({
                id: PRIVATE_RECIPE_ID,
                ownerId: viewerId,
                title: 'My Private Recipe',
                visibility: 'private',
            }),
        ],
    });
    const choices: unknown[] = [];
    await page.route('**/api/v1/account/erasure', async (routeReq) => {
        choices.push(routeReq.request().postDataJSON());
        await routeReq.fulfill({
            status: 202,
            contentType: 'application/json',
            body: JSON.stringify({ jobId: 'job_e2e', status: 'queued' }),
        });
    });
    // Refused, so the test account is never erased. A 422 is not tried again.
    await page.route('**/api/v1/users/me/erasure', (r) =>
        r.fulfill({ status: 422, contentType: 'application/json', body: '{}' }),
    );

    await page.goto(route('/profile'));
    const opener = page.getByRole('button', { name: 'Erase my data' });
    await opener.click();
    const dialog = page.getByRole('dialog', { name: 'Erase my data' });
    const recipe = dialog.getByRole('checkbox', { name: 'My Private Recipe' });
    const erase = dialog.getByRole('button', { name: 'Erase my data' });
    await recipe.check();
    await dialog.getByLabel('Confirmation phrase').fill('ERASE MY DATA');
    await erase.click();

    const expectLocked = async (): Promise<void> => {
        await expect(dialog.getByText(LOCKED_LINE).first()).toBeVisible();
        await expect(recipe).toBeChecked();
        await expect(recipe).toHaveAttribute('aria-disabled', 'true');
    };

    await expectLocked();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Recipes' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Profile' })).toHaveCount(0);
    await page.goBack();
    await opener.click();

    await expectLocked();
    await dialog.getByLabel('Confirmation phrase').fill('ERASE MY DATA');
    await erase.click();

    const sent = { confirmationPhrase: 'ERASE MY DATA', publishRecipeIds: [PRIVATE_RECIPE_ID] };
    await expect.poll(() => choices).toEqual([sent, sent]);
});

/**
 * The foot's top edge: the error line's top when there is one (its box carries the foot's top padding), else the
 * topmost of the line at the button (the waiting line or the warning) and the buttons, less that 8 px padding.
 */
async function footTopOf(dialog: Locator): Promise<number> {
    const errorLine = dialog.getByText(ERASE_REFUSED).first();

    if ((await errorLine.count()) > 0) {
        return (await errorLine.boundingBox())?.y ?? 0;
    }

    const tops: number[] = [];
    const line = dialog.getByText(WAIT_LINE).or(dialog.getByText(WARNING_LINE)).first();
    const parts = [
        ...['Erase my data', 'Cancel'].map((name) => dialog.getByRole('button', { name })),
        ...((await line.count()) > 0 ? [line] : []),
    ];

    for (const part of parts) {
        const box = await part.boundingBox();

        if (box !== null) {
            tops.push(box.y);
        }
    }

    return Math.min(...tops) - 8;
}

/**
 * The field ends above the foot and starts inside the dialog. `toBeInViewport` cannot say this: a sticky foot that lies
 * OVER the field leaves the field's ratio at 1, so the boxes are compared. Half a pixel is allowed for rounding, since
 * a focus scroll puts the field exactly at the foot's top.
 */
async function expectFieldClearOfFoot(dialog: Locator, phrase: Locator): Promise<void> {
    const field = await phrase.boundingBox();
    const card = await dialog.boundingBox();
    expect(field).not.toBeNull();
    expect(card).not.toBeNull();
    expect((field?.y ?? 0) + (field?.height ?? 0)).toBeLessThanOrEqual((await footTopOf(dialog)) + 0.5);
    expect(field?.y ?? 0).toBeGreaterThanOrEqual(card?.y ?? 0);
}

/**
 * Scroll the body by the wheel until a field or a row is partly under the foot: the state in which a keyboard focus must
 * scroll it clear. One wholly out of view is centred by the browser whatever the scroll padding, so only a partly
 * covered one tells a scroller with scroll padding from one without.
 */
async function scrollPartlyUnderFoot(page: Page, dialog: Locator, target: Locator): Promise<void> {
    await dialog.hover();

    for (let step = 0; step < 100; step += 1) {
        const field = await target.boundingBox();
        const top = await footTopOf(dialog);

        if (field !== null && field.y < top && field.y + field.height > top + 2) {
            return;
        }

        await page.mouse.wheel(0, 10);
    }

    throw new Error('the target never lay partly under the foot');
}

/**
 * Bring the body to its end by the wheel (a person's scroll, with no helper that moves the scroller again), then press
 * the middle of the visible part of "Erase my data" with a real mouse click.
 */
async function pressEraseFromTheEnd(page: Page, dialog: Locator): Promise<void> {
    const erase = dialog.getByRole('button', { name: 'Erase my data' });
    await dialog.hover();

    // The scroller is the dialog's one descendant that scrolls on its own: found by its computed style, not its class.
    const restOfBody = (): Promise<number> =>
        dialog.evaluate((card) => {
            const scroller = [...card.querySelectorAll('*')].find(
                (node) => getComputedStyle(node).overflowY === 'auto',
            );

            return scroller === undefined
                ? Number.POSITIVE_INFINITY
                : scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop;
        });

    for (let step = 0; step < 300 && (await restOfBody()) >= 1; step += 1) {
        await page.mouse.wheel(0, 40);
    }

    expect(await restOfBody()).toBeLessThan(1);

    const button = await erase.boundingBox();
    const card = await dialog.boundingBox();
    const top = Math.max(button?.y ?? 0, card?.y ?? 0);
    const bottom = Math.min((button?.y ?? 0) + (button?.height ?? 0), (card?.y ?? 0) + (card?.height ?? 0));
    await page.mouse.click((button?.x ?? 0) + (button?.width ?? 0) / 2, (top + bottom) / 2);
}

/**
 * The erase dialog keeps its actions on screen at 200% zoom (WCAG 1.4.4, 1.4.10; owner ruling 2026-12-13): in a short
 * window (a 1280 x 720 window at 200%, and the 320 px reflow width) the body outgrows the card, so the body scrolls and
 * Cancel and "Erase my data" stay whole in the viewport, wherever the body is scrolled to, because they are pinned at
 * the bottom of the scrolling box, its last item. The proof is what a person sees, with no class and no path into the
 * markup: with the phrase field scrolled into view it is whole and the warning's first line is not; with the warning
 * scrolled into view the warning's top is whole and the field is not; and both buttons are whole each time. Geometry
 * needs a real browser; jsdom has no layout.
 */
const ERASE_WINDOWS = [
    { name: '200% zoom of a 1280 x 720 window', width: 640, height: 360 },
    { name: 'the 320 px reflow width', width: 320, height: 480 },
] as const;

for (const { name, width, height } of ERASE_WINDOWS) {
    test(`the erase dialog keeps Cancel and Erase in view, and scrolls its body, at ${name}`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await signInWithTicket(page);
        const viewerId = await readViewerAppId(page);
        await mockRecipeApi(page, { viewerId, paidFeatures: 'granted' });

        await page.goto(route('/profile'));
        await page.getByRole('button', { name: 'Erase my data' }).click();
        const dialog = page.getByRole('dialog', { name: 'Erase my data' });
        const warning = dialog.getByText('This permanently deletes your account');
        const phrase = dialog.getByLabel('Confirmation phrase');
        const cancel = dialog.getByRole('button', { name: 'Cancel' });
        const erase = dialog.getByRole('button', { name: 'Erase my data' });

        await phrase.scrollIntoViewIfNeeded();
        await expect(phrase).toBeInViewport({ ratio: 1 });
        await expectFieldClearOfFoot(dialog, phrase);
        await expect(warning).not.toBeInViewport();
        await expect(cancel).toBeInViewport({ ratio: 1 });
        await expect(erase).toBeInViewport({ ratio: 1 });

        await warning.scrollIntoViewIfNeeded();
        await expect(warning).toBeInViewport();
        await expect(phrase).not.toBeInViewport({ ratio: 1 });
        await expect(cancel).toBeInViewport({ ratio: 1 });
        await expect(erase).toBeInViewport({ ratio: 1 });

        // Back to the field from the buttons by keyboard: the browser scrolls it clear of the pinned foot by the
        // scroller's scroll padding (SC 2.4.11). The dialog opens with its title focused, so the field is reached by
        // Shift+Tab from the buttons: a keyboard focus, which the scroll padding serves.
        await scrollPartlyUnderFoot(page, dialog, phrase);
        await cancel.focus();
        await page.keyboard.press('Shift+Tab');
        await expect(phrase).toBeFocused();
        await expect(phrase).toBeInViewport({ ratio: 1 });
        await expectFieldClearOfFoot(dialog, phrase);
    });
}

/**
 * A window too low for the pinned foot (a 1280 px laptop at 400% zoom is a window 320 px wide and about 150 high; 200%
 * text at 320 x 640 with a refused erase) must not let the foot take the whole card: the phrase field, the prompt, and
 * each button can be brought whole into view, one at a time (WCAG 2.4.11), before and after a refused erase.
 * `toBeInViewport` does not see a control that lies UNDER a sticky foot, so each check also compares boxes (the field
 * ends above the foot's top).
 */
const LOW_WINDOWS = [
    { name: '320 x 150 at default text', width: 320, height: 150, scale: 1 },
    { name: '320 x 640 at 200% text', width: 320, height: 640, scale: 2 },
] as const;

for (const { name, width, height, scale } of LOW_WINDOWS) {
    test(`the erase dialog brings field, prompt and buttons whole into view, also after a refusal, at ${name}`, async ({
        page,
    }) => {
        await page.setViewportSize({ width, height });
        await signInWithTicket(page);
        const viewerId = await readViewerAppId(page);
        await mockRecipeApi(page, { viewerId, paidFeatures: 'granted' });
        // Both erase calls are refused, so the test account is never erased.
        await page.route('**/api/v1/account/erasure', (r) =>
            r.fulfill({ status: 500, contentType: 'application/json', body: '{}' }),
        );
        await page.route('**/api/v1/users/me/erasure', (r) =>
            r.fulfill({ status: 500, contentType: 'application/json', body: '{}' }),
        );

        await page.goto(route('/profile'));
        await page.addStyleTag({ content: `html { font-size: ${String(scale * 100)}% !important; }` });
        await page.getByRole('button', { name: 'Erase my data' }).click();
        const dialog = page.getByRole('dialog', { name: 'Erase my data' });
        const phrase = dialog.getByLabel('Confirmation phrase');
        const prompt = dialog.getByText('To confirm, type ERASE MY DATA below.');
        const cancel = dialog.getByRole('button', { name: 'Cancel' });
        const erase = dialog.getByRole('button', { name: 'Erase my data' });
        await phrase.fill('ERASE MY DATA');

        const checkEachWhole = async (): Promise<void> => {
            for (const target of [phrase, prompt, erase, cancel]) {
                if (target !== prompt) {
                    await target.focus();
                }

                await target.scrollIntoViewIfNeeded();
                await expect(target).toBeInViewport({ ratio: 1 });
            }

            await phrase.focus();
            await expectFieldClearOfFoot(dialog, phrase);
        };

        await checkEachWhole();

        // From the end of the dialog, press Erase: the refused erase's whole error line shows with no scroll. Without
        // `overflow-anchor: none` the browser holds the buttons still and pushes the new line above the card.
        await pressEraseFromTheEnd(page, dialog);
        const errorLine = dialog.getByText(ERASE_REFUSED).first();
        await expect(errorLine).toBeVisible({ timeout: 30_000 });
        const line = await errorLine.boundingBox();
        const card = await dialog.boundingBox();
        expect((line?.y ?? 0) + 8).toBeGreaterThanOrEqual(card?.y ?? 0);
        expect((line?.y ?? 0) + (line?.height ?? 0)).toBeLessThanOrEqual((card?.y ?? 0) + (card?.height ?? 0));

        await checkEachWhole();
    });
}

/** The erase dialog opened at 320 px and 200% text while the list is held, so the waiting line stands. */
async function openWaitingErase(
    page: Page,
    height: number,
): Promise<{ dialog: Locator; phrase: Locator; failList: () => void }> {
    await page.setViewportSize({ width: 320, height });
    await signInWithTicket(page);
    const viewerId = await readViewerAppId(page);
    await mockRecipeApi(page, { viewerId, paidFeatures: 'granted' });
    // The list is held until the test fails it, so the waiting line stands. A 422 is not tried again.
    const held = Promise.withResolvers<undefined>();
    await page.route(
        (url) => url.pathname.endsWith('/api/v1/recipes'),
        async (routeReq) => {
            await held.promise;
            await routeReq.fulfill({ status: 422, contentType: 'application/json', body: '{}' });
        },
    );

    await page.goto(route('/profile'));
    await applyTextScale(page, 2);
    await page.getByRole('button', { name: 'Erase my data' }).click();
    const dialog = page.getByRole('dialog', { name: 'Erase my data' });
    const phrase = dialog.getByLabel('Confirmation phrase');

    const failList = (): void => {
        held.resolve(undefined);
    };

    return { dialog, phrase, failList };
}

/** Whether the buttons sit in a `sticky` foot, so a test cannot slide to the other layout unseen. */
async function isFootPinned(dialog: Locator): Promise<boolean> {
    return dialog.getByRole('button', { name: 'Cancel' }).evaluate((button) => {
        for (let node = button.parentElement; node !== null; node = node.parentElement) {
            if (getComputedStyle(node).position === 'sticky') {
                return true;
            }
        }

        return false;
    });
}

/**
 * While the list is still being read the foot holds the waiting line too. At 200% text in a narrow window the line
 * must not take any of the phrase field away from the person who types in it. Neither test moves anything after the
 * typing, because a scroll of its own would repair what it should find.
 */
test('the waiting line takes none of the typed phrase field at 320 x 568 and 200% text', async ({ page }) => {
    const { dialog, phrase } = await openWaitingErase(page, 568);
    await expect.poll(() => isFootPinned(dialog)).toBe(false);

    /** The field's edges and how much of the field shows between the dialog's top and the foot or the dialog's end. */
    const fieldShows = async (): Promise<{ bottom: number; height: number }> => {
        const [field, card] = await Promise.all([phrase.boundingBox(), dialog.boundingBox()]);
        const top = Math.max(field?.y ?? 0, card?.y ?? 0);
        const bottom = (field?.y ?? 0) + (field?.height ?? 0);
        const end = Math.min(bottom, (card?.y ?? 0) + (card?.height ?? 0), await footTopOf(dialog));

        return { bottom, height: end - top };
    };

    // The last letter is held back, so the field can be measured before the line stands under it.
    await phrase.pressSequentially('ERASE MY DAT');
    // Read once the field has settled into view.
    await expect.poll(async () => (await fieldShows()).height).toBeGreaterThan(0);
    const before = await fieldShows();
    await phrase.pressSequentially('A');
    await expect(phrase).toBeFocused();
    const line = dialog.getByText(WAIT_LINE).first();
    await expect(line).toBeVisible();

    await expect(async () => {
        const [shown, lineBox] = await Promise.all([fieldShows(), line.boundingBox()]);
        const heights = `before ${JSON.stringify(before)}, with the line ${JSON.stringify(shown)}, line ${JSON.stringify(lineBox)}`;

        expect(shown.height, heights).toBeGreaterThanOrEqual(before.height - 0.5);
        expect(lineBox?.y ?? 0, heights).toBeGreaterThanOrEqual(shown.bottom - 0.5);
    }).toPass({ timeout: 5000 });
});

test('the waiting line unpins a foot that would cover the typed phrase field at 320 x 800 and 200% text', async ({
    page,
}) => {
    const { dialog, phrase } = await openWaitingErase(page, 800);
    // The last letter is held back: without the line the buttons alone are under half, so the foot is pinned.
    await phrase.pressSequentially('ERASE MY DAT');
    await expect.poll(() => isFootPinned(dialog)).toBe(true);
    await phrase.pressSequentially('A');
    await expect(phrase).toBeFocused();
    await expect(dialog.getByText(WAIT_LINE).first()).toBeVisible();
    await expect.poll(() => isFootPinned(dialog)).toBe(false);

    const expectFieldClear = async (): Promise<void> => {
        await expect(async () => {
            await expectFieldClearOfFoot(dialog, phrase);
            const [field, card] = await Promise.all([phrase.boundingBox(), dialog.boundingBox()]);

            expect((field?.y ?? 0) + (field?.height ?? 0)).toBeLessThanOrEqual(
                (card?.y ?? 0) + (card?.height ?? 0) + 0.5,
            );
        }).toPass({ timeout: 5000 });
    };

    await expectFieldClear();

    // The way back: the line goes, and the foot pins again under the field.
    await phrase.press('Backspace');
    await expect.poll(() => isFootPinned(dialog)).toBe(true);
    await expectFieldClear();
});

/**
 * The list fails while the person stands in the field, and the warning takes the waiting line's place. It is longer,
 * so it is the line that could cover the field.
 */
for (const height of [568, 800]) {
    test(`the warning of a failed list leaves the typed phrase field whole at 320 x ${String(height)} and 200% text`, async ({
        page,
    }) => {
        const { dialog, phrase, failList } = await openWaitingErase(page, height);
        await phrase.pressSequentially('ERASE MY DATA');
        await expect(dialog.getByText(WAIT_LINE).first()).toBeVisible();

        failList();

        await expect(dialog.getByText(WARNING_LINE).first()).toBeVisible();
        await expect(phrase).toBeFocused();
        // With the warning the line and the buttons are over half of the dialog at both heights.
        await expect.poll(() => isFootPinned(dialog)).toBe(false);
        await expect(async () => {
            await expectFieldClearOfFoot(dialog, phrase);
            const [field, card] = await Promise.all([phrase.boundingBox(), dialog.boundingBox()]);
            const edges = `field ${JSON.stringify(field)}, card ${JSON.stringify(card)}`;

            expect((field?.y ?? 0) + (field?.height ?? 0), edges).toBeLessThanOrEqual(
                (card?.y ?? 0) + (card?.height ?? 0) + 0.5,
            );
        }).toPass({ timeout: 5000 });
    });
}

/** A low window: the dialog opens at its title, and the first Tab brings the first control whole above the foot. */
test('the erase dialog starts at its title, and Tab brings the first control into view, at 640 x 360', async ({
    page,
}) => {
    await page.setViewportSize({ width: 640, height: 360 });
    await signInWithTicket(page);
    const viewerId = await readViewerAppId(page);
    await mockRecipeApi(page, {
        viewerId,
        paidFeatures: 'granted',
        recipes: [
            makeRecipeDetail({
                id: PRIVATE_RECIPE_ID,
                ownerId: viewerId,
                title: 'My Private Recipe',
                visibility: 'private',
            }),
        ],
    });

    await page.goto(route('/profile'));
    await page.getByRole('button', { name: 'Erase my data' }).click();
    const dialog = page.getByRole('dialog', { name: 'Erase my data' });
    const recipe = dialog.getByRole('checkbox', { name: 'My Private Recipe' });
    await expect(recipe).toBeAttached();
    const title = dialog.getByRole('heading', { name: 'Erase my data' });
    await expect(title).toBeFocused();
    await expect(title).toBeInViewport({ ratio: 1 });
    // Partly under the foot, where the browser's own focus scroll leaves a row unless the foot is allowed for.
    await scrollPartlyUnderFoot(page, dialog, recipe);

    await page.keyboard.press('Tab');

    await expect(recipe).toBeFocused();
    await expect(async () => {
        const [box, card] = await Promise.all([recipe.boundingBox(), dialog.boundingBox()]);

        expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual((await footTopOf(dialog)) + 0.5);
        expect(box?.y ?? 0).toBeGreaterThanOrEqual(card?.y ?? 0);
    }).toPass({ timeout: 5000 });

    // Back from the first control: the title is reached by code only, so it is no stop.
    await page.keyboard.press('Shift+Tab');

    await expect(recipe).not.toBeFocused();
    await expect(title).not.toBeFocused();
});
