/**
 * Runs inside an image, from the staged copy: import the entry points by package name, as a service does, and
 * compute the golden set on the image's engine. Plain JavaScript, because the images run no TypeScript.
 *
 * @sideEffect Prints the engine's Unicode version and every mismatch, and sets the exit code.
 */
import { comparisonForm } from '@kitchensink/wording-fingerprint/comparison-words';
import { GOLDEN_RUNS, GOLDEN_SET, GOLDEN_TITLES, goldenMismatches } from '@kitchensink/wording-fingerprint/golden-set';
import { keyedShingleHash } from '@kitchensink/wording-fingerprint/keyed-shingle-hash';
import { mixedScriptWords } from '@kitchensink/wording-fingerprint/script-mix';
import { fingerprint } from '@kitchensink/wording-fingerprint/word-shingles';

const rows = [GOLDEN_SET.length, GOLDEN_RUNS.length, GOLDEN_TITLES.length];
const hasher = keyedShingleHash({ keyVersion: 1, key: 'k'.repeat(43) });

console.log(
    `Node ${process.version}, Unicode ${process.versions.unicode}, ` +
        `${rows[0]} golden texts, ${rows[1]} run rows, ${rows[2]} title rows`,
);

const failures = [
    ...goldenMismatches(),
    ...(comparisonForm('\u0412ake the pan') === 'bake the pan' ? [] : ['comparisonForm']),
    ...(mixedScriptWords('Th\u0435 pan').length === 1 ? [] : ['mixedScriptWords']),
    ...(fingerprint('Stir well', 2, hasher).hashes.size === 1 ? [] : ['fingerprint']),
];

for (const failure of failures) {
    console.error(failure);
}

process.exitCode = failures.length === 0 && rows.every((count) => count > 0) ? 0 : 1;
