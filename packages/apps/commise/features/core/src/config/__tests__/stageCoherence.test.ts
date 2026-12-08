/**
 * Build-time guard against the 2026-08-07 production outage.
 *
 * WHAT HAPPENED. Vercel's Production environment carried a SANDBOX Clerk publishable key
 * (`pk_test_…` decoding to `nice-fowl-6.clerk.accounts.dev`) while `NEXT_PUBLIC_IDENTITY_API_URL` and
 * `NEXT_PUBLIC_RECIPE_API_URL` pointed at the PRODUCTION services. The identity service verifies Clerk
 * tokens networklessly against the production PEM, so every token the browser minted failed signature
 * verification, `GET /api/v1/users/me` returned a permanent 401, and the app's redirect-to-sign-in
 * handler turned that into an infinite loop between `/en-US` and `/en-US/sign-in?redirect_url=%2Fen-US`.
 *
 * WHY NOTHING CAUGHT IT. `src/config/env.ts` exists precisely to stop a wrong endpoint reaching
 * browsers — its docblock recounts the `http://localhost:3000` fallback incident — but its `client`
 * schema declared only the two API URLs. `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` was in NO schema and read
 * by NO source file: `@clerk/nextjs` picks it up implicitly, so its only existence was a string typed
 * into a dashboard. No IaC, no drift check, no review. `.env.template` says as much: "CI cannot catch
 * this class of gap… The only signal is a production deployment."
 *
 * WHY COHERENCE, NOT "PROD MUST BE pk_live". The defect was that the token ISSUER and the token
 * VERIFIER were different Clerk instances. That can happen in either direction — a `pk_live` key
 * against sandbox endpoints is equally broken, and would be equally invisible. Asserting coherence
 * catches both and stays stage-agnostic, so this guard does not need to know which stage it is running
 * in. That matters because the build does not reliably know either.
 *
 * KNOWN DUPLICATION, stated rather than hidden: `packages/infra/global/__tests__/prodWebSurface.ts`
 * implements the same classification for the RUNTIME probe against live production. The rule
 * ("production endpoints require a production Clerk instance") is one piece of knowledge in two places
 * — a build-time check in this package and a post-deploy check in another. Extracting it to a shared
 * package is the correct end state and is recorded as follow-up; it is not done here because the other
 * copy lives in a test directory that this package cannot import from.
 */
import { describe, it, expect } from 'vitest';

import { classifyClerkKey, classifyEndpointStage, findStageIncoherence } from '../stageCoherence.js';

/** The real sandbox key shape: base64 payload decodes to `nice-fowl-6.clerk.accounts.dev$`. */
const SANDBOX_KEY = 'pk_test_bmljZS1mb3dsLTYuY2xlcmsuYWNjb3VudHMuZGV2JA';
/** The real production key shape: decodes to `clerk.commise.app$`. */
const PROD_KEY = 'pk_live_Y2xlcmsuY29tbWlzZS5hcHAk';

