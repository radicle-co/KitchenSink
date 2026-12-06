/**
 * Which screenshot files a run wrote: the PNGs under a folder (flows write into subfolders such as `baselines/`) whose
 * file time falls between two instants, read on the clock of the machine that wrote them. A shot already there before
 * the window opens is never listed, because a flow that failed before its `takeScreenshot` leaves the earlier run's
 * file under the same name. A listing that cannot be made says so (`'not-collected'`); it is never an empty list.
 *
 * On the Mac, Maestro runs in `<run tree>/mobile` (`bin/mac/maestroShim.sh`) and writes its `takeScreenshot` files
 * there for every Mac lane. Their file times are the Mac's, so the window is read from the Mac's own clock, never this
 * one (redteam N7).
 *
 * shortcut: iOS and Mac-hosted Android write into the SAME Mac folder, so in a run of both platforms each platform's
 * list holds the other's PNGs. A shot is size evidence only from a run of ONE platform with one lane until a per-platform
 * subfolder exists; upgrade when T4's real Mac run shows the folder layout, or T5 needs both platforms in one run.
 *
 * @pattern Strategy — a Mac and a not-collected {@link ShotLister}.
 * @sideEffect Runs `date` and `find` on the Mac.
 */
import type { ShotLister } from './laneTypes.js';
import { remote } from './macSession.js';

/**
 * The lister of a host whose shots are not read: the answer is always `'not-collected'`, never an empty list. This is the
 * WSL-hosted Android lane's, which is off by owner ruling; where its `takeScreenshot` files land is unsettled (the runner's
 * cwd is the repository root, the Mac shim changes into the mobile folder), so nothing here guesses.
 */
export const notCollectedShots: ShotLister = {
    // The run reads this clock for its window, but `between` ignores it: nothing is listed here.
    nowMs: () => Promise.resolve(Date.now()),
    between: () => Promise.resolve('not-collected'),
};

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

                const file = match?.[2];

                // The group is mandatory in the pattern, but an index read can be undefined at runtime (DD19): a missing
                // one is a malformed line, which the length check below reports.
                return match === null || file === undefined ? [] : [{ startMs: Number(match[1]) * 1000, file }];
            });

            if (parsed.length !== lines.length) {
                throw new Error(
                    `the Mac listing has ${String(lines.length - parsed.length)} line(s) that are not a time and a PNG`,
                );
            }

            return parsed
                .filter(({ startMs }) => startMs + 999 >= fromMs && startMs <= toMs)
                .map(({ file }) => file)
                .sort((a, b) => a.localeCompare(b));
        },
    };
}
