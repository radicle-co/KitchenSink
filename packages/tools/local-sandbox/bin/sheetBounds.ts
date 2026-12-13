/**
 * `tsx bin/sheetBounds.ts --platform ios|android [--baseline <dump.json>] <dump.json>...` — the device proof of a
 * refused Done (003A U12-C1): read each Maestro hierarchy dump and print ONE line per dump, `BOUNDS OK` or
 * `BOUNDS FAIL`, with each element's bounds and whether a keyboard is up. Exits 1 when any dump fails, and 2 when
 * given nothing to read.
 *
 * `--baseline` names a keyboard-down dump of the same sheet, for the footer-lift signal; it is read once and applies to
 * every dump after it.
 *
 * @sideEffect Reads the dump files and writes the verdict lines to stdout.
 */
import { readFileSync } from 'node:fs';

import { boundsLine, judgeBounds, readSheet, type DumpNode } from '../src/maestroLanes/sheetBounds.js';

const readDump = (file: string): DumpNode => JSON.parse(readFileSync(file, 'utf8')) as DumpNode;

function main(argv: readonly string[]): number {
    let platform = '';
    let baseline: DumpNode | undefined;
    const files: string[] = [];

    for (let index = 0; index < argv.length; index += 1) {
        const arg = argv[index];

        if (arg === '--platform') {
            platform = argv[index + 1] ?? '';
            index += 1;
        } else if (arg === '--baseline') {
            baseline = readDump(argv[index + 1] ?? '');
            index += 1;
        } else if (arg !== undefined) {
            files.push(arg);
        }
    }

    if (platform === '' || files.length === 0) {
        process.stderr.write('usage: sheetBounds --platform ios|android [--baseline dump.json] dump.json...\n');

        return 2;
    }

    let failed = false;

    for (const file of files) {
        const reading = readSheet(readDump(file), platform, baseline);
        const verdict = judgeBounds(reading);

        failed ||= !verdict.ok;
        process.stdout.write(`${boundsLine(reading, verdict)} file=${file}\n`);
    }

    return failed ? 1 : 0;
}

process.exitCode = main(process.argv.slice(2));
