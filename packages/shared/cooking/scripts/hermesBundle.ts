import type { BuildOptions } from 'esbuild';

/**
 * How the Hermes check bundles `hermesEntry.ts` (plan 0016, R1-5). The one source: `hermesCheck.mjs` builds it to a
 * file for the Hermes VM, and `hermesEntry.test.ts` builds the same bundle in memory, so the test cannot pin a bundle
 * that Hermes never runs.
 */
export const HERMES_BUNDLE_OPTIONS = {
    bundle: true,
    format: 'iife',
    target: 'es2019',
    platform: 'neutral',
    mainFields: ['module', 'main'],
    logLevel: 'error',
} as const satisfies BuildOptions;
