import { expect, test } from '@playwright/test';

import { BASE_PATH } from './utils/basePath';
import { signInWithTicket } from './utils/auth';

/**
 * 003A U12, T006d: what no lower tier can run, hydration and the CDN. An address names its region, and the page
 * formats dates from the ADDRESS, never from the browser (R2-KTD7). A component test cannot run hydration, so the
 * US-browser row is here. Roles and labels only; no test ids, no timeouts.
 */
test.describe('a region address (T006d)', () => {
    // A browser whose own region is US, on a UK address.
    test.use({ locale: 'en-US' });

    test('at /en-GB/ a US-region browser shows the UK date form, and hydration does not flip it', async ({ page }) => {
        const mismatches: string[] = [];

        page.on('console', (message) => {
            if (/hydrat/iu.test(message.text())) {
                mismatches.push(message.text());
            }
        });

        await signInWithTicket(page);
        await page.goto(`${BASE_PATH}/en-GB`);

        // Home's date line is day first in the UK form ("Sunday 31 May"), not the US "Sunday, May 31". It is rendered
        // after mount through the hydration gate (#144), so this reads the settled text.
        await expect(page.getByText(/^\w+day,? \d{1,2} [A-Za-z]+$/u)).toBeVisible();
        await expect(page.getByText(/^\w+day, [A-Za-z]+ \d{1,2}$/u)).toHaveCount(0);
        await expect(page).toHaveURL(new RegExp(`${BASE_PATH}/en-GB/?$`, 'u'));
        expect(mismatches).toEqual([]);
    });

    test('two Accept-Language values on one URL give two Locations, and the 307 is never a CDN hit', async ({
        playwright,
        baseURL,
    }) => {
        const locationFor = async (acceptLanguage: string) => {
            const context = await playwright.request.newContext({
                baseURL,
                extraHTTPHeaders: { 'Accept-Language': acceptLanguage },
            });
            const response = await context.get(`${BASE_PATH}/recipes`, { maxRedirects: 0 });
            const result = {
                status: response.status(),
                location: new URL(response.headers()['location'] ?? '', baseURL).pathname,
                cdn: response.headers()['x-vercel-cache'],
                cacheControl: response.headers()['cache-control'],
            };

            await context.dispose();

            return result;
        };

        const gb = await locationFor('en-GB');
        const fr = await locationFor('fr-FR');

        expect([gb.status, fr.status]).toEqual([307, 307]);
        expect([gb.location, fr.location]).toEqual([`${BASE_PATH}/en-GB/recipes`, `${BASE_PATH}/en-FR/recipes`]);
        expect([gb.cdn, fr.cdn]).not.toContain('HIT');
        expect(gb.cacheControl).toBe('private, no-store');
    });

    test('the served HTML at /en-BR/ holds one canonical link in head, at /en-001/', async ({ request }) => {
        const response = await request.get(`${BASE_PATH}/en-BR/sign-in`);
        const html = await response.text();
        const head = /<head[\s\S]*?<\/head>/u.exec(html)?.[0] ?? '';
        const links = [...head.matchAll(/<link\b[^>]*\brel="canonical"[^>]*>/gu)].map((match) => match[0]);

        expect(response.status()).toBe(200);
        expect(links).toHaveLength(1);
        expect(links[0]).toContain(`href="${BASE_PATH}/en-001/sign-in"`);
    });
});
