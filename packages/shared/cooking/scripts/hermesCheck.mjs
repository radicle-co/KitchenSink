#!/usr/bin/env node
/**
 * Runs the doneness path on the Hermes VM and on Node, and fails on the first difference (plan 0016, R1-5).
 *
 * What it proves: the `\p{L}`, `\p{M}` and `\p{N}` regex classes, `String.prototype.normalize`'s call sites, and
 * `unicode-segmenter`'s `countGraphemes` give the same answer on Hermes as on Node, row by row, for the AE6 lines, the
 * tokeniser rows (decomposed accent and the "ﬁ" ligature included) and every row of the labelled cue corpus.
 * What it does NOT prove: `normalize` itself on a phone (this Linux VM links the system ICU; Android and Apple do
 * not), which `stepDigest.ts` already relies on in the same path.
 *
 * Use: HERMES_VM=/path/to/hermes node scripts/hermesCheck.mjs
 * The VM must be built from the SAME Hermes release as the repo's `hermes-compiler` (the bytecode must load).
 * The repo ships `hermesc` only. To build the VM (Linux):
 *   git clone --depth 1 --branch hermes-v250829098.0.14 https://github.com/facebook/hermes.git
 *   cmake -S hermes -B build -G Ninja -DCMAKE_BUILD_TYPE=Release -DHERMES_ENABLE_TEST_SUITE=OFF \
 *     -DCMAKE_PREFIX_PATH=<a prefix holding ICU headers (libicu-dev) and lib symlinks> -DICU_ROOT=<same>
 *   cmake --build build --target hermes   # the VM is build/bin/hermes
 * React Native 0.86 runs Hermes V1 unless RCT_HERMES_V1_ENABLED=0 (react-native/sdks/hermes-engine/hermes-utils.rb),
 * and `sdks/.hermesv1version` names this tag.
 *
 * Exit code: 0 when every row is identical, 1 on any difference, a missing VM, or a failed step. Nothing is skipped.
 *
 * @sideEffect Writes a bundle and bytecode to a temp directory it removes at the end, and runs two child processes.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { build } from 'esbuild';

const root = fileURLToPath(new URL('..', import.meta.url));
const vm = process.env['HERMES_VM'];
const hermesc = join(
    dirname(createRequire(import.meta.url).resolve('hermes-compiler/package.json')),
    'hermesc',
    'linux64-bin',
    'hermesc',
);

/**
 * Why the check cannot run, or `undefined` when it can.
 *
 * @sideEffect Reads the file system (`existsSync`).
 */
function whyNotReady() {
    if (vm === undefined || !existsSync(vm)) {
        return 'HERMES_VM must name a built Hermes VM binary (see the header of this script). Nothing is skipped.';
    }

    return existsSync(hermesc) ? undefined : `hermesc not found at ${hermesc}`;
}

const missing = whyNotReady();

if (missing !== undefined) {
    console.error(missing);
    process.exitCode = 1;
} else {
    const work = mkdtempSync(join(tmpdir(), 'hermesCheck-'));

    try {
        const bundle = join(work, 'bundle.js');
        const bytecode = join(work, 'bundle.hbc');

        await build({
            entryPoints: [join(root, 'scripts/hermesEntry.ts')],
            outfile: bundle,
            bundle: true,
            format: 'iife',
            target: 'es2019',
            platform: 'neutral',
            mainFields: ['module', 'main'],
            logLevel: 'error',
        });

        execFileSync(hermesc, ['-emit-binary', '-out', bytecode, bundle], { stdio: 'inherit' });

        const run = (file, args) => execFileSync(file, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).trim();
        const node = JSON.parse(run(process.execPath, [bundle]));
        const hermes = JSON.parse(run(vm, ['-b', bytecode]));
        const rows = Object.keys(node);
        const differing = rows.filter((row) => JSON.stringify(node[row]) !== JSON.stringify(hermes[row]));

        for (const row of rows) {
            console.log(
                `${differing.includes(row) ? 'DIFF' : 'same'}  node=${JSON.stringify(node[row])}  hermes=${JSON.stringify(hermes[row])}  ${row}`,
            );
        }

        if (Object.keys(hermes).length !== rows.length || differing.length > 0) {
            console.error(`${differing.length} of ${rows.length} rows differ between Node and Hermes.`);
            process.exitCode = 1;
        } else {
            console.log(`All ${rows.length} rows are identical on Node and Hermes.`);
        }
    } finally {
        rmSync(work, { recursive: true, force: true });
    }
}