describe('classifyClerkKey', () => {
    it('decodes a production key to its Frontend API host', () => {
        expect(classifyClerkKey(PROD_KEY)).toEqual({ kind: 'live', fapiHost: 'clerk.commise.app' });
    });

    it('decodes a sandbox/development key to its Frontend API host', () => {
        expect(classifyClerkKey(SANDBOX_KEY)).toEqual({
            kind: 'test',
            fapiHost: 'nice-fowl-6.clerk.accounts.dev',
        });
    });

    it('returns null for a value that is not a Clerk publishable key', () => {
        expect(classifyClerkKey('sk_live_abc')).toBeNull();
        expect(classifyClerkKey('not-a-key')).toBeNull();
        expect(classifyClerkKey('')).toBeNull();
    });

    it('returns null for a decodable payload that lacks the `$` terminator — Clerk never issued it', () => {
        // The terminator is part of the key format, not decoration. Treating it as optional lets any
        // base64 string that happens to decode pass as an instance — `foo` would classify as a live
        // instance at `foo`, and the coherence guard would then wave a key clerk-js cannot initialize with.
        expect(classifyClerkKey(`pk_live_${btoa('clerk.commise.app')}`)).toBeNull();
        expect(classifyClerkKey(`pk_live_${btoa('foo')}`)).toBeNull();
        expect(classifyClerkKey(`pk_test_${btoa('nice-fowl-6.clerk.accounts.dev')}`)).toBeNull();
    });

    it('returns null when the terminated payload is not a Frontend API host', () => {
        // Clerk's own `isValidDecodedPublishableKey`: exactly ONE trailing `$`, and a `.` in what remains.
        expect(classifyClerkKey(`pk_live_${btoa('foo$')}`)).toBeNull(); // single label — never a FAPI host
        expect(classifyClerkKey(`pk_live_${btoa('$')}`)).toBeNull(); // nothing before the terminator
        expect(classifyClerkKey(`pk_live_${btoa('clerk.commise.app$$')}`)).toBeNull(); // exactly one `$`
        expect(classifyClerkKey(`pk_live_${btoa('clerk$commise.app$')}`)).toBeNull(); // interior `$`
    });

    it('is the VENDOR rule, not a stricter one of ours — a key Clerk accepts must not fail the build', () => {
        // The guard exists to stop an incoherent PAIR shipping, never to second-guess Clerk on key format.
        // A hostname regex of our own invention was written first and discarded here: it rejected payloads
        // `isValidDecodedPublishableKey` accepts, which would fail a build that would have worked.
        expect(classifyClerkKey(`pk_live_${btoa('clerk.commise.app.$')}`)).toEqual({
            kind: 'live',
            fapiHost: 'clerk.commise.app.',
        });
        expect(classifyClerkKey(`pk_test_${btoa('a.b$')}`)).toEqual({ kind: 'test', fapiHost: 'a.b' });
    });
});

describe('classifyEndpointStage', () => {
    it('recognises the production hosts', () => {
        expect(classifyEndpointStage('https://identity.commise.app')).toBe('production');
        expect(classifyEndpointStage('https://recipe.commise.app')).toBe('production');
    });

    it('recognises sandbox and per-PR hosts as non-production', () => {
        expect(classifyEndpointStage('https://identity.sandbox.commise.app')).toBe('non-production');
        expect(classifyEndpointStage('https://recipe-pr-73.commise.app')).toBe('non-production');
    });

    it('recognises localhost as local', () => {
        expect(classifyEndpointStage('http://localhost:3000')).toBe('local');
    });

    // The Android emulator's host alias (eas.json `e2e`, .env.template) and a developer's LAN address (the template's
    // advice for a real device) are where local services are reached from a phone: both are private-network hosts.
    it.each(['http://10.0.2.2:3000', 'http://192.168.1.20:3000', 'http://172.16.0.5:4000', 'http://10.1.2.3:3002'])(
        'recognises the private-network host %s as local',
        (url) => {
            expect(classifyEndpointStage(url)).toBe('local');
        },
    );

    it.each(['http://172.32.0.1:3000', 'http://192.169.1.1:3000', 'http://11.0.0.1:3000', 'http://8.8.8.8:3000'])(
        'does not place the public address %s as local',
        (url) => {
            expect(classifyEndpointStage(url)).toBe('unknown');
        },
    );

    it('returns unknown for a host it cannot place — never a silent pass', () => {
        expect(classifyEndpointStage('https://example.org')).toBe('unknown');
    });
});

