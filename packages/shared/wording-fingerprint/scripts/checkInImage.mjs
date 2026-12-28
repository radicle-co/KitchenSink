/**
 * Runs inside an image, from the staged copy: import the three entry points by package name, as a service does, and
 * compute the golden set on the image's engine. Plain JavaScript, because the images run no TypeScript.
 *
 * @sideEffect Prints the engine's Unicode version and every mismatch, and sets the exit code.
 */
import { comparisonForm } from '@kitchensink/wording-fingerprint/comparison-words';
import { GOLDEN_SET, goldenMismatches } from '@kitchensink/wording-fingerprint/golden-set';
import { mixedScriptWords } from '@kitchensink/wording-fingerprint/script-mix';

console.log(`Node ${process.version}, Unicode ${process.versions.unicode}, ${GOLDEN_SET.length} golden texts`);

const failures = [
    ...goldenMismatches(),
    ...(comparisonForm('\u0412ake the pan') === 'bake the pan' ? [] : ['comparisonForm']),
    ...(mixedScriptWords('Th\u0435 pan').length === 1 ? [] : ['mixedScriptWords']),
];

for (const failure of failures) {
    console.error(failure);
}

process.exitCode = failures.length === 0 && GOLDEN_SET.length > 0 ? 0 : 1;
