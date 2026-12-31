/**
 * The one Adapter that writes the run ledger: one JSON line per call, appended to a file of the writer's own.
 *
 * Each writer kind on each machine has its own file (`<host>.door.jsonl`, `<host>.stories.jsonl`). Every worktree of a
 * repository shares it, because the key is the repository's, so two runs can append at once. The guarantee is that a
 * line under 4 KB goes in as one whole `O_APPEND` write on a local disk, and that a torn line left by a crash is closed
 * with a newline before the next line, so it never joins it. The folder sits beside `e2eGreen/` and never under
 * `localMaestro/`, which the 6-hour sweep of lane folders may delete.
 *
 * @pattern Adapter — a validated ledger event onto the append-only file
 */
import { appendFileSync, closeSync, mkdirSync, openSync, fstatSync, readSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { encodeLedgerLine, type LedgerEvent } from './runLedger.js';

/** Who writes a ledger file: the door for device runs, the story tier for its own events. */
export type LedgerWriter = 'door' | 'stories';

const suffixOf = (writer: LedgerWriter): string => `.${writer}.jsonl`;

/**
 * Whether a file of the ledger's folder is one a writer of this kind wrote, by the name {@link ledgerFile} gives it.
 *
 * @param file - A file name or path.
 * @param writer - The writer kind.
 * @returns Whether it is. Pure.
 */
export const isLedgerFileOf = (file: string, writer: LedgerWriter): boolean => file.endsWith(suffixOf(writer));

/**
 * The ledger file of one writer on one machine.
 *
 * @param root - The state root.
 * @param repoKey - From `repoKeyOf`.
 * @param host - The machine's name; encoded into one path segment, so it cannot climb out.
 * @param writer - The writer kind.
 * @returns The path.
 */
export const ledgerFile = (root: string, repoKey: string, host: string, writer: LedgerWriter): string =>
    join(root, 'e2eLedger', repoKey, `${encodeURIComponent(host).replace(/^\./u, '%2E')}${suffixOf(writer)}`);

/**
 * Appends one event.
 *
 * @sideEffect Creates the folder and appends to the file.
 * @param file - From {@link ledgerFile}.
 * @param event - The event.
 * @throws {LedgerError} When the event fails the schema or the line limit: nothing is written.
 */
export function appendLedger(file: string, event: LedgerEvent): void {
    const line = encodeLedgerLine(event);
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
    appendFileSync(file, `${endsInTornLine(file) ? '\n' : ''}${line}`, { mode: 0o600 });
}

/**
 * Whether the file's last byte is not a newline: a line cut short by a crash.
 *
 * @sideEffect Reads the last byte of the file.
 * @param file - The ledger file.
 * @returns `false` for a missing or empty file.
 */
function endsInTornLine(file: string): boolean {
    let handle: number;

    try {
        handle = openSync(file, 'r');
    } catch {
        return false;
    }

    try {
        // Size and last byte come from the one open handle, so the file cannot change between the two reads.
        const { size } = fstatSync(handle);

        if (size === 0) {
            return false;
        }

        const last = Buffer.alloc(1);
        readSync(handle, last, 0, 1, size - 1);

        return last[0] !== 0x0a;
    } finally {
        closeSync(handle);
    }
}
