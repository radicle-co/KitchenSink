/**
 * The one Adapter that writes the run ledger: one JSON line per call, appended to a file of the writer's own.
 *
 * Each writer kind on each machine has its own file (`<host>.door.jsonl`, `<host>.stories.jsonl`), so two writers never
 * interleave inside one file. The folder sits beside `e2eGreen/` and never under `localMaestro/`, which the 6-hour sweep
 * of lane folders may delete.
 *
 * @pattern Adapter — a validated ledger event onto the append-only file
 */
import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { encodeLedgerLine, type LedgerEvent } from './runLedger.js';

/** Who writes a ledger file: the door for device runs, the story tier for its own events. */
export type LedgerWriter = 'door' | 'stories';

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
    join(root, 'e2eLedger', repoKey, `${encodeURIComponent(host).replace(/^\./u, '%2E')}.${writer}.jsonl`);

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
    appendFileSync(file, line, { mode: 0o600 });
}
