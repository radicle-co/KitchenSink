/**
 * Which screenshot files a run wrote: the PNGs in the given folders whose file time falls between two instants.
 * A shot already there before the window opens is never listed, because a flow that failed before its
 * `takeScreenshot` leaves the earlier run's file under the same name.
 *
 * shortcut: reads this machine's folders and clock only. An iOS lane's shots land on the Mac, on the Mac's clock, so
 * they are not listed here; upgrade when the first iOS shot is offered as evidence at a named size.
 *
 * @sideEffect Reads the folders.
 */
import { readdirSync, statSync } from 'node:fs';
import path from 'node:path';

export function shotsBetween(folders: readonly string[], fromMs: number, toMs: number): readonly string[] {
    return folders.flatMap((folder) => {
        let names: string[];

        try {
            names = readdirSync(folder);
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
    });
}
