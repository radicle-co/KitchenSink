/**
 * Which screenshot files a run wrote: the PNGs under a folder (flows write into subfolders such as `baselines/`) whose file time falls between two instants, read on the clock
 * of the machine that wrote them. A shot already there before the window opens is never listed, because a flow that
 * failed before its `takeScreenshot` leaves the earlier run's file under the same name.
 *
 * Maestro writes `takeScreenshot` files into its working folder: the repository's mobile folder on this machine for an
 * Android lane here, and `<run tree>/mobile` on the Mac for every Mac lane (`bin/mac/maestroShim.sh`). A Mac lane's
 * file times are the Mac's, so the window is read from the Mac's own clock, never this one (redteam N7).
 *
 * @pattern Strategy — a local and a Mac {@link ShotLister}.
 * @sideEffect Reads folders, or runs `date` and `find` on the Mac.
 */
import { readdirSync, statSync } from 'node:fs';
import path from 'node:path';

import type { ShotLister } from './laneTypes.js';
import { remote } from './macSession.js';

/** The PNGs of these folders on THIS machine, by this machine's clock. */
export function createLocalShotLister(folders: readonly string[]): ShotLister {
    return {
        nowMs: () => Promise.resolve(Date.now()),
        between: (fromMs, toMs) =>
            Promise.resolve(
                folders.flatMap((folder) => {
                    let names: string[];

                    try {
                        names = readdirSync(folder, { recursive: true, encoding: 'utf8' });
                    } catch {
                        return [];
                    }

                    return names
                        .filter((name) => name.endsWith('.png'))
                        .map((name) => path.join(folder, name))
                        .filter((file) => {
                            const modified = statSync(file).mtimeMs;

                            return modified >= fromMs && modified <= toMs;
                        })
                        .sort();
                }),
            ),
    };
}

export interface MacShotListerOptions {
    /** One command line on the Mac; resolves with its stdout. */
    ssh(command: string): Promise<string>;
    /** The Mac folder Maestro writes into (`<run tree>/mobile`); asked when listing, because the run tree exists only once the host is open. */
    folder(): string;
}

/**
 * The PNGs of the Mac folder, by the Mac's clock. File times have whole-second resolution, so a file counts when any
 * part of its second falls in the window.
 */
export function createMacShotLister(options: MacShotListerOptions): ShotLister {
    return {
        nowMs: async () => Number((await options.ssh('date +%s')).trim()) * 1000,
        between: async (fromMs, toMs) => {
            const out = await options.ssh(
                `${remote('find', options.folder(), '-name', '*.png', '-exec', 'stat', '-f', '%m %N')} {} +`,
            );

            return out
                .split('\n')
                .flatMap((line) => {
                    const match = /^(\d+) (.+\.png)$/u.exec(line.trim());

                    return match === null ? [] : [{ startMs: Number(match[1]) * 1000, file: match[2] ?? '' }];
                })
                .filter(({ startMs }) => startMs + 999 >= fromMs && startMs <= toMs)
                .map(({ file }) => file)
                .sort();
        },
    };
}
