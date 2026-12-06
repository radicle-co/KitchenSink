/**
 * Which screenshot files a run wrote: the PNGs under a folder (flows write into subfolders such as `baselines/`) whose
 * file time falls between two instants, read on the clock of the machine that wrote them. A shot already there before
 * the window opens is never listed, because a flow that failed before its `takeScreenshot` leaves the earlier run's
 * file under the same name. A listing that cannot be made says so (`'not-collected'`); it is never an empty list.
 *
 * Maestro writes `takeScreenshot` files into its working folder: the repository's mobile folder on this machine for an
 * Android lane here, and `<run tree>/mobile` on the Mac for every Mac lane (`bin/mac/maestroShim.sh`). A Mac lane's
 * file times are the Mac's, so the window is read from the Mac's own clock, never this one (redteam N7).
 *
 * shortcut: iOS and Mac-hosted Android write into the SAME Mac folder, so in a run of both platforms each platform's
 * list holds the other's PNGs. A shot is size evidence only from a run of ONE platform with one lane until a per-platform
 * subfolder exists; upgrade when T5 needs both platforms in one run.
 *
 * @pattern Strategy — a local and a Mac {@link ShotLister}.
 * @sideEffect Reads folders, or runs `date` and `find` on the Mac.
 */
import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';

import type { ShotLister } from './laneTypes.js';
import { remote } from './macSession.js';

/** Folders a flow never writes into, and that are large: the walk skips them. */
const SKIPPED = new Set(['node_modules', '.git', 'android', 'ios', '.turbo', '.expo']);

async function walk(folder: string, found: string[]): Promise<void> {
    for (const entry of await readdir(folder, { withFileTypes: true })) {
        const full = path.join(folder, entry.name);

        if (entry.isDirectory()) {
            if (!SKIPPED.has(entry.name) && !entry.name.startsWith('dist')) {
                await walk(full, found);
            }
        } else if (entry.name.endsWith('.png')) {
            found.push(full);
        }
    }
}

/** The PNGs under these folders on THIS machine, by this machine's clock. A walk that fails is `'not-collected'`. */
export function createLocalShotLister(folders: readonly string[]): ShotLister {
    return {
        nowMs: () => Promise.resolve(Date.now()),
        between: async (fromMs, toMs) => {
            try {
                const all: string[] = [];

                for (const folder of folders) {
                    await walk(folder, all);
                }

                const inside: string[] = [];

                for (const file of new Set(all)) {
                    const modified = (await stat(file)).mtimeMs;

                    if (modified >= fromMs && modified <= toMs) {
                        inside.push(file);
                    }
                }

                return inside.sort();
            } catch {
                return 'not-collected';
            }
        },
    };
}

/** Where Maestro writes on the Mac, given the run's tree (`KS_MAC_TREE`): written once, here. */
export const macShotFolder = (tree: string): string => `${tree}/mobile`;

export interface MacShotListerOptions {
    /** One command line on the Mac; resolves with its stdout. */
    ssh(command: string): Promise<string>;
    /** The Mac folder Maestro writes into; asked when listing, because the run tree exists only once the host is open. */
    folder(): string;
}

/**
 * The PNGs of the Mac folder, by the Mac's clock. File times have whole-second resolution, so a file counts when any
 * part of its second falls in the window. Fails closed: output that is not what `date` and `find` print throws, and the
 * session records `'not-collected'`.
 */
export function createMacShotLister(options: MacShotListerOptions): ShotLister {
    return {
        nowMs: async () => {
            const out = (await options.ssh('date +%s')).trim();

            if (!/^\d+$/u.test(out)) {
                throw new Error(`the Mac clock answered ${JSON.stringify(out)}, not whole seconds`);
            }

            return Number(out) * 1000;
        },
        between: async (fromMs, toMs) => {
            // The absolute path: a GNU `stat` earlier on the Mac's PATH reads `-f` as filesystem status.
            const out = (
                await options.ssh(
                    `${remote('find', options.folder(), '-name', '*.png', '-exec', '/usr/bin/stat', '-f', '%m %N')} {} +`,
                )
            ).trim();
            const lines = out === '' ? [] : out.split('\n');
            const parsed = lines.flatMap((line) => {
                const match = /^(\d+) (.+\.png)$/u.exec(line.trim());

                return match === null ? [] : [{ startMs: Number(match[1]) * 1000, file: match[2] ?? '' }];
            });

            if (parsed.length !== lines.length) {
                throw new Error(
                    `the Mac listing has ${String(lines.length - parsed.length)} line(s) that are not a time and a PNG`,
                );
            }

            return parsed
                .filter(({ startMs }) => startMs + 999 >= fromMs && startMs <= toMs)
                .map(({ file }) => file)
                .sort();
        },
    };
}