describe('findStageIncoherence — the outage, as an assertion', () => {
    it('REJECTS the exact production configuration that shipped on 2026-08-07', () => {
        const problems = findStageIncoherence({
            clerkKeyName: 'CLERK_KEY',
            clerkPublishableKey: SANDBOX_KEY,
            endpoints: {
                NEXT_PUBLIC_IDENTITY_API_URL: 'https://identity.commise.app',
                NEXT_PUBLIC_RECIPE_API_URL: 'https://recipe.commise.app',
            },
        });

        expect(problems).not.toEqual([]);
        expect(problems.join(' ')).toContain('nice-fowl-6.clerk.accounts.dev');
        expect(problems.join(' ')).toContain('identity.commise.app');
    });

    it('accepts a coherent production configuration', () => {
        expect(
            findStageIncoherence({
                clerkKeyName: 'CLERK_KEY',
                clerkPublishableKey: PROD_KEY,
                endpoints: {
                    NEXT_PUBLIC_IDENTITY_API_URL: 'https://identity.commise.app',
                    NEXT_PUBLIC_RECIPE_API_URL: 'https://recipe.commise.app',
                },
            }),
        ).toEqual([]);
    });

    it('accepts a coherent sandbox configuration', () => {
        expect(
            findStageIncoherence({
                clerkKeyName: 'CLERK_KEY',
                clerkPublishableKey: SANDBOX_KEY,
                endpoints: {
                    NEXT_PUBLIC_IDENTITY_API_URL: 'https://identity.sandbox.commise.app',
                    NEXT_PUBLIC_RECIPE_API_URL: 'https://recipe-pr-73.commise.app',
                },
            }),
        ).toEqual([]);
    });

    it('REJECTS the mirror image — a production key against sandbox endpoints', () => {
        // Equally broken and equally invisible, which is why the rule is coherence and not "prod needs live".
        const problems = findStageIncoherence({
            clerkKeyName: 'CLERK_KEY',
            clerkPublishableKey: PROD_KEY,
            endpoints: {
                NEXT_PUBLIC_IDENTITY_API_URL: 'https://identity.sandbox.commise.app',
                NEXT_PUBLIC_RECIPE_API_URL: 'https://recipe-pr-73.commise.app',
            },
        });

        expect(problems).not.toEqual([]);
    });

    it('allows a development key against localhost — the everyday local case', () => {
        expect(
            findStageIncoherence({
                clerkKeyName: 'CLERK_KEY',
                clerkPublishableKey: SANDBOX_KEY,
                endpoints: {
                    NEXT_PUBLIC_IDENTITY_API_URL: 'http://localhost:3000',
                    NEXT_PUBLIC_RECIPE_API_URL: 'http://localhost:3001',
                },
            }),
        ).toEqual([]);
    });

    it('REJECTS a production key against localhost — pk_live is domain-locked and cannot work there', () => {
        // Recorded in this repo: clerk-js aborts on localhost with a production key. Catching it at build
        // time beats discovering it as a blank page.
        expect(
            findStageIncoherence({
                clerkKeyName: 'CLERK_KEY',
                clerkPublishableKey: PROD_KEY,
                endpoints: { NEXT_PUBLIC_IDENTITY_API_URL: 'http://localhost:3000' },
            }),
        ).not.toEqual([]);
    });

    it('names the variable the key came from when it is unparseable', () => {
        expect(
            findStageIncoherence({
                clerkKeyName: 'EXPO_PUBLIC_IDP_PUBLISHABLE_KEY',
                clerkPublishableKey: 'garbage',
                endpoints: {},
            }).join('\n'),
        ).toContain('EXPO_PUBLIC_IDP_PUBLISHABLE_KEY');
    });

    it('reports an unparseable key rather than passing it through', () => {
        expect(
            findStageIncoherence({
                clerkKeyName: 'CLERK_KEY',
                clerkPublishableKey: 'garbage',
                endpoints: { NEXT_PUBLIC_IDENTITY_API_URL: 'https://identity.commise.app' },
            }),
        ).not.toEqual([]);
    });

    it('REJECTS a terminator-less pk_live against production — a malformed key is not a production instance', () => {
        // Decodable but not a key Clerk issued. Accepting it would let a build ship whose Clerk cannot
        // initialize, past the very guard that exists to stop a broken Clerk configuration reaching browsers.
        expect(
            findStageIncoherence({
                clerkKeyName: 'CLERK_KEY',
                clerkPublishableKey: `pk_live_${btoa('clerk.commise.app')}`,
                endpoints: { NEXT_PUBLIC_IDENTITY_API_URL: 'https://identity.commise.app' },
            }),
        ).not.toEqual([]);
    });

    it('reports an unknown endpoint host rather than passing it through', () => {
        // A host nobody classified is exactly where the next variant of this bug hides.
        expect(
            findStageIncoherence({
                clerkKeyName: 'CLERK_KEY',
                clerkPublishableKey: PROD_KEY,
                endpoints: { NEXT_PUBLIC_IDENTITY_API_URL: 'https://who-knows.example' },
            }),
        ).not.toEqual([]);
    });
});
