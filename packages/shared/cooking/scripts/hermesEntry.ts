/**
 * The entry the Hermes check bundles (plan 0016, R1-5). It runs the doneness path on a fixed set of rows and prints ONE
 * line of JSON. The script runs the same bundle on Node and on the Hermes VM and compares the lines row by row.
 */
import { countGraphemes } from 'unicode-segmenter/grapheme';

import { DONE_CUE_ROWS } from '../src/__fixtures__/doneCues.js';
import { ENGLISH_LINE_ROWS } from '../src/__fixtures__/englishLineRows.js';
import { HERMES_GRAPHEME_ROWS } from '../src/__fixtures__/graphemeLines.js';
import { readDonenessCue } from '../src/doneCue.js';
import { readDuration } from '../src/duration.js';
import { isEnglishLine } from '../src/englishLine.js';

const cueText = (line: string): string | null => {
    const reading = readDuration(line);
    const span = reading.kind === 'one' ? readDonenessCue(line, reading) : undefined;

    return span === undefined ? null : line.slice(span.start, span.end);
};

const results: Record<string, unknown> = {};

for (const row of ENGLISH_LINE_ROWS) {
    results[`english: ${row.why}`] = isEnglishLine(row.line);
}

for (const line of HERMES_GRAPHEME_ROWS) {
    results[`graphemes: ${JSON.stringify(line)}`] = countGraphemes(line);
}

for (const row of DONE_CUE_ROWS) {
    results[`cue: ${row.line}`] = cueText(row.line);
}

const host = globalThis as { print?: (text: string) => void; console?: { log: (text: string) => void } };
const emit = host.print ?? host.console?.log.bind(host.console);

if (emit === undefined) {
    throw new Error('hermesEntry: the host has neither print nor console.log, so the results cannot be printed');
}

emit(JSON.stringify(results));
