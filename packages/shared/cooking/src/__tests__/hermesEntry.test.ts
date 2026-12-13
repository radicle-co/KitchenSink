/**
 * The Hermes parity entry (plan 0016, R1-5; qse round 1): the bundle `scripts/hermesCheck.mjs` runs on Node and on the
 * Hermes VM. The check compares its output row by row, so a script that printed nothing, or the wrong keys, could
 * still report "identical". This runs the same bundle on Node and pins what it prints.
 */
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { fileURLToPath } from 'node:url';

import { build } from 'esbuild';
import { describe, expect, it } from 'vitest';

import { DONE_CUE_ROWS } from '../__fixtures__/doneCues.js';
import { ENGLISH_LINE_ROWS } from '../__fixtures__/englishLineRows.js';
import { HERMES_GRAPHEME_ROWS } from '../__fixtures__/graphemeLines.js';

const ENTRY = join(fileURLToPath(new URL('../..', import.meta.url)), 'scripts/hermesEntry.ts');

/** The one JSON object the entry prints through the host's `print`, as the Hermes VM would run it. */
async function runEntry(): Promise<Record<string, unknown>> {
    const bundled = await build({
        entryPoints: [ENTRY],
        bundle: true,
        write: false,
        format: 'iife',
        target: 'es2019',
        platform: 'neutral',
        mainFields: ['module', 'main'],
        logLevel: 'error',
    });
    const printed: string[] = [];

    // eslint-disable-next-line sonarjs/code-eval -- runs our own bundled entry as the Hermes VM would; no outside input
    runInNewContext(bundled.outputFiles[0]?.text ?? '', { print: (text: string) => printed.push(text) });

    expect(printed).toHaveLength(1);

    return JSON.parse(printed[0] ?? '{}') as Record<string, unknown>;
}

describe('the Hermes parity entry', () => {
    it('prints one JSON object with one key per row, and the rows hold their answers', async () => {
        const results = await runEntry();
        const keys = Object.keys(results);

        expect(keys).toHaveLength(ENGLISH_LINE_ROWS.length + HERMES_GRAPHEME_ROWS.length + DONE_CUE_ROWS.length);
        expect(results['cue: Bake for 25 minutes until golden.']).toBe('golden');
        expect(results['cue: Bake for 25 minutes at 200 °C.']).toBeNull();
        expect(results[`graphemes: ${JSON.stringify('\u{1F1EC}\u{1F1E7}')}`]).toBe(1);
        expect(results[`graphemes: ${JSON.stringify('e\u0301')}`]).toBe(1);
        expect(results[`english: ${ENGLISH_LINE_ROWS[0]?.why}`]).toBe(ENGLISH_LINE_ROWS[0]?.english);
    });
});
