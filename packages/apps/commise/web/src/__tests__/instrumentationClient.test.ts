/**
 * The browser Sentry config keeps ONE release-health session per document load.
 *
 * The SDK's default `browserSessionIntegration` uses `lifecycle: 'route'`: every history write that changes the address
 * ends the session and starts a new one. In this app a history write records state, not a visit, so each page load
 * sent a chain of session envelopes, each new `sid` starting when the last one ended.
 *
 * This runs the REAL browser SDK over the real config, so it proves the override takes effect (a user integration
 * replaces the default of the same name), not just that the config mentions it.
 */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

import * as Sentry from '@sentry/nextjs';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// Vitest resolves `@sentry/nextjs` with the `node` condition, which is the SERVER SDK. The browser build is the one
// `instrumentation-client.ts` runs in, so the test loads it from beside the resolved entry.
vi.mock('@sentry/nextjs', async () => {
    const serverEntry = createRequire(import.meta.url).resolve('@sentry/nextjs');
    const clientEntry = join(dirname(serverEntry), '..', 'esm', 'index.client.js');

    return vi.importActual(clientEntry);
});

const fetchStub = vi.fn<typeof fetch>(() => Promise.resolve(new Response(null, { status: 200 })));

/** The lines of the one sent envelope that carries an item of this type: header, item header, payload. */
const sentEnvelope = async (type: 'event' | 'span'): Promise<string[]> => {
    await Sentry.flush(2_000);

    const envelopes = fetchStub.mock.calls
        .map(([, init]) => (typeof init?.body === 'string' ? init.body.split('\n') : []))
        .filter((lines) => lines[1]?.startsWith(`{"type":"${type}"`));

    expect(envelopes).toHaveLength(1);

    return envelopes[0] ?? [];
};

const parsed = (line: string | undefined): unknown => JSON.parse(line ?? 'null');

/** Sends a standalone span with no parent, so that the envelope header takes its name from this span. */
const sendSpan = (name: string, attributes: Record<string, string> = {}): void => {
    Sentry.withActiveSpan(null, () => {
        Sentry.startInactiveSpan({
            name,
            op: 'ui.interaction.click',
            attributes,
            experimental: { standalone: true },
        }).end();
    });
};

describe('instrumentation-client', () => {
    beforeAll(async () => {
        vi.stubEnv('NEXT_PUBLIC_SENTRY_DSN', 'https://public@o0.ingest.sentry.io/1');
        // A sent envelope must not reach the network.
        vi.stubGlobal('fetch', fetchStub);
        await import('../instrumentation-client');
    });

    beforeEach(async () => {
        await Sentry.flush(2_000);
        fetchStub.mockClear();
    });

    afterAll(async () => {
        await Sentry.close();
        vi.unstubAllEnvs();
        vi.unstubAllGlobals();
    });

    it('keeps the page-load session across address changes', () => {
        const started = Sentry.getIsolationScope().getSession()?.sid;

        expect(started).toEqual(expect.any(String));

        window.history.replaceState(null, '', '/en-US/discover');
        window.history.replaceState(null, '', '/en-US/discover?query=soup');
        window.history.pushState(null, '', '/en-US/recipes/1');

        expect(Sentry.getIsolationScope().getSession()?.sid).toBe(started);
    });

    it('keeps the default error capture', () => {
        const client = Sentry.getClient();

        expect(client?.getIntegrationByName('GlobalHandlers')).toBeDefined();
        expect(client?.getIntegrationByName('BrowserSession')).toBeDefined();
    });

    it('sends the structure of a pressed element', async () => {
        document.body.innerHTML =
            '<section aria-label="sloe"><button class="btn" aria-label="yuzu" type="button">x</button></section>';
        document.querySelector('button')?.click();

        Sentry.captureException(new Error('press probe'));

        const lines = await sentEnvelope('event');

        expect(parsed(lines[2])).toMatchObject({
            breadcrumbs: expect.arrayContaining([
                expect.objectContaining({ category: 'ui.click', message: 'section > button.btn[type=button]' }),
            ]),
        });
        expect(lines.join('\n')).not.toMatch(/sloe|yuzu/u);
        expect(lines[2]).toContain('press probe');
    });

    it('sends the structure of an element that names a span, in the header too', async () => {
        sendSpan('a.link[aria-label="medlar"]');

        const lines = await sentEnvelope('span');

        expect(parsed(lines[0])).toMatchObject({ trace: { transaction: 'a.link' } });
        expect(parsed(lines[2])).toMatchObject({ description: 'a.link', op: 'ui.interaction.click' });
        expect(lines.join('\n')).not.toContain('medlar');
    });

    it('leaves the name and source of another span', async () => {
        sendSpan('load recipes', { 'sentry.source': 'route' });

        const lines = await sentEnvelope('span');

        expect(parsed(lines[0])).toMatchObject({ trace: { transaction: 'load recipes' } });
        expect(parsed(lines[2])).toMatchObject({
            description: 'load recipes',
            data: { 'sentry.source': 'route' },
        });
    });
});
