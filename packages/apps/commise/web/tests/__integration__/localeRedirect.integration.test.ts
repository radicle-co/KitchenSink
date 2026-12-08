// @vitest-environment node
/**
 * INTEGRATION tier for the locale redirect: the real `next/server` request and response, with only Clerk's wrapper
 * unwrapped (a third-party auth boundary the callback does not depend on).
 *
 * ⛔ WHY THIS TIER EXISTS, given `tests/middleware.test.ts`. That suite stubs `NextResponse` with
 * `url.toString()`, so it cannot prove the STATUS (`307`), nor how Next writes the query string and the basePath into
 * the `Location` header. This one runs the real `NextRequest` and `NextResponse` and reads the header a browser reads.
 * It imports the real `@commise/i18n` and recipe-core (nothing is mocked), so a broken re-export or matcher default
 * fails here too.
 */
import { NextRequest } from 'next/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@clerk/nextjs/server', () => ({
    clerkMiddleware: (handler: unknown) => handler,
}));

type Handler = (auth: unknown, req: NextRequest) => Promise<Response>;

/** Run the middleware callback on a real request; `basePath` is the build's, as Next strips it from `nextUrl`. */
async function run(path: string, init: { basePath?: string; headers?: Record<string, string> } = {}) {
    const { default: middleware } = await import('@/middleware');
    const request = new NextRequest(`https://app.test${init.basePath ?? ''}${path}`, {
        headers: { 'accept-language': 'en-US,en;q=0.9', ...init.headers },
        nextConfig: init.basePath === undefined ? undefined : { basePath: init.basePath },
    });

    return (middleware as unknown as Handler)(undefined, request);
}

/** The `Location` header minus the origin, so a row reads as the address a browser lands on. */
function locationOf(response: Response): string | null {
    const header = response.headers.get('location');

    return header === null ? null : header.replace('https://app.test', '');
}

describe('the old-locale redirect, on the real next/server', () => {
    it('answers one 307 to /en-US with the path and the query kept (AE3)', async () => {
        const response = await run('/en/recipes?utm_source=share');

        expect(response.status).toBe(307);
        expect(locationOf(response)).toBe('/en-US/recipes?utm_source=share');
    });

    it('keeps the query byte for byte and in order', async () => {
        expect(locationOf(await run('/en/recipes?a=1&b=x%20y'))).toBe('/en-US/recipes?a=1&b=x%20y');
    });

    it('adds no trailing ? when there is no query', async () => {
        expect(locationOf(await run('/en/recipes'))).toBe('/en-US/recipes');
    });

    it('maps the bare /en, with its query, to /en-US', async () => {
        expect(locationOf(await run('/en?utm_source=x'))).toBe('/en-US?utm_source=x');
    });

    it('keeps a Clerk-shaped query on the sso-callback path (AE4a)', async () => {
        const query = '?__clerk_status=verified&__clerk_ticket=a.b-c_d&redirect_url=%2Fen-US%2Fcollections%2Fabc';

        expect(locationOf(await run(`/en/sign-in/sso-callback${query}`))).toBe(`/en-US/sign-in/sso-callback${query}`);
    });

    it('sends a signed-out /en/collections/abc to /en-US/collections/abc, the address the sign-in return keeps (AE2)', async () => {
        const response = await run('/en/collections/abc');

        expect(response.status).toBe(307);
        expect(locationOf(response)).toBe('/en-US/collections/abc');
    });

    it('keeps the basePath of a path-routed preview and never doubles it', async () => {
        const response = await run('/en/recipes?x=1', { basePath: '/pr-9' });

        expect(response.status).toBe(307);
        expect(locationOf(response)).toBe('/pr-9/en-US/recipes?x=1');
    });

    it('answers an RSC fetch from an open tab with the same one 307, _rsc kept (N1)', async () => {
        const response = await run('/en/recipes?_rsc=abc', { headers: { RSC: '1' } });

        expect(response.status).toBe(307);
        expect(locationOf(response)).toBe('/en-US/recipes?_rsc=abc');
    });

    it('sends a French browser on a bare path to en-US, a shipped locale', async () => {
        const response = await run('/recipes', { headers: { 'accept-language': 'fr-FR,fr;q=0.9' } });

        expect(locationOf(response)).toBe('/en-US/recipes');
    });

    it('lets a shipped path through with no redirect', async () => {
        const response = await run('/en-US/recipes?x=1');

        expect(response.headers.get('location')).toBeNull();
        expect(response.status).toBe(200);
    });

    it('never touches the API or the platform namespace', async () => {
        for (const path of ['/api/x', '/_vercel/insights/script.js']) {
            const response = await run(path);

            expect(response.headers.get('location'), path).toBeNull();
        }
    });
});
