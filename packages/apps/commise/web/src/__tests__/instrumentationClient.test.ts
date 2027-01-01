/**
 * The browser Sentry config keeps ONE release-health session per document load.
 *
 * The SDK's default `browserSessionIntegration` uses `lifecycle: 'route'`: every history write that changes the address
 * ends the session and starts a new one. In this app a history write records state, not a visit, so each page load
 * sent a chain of session envelopes, each new `sid` starting when the last one ended.
 *
 * This runs the REAL browser SDK over the real config, so it proves the override takes effect (a user integration
 * replaces the default of the same name), not just that the config mentions it.
 *
 * It also reads the sent envelopes: an element is sent as its structure (tag, id, class and type).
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
const sentEnvelope = async (type: 'event' | 'span' | 'transaction'): Promise<string[]> => {
    await Sentry.flush(2_000);

    const envelopes = fetchStub.mock.calls
        .map(([, init]) => (typeof init?.body === 'string' ? init.body.split('\n') : []))
        .filter((lines) => lines[1]?.startsWith(`{"type":"${type}"`));

    expect(envelopes).toHaveLength(1);

    return envelopes[0] ?? [];
};

const parsed = (line: string | undefined): unknown => JSON.parse(line ?? 'null');

/** The parts of a sent error or transaction that these tests read. */
interface SentPayload {
    breadcrumbs?: Array<{ category?: string; message?: string }>;
    extra?: { arguments?: Array<{ target?: string }> };
    contexts?: { trace?: { data?: Record<string, unknown> } };
}

const sentPayload = (line: string | undefined): SentPayload => JSON.parse(line ?? 'null') as SentPayload;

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
            '<section aria-label="sloe"><button class="btn" aria-label="yuzu" type="button">x</button></section>' +
            '<button class="named" name="kiwi" title="medlar">y</button>' +
            '<div><img class="hero" alt="guava"></div>';

        for (const selector of ['.btn', '.named', '.hero']) {
            document.querySelector<HTMLElement>(selector)?.click();
        }

        Sentry.captureException(new Error('press probe'));

        const lines = await sentEnvelope('event');
        const clicks = ['section > button.btn[type=button]', 'body > button.named', 'body > div > img.hero'];

        const pressed = sentPayload(lines[2]).breadcrumbs?.filter(({ category }) => category === 'ui.click');

        expect(pressed?.map(({ message }) => message)).toEqual(clicks);
        expect(lines.join('\n')).not.toMatch(/sloe|yuzu|kiwi|medlar|guava/u);
        expect(lines[2]).toContain('press probe');
    });

    it('sends the structure of an element that a failing listener was given', async () => {
        document.body.innerHTML = '<button class="key" aria-label="quenelle" type="button">x</button>';

        const button = document.querySelector('button');

        // The listener's error is reported by the DOM a second time; it stops here.
        const silence = (event: ErrorEvent): void => {
            event.preventDefault();
        };

        window.addEventListener('error', silence);
        button?.addEventListener('keydown', () => {
            throw new Error('listener probe');
        });
        button?.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'a' }));
        window.removeEventListener('error', silence);

        const lines = await sentEnvelope('event');

        expect(sentPayload(lines[2]).extra?.arguments?.[0]?.target).toBe(
            '[HTMLElement: body > button.key[type=button]]',
        );
        expect(lines.join('\n')).not.toContain('quenelle');
    });

    it('sends the structure of an element that names a span, in the header too', async () => {
        sendSpan('a.link[aria-label="medlar"]');

        const lines = await sentEnvelope('span');

        expect(parsed(lines[0])).toMatchObject({ trace: { transaction: 'a.link' } });
        expect(parsed(lines[2])).toMatchObject({ description: 'a.link', op: 'ui.interaction.click' });
        expect(lines.join('\n')).not.toContain('medlar');
    });

    it('sends the structure of an element in the trace data of a transaction', async () => {
        Sentry.withActiveSpan(null, () => {
            Sentry.startSpan(
                { name: 'load page', attributes: { 'lcp.element': 'img.hero[alt="damson"]' } },
                () => undefined,
            );
        });

        const lines = await sentEnvelope('transaction');

        expect(sentPayload(lines[2]).contexts?.trace?.data?.['lcp.element']).toBe('img.hero');
        expect(lines.join('\n')).not.toContain('damson');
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
