/**
 * `tsx bin/sheetBounds.ts --platform ios|android [--baseline <dump.json>] <dump.json>...` — the device proof of a
 * refused Done (003A U12-C1): read each Maestro hierarchy dump and print ONE line per dump, `BOUNDS OK` or
 * `BOUNDS FAIL`, with each element's bounds and whether a keyboard is up. Exits 1 when any dump fails, and 2 when
 * given nothing to read.
 *
 * `--baseline` names a keyboard-down dump of the same sheet, for the footer-lift signal; it applies to every dump. An
 * operator runs this bin by hand on the dumps a lane run kept; no pipeline calls it. A flag without its value exits 2.
 *
 * @sideEffect Reads the dump files and writes the verdict lines to stdout.
 */
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

import { boundsLine, judgeBounds, readSheet, type DumpNode } from '../src/maestroLanes/sheetBounds.js';

const USAGE = 'usage: sheetBounds --platform ios|android [--baseline dump.json] dump.json...\n';

const readDump = (file: string): DumpNode => JSON.parse(readFileSync(file, 'utf8')) as DumpNode;

function main(argv: readonly string[]): number {
    let parsed: { readonly values: { platform?: string; baseline?: string }; readonly positionals: string[] };

    try {
        parsed = parseArgs({
            args: [...argv],
            strict: true,
            allowPositionals: true,
            options: { platform: { type: 'string' }, baseline: { type: 'string' } },
        });
    } catch {
        process.stderr.write(USAGE);

        return 2;
    }

    const platform = parsed.values.platform ?? '';
    const files = parsed.positionals;
    const baseline = parsed.values.baseline === undefined ? undefined : readDump(parsed.values.baseline);

    if (platform === '' || files.length === 0) {
        process.stderr.write(USAGE);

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
