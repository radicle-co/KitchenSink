/**
 * The one way the door writes its ledger. A record is never a condition of a run: a write that fails is logged, and the
 * run goes on with the same exit code.
 *
 * @pattern Adapter — the `appendLedger` writer behind the `append(event)` port the recorder and the room booking take
 */
import type { LedgerEvent } from '@kitchensink/e2e-plan/runLedger';

/**
 * @sideEffect The returned function appends to `file`, and logs when it cannot.
 * @param file - The door's ledger file.
 * @param append - Writes one event to a file.
 * @param log - Takes the line for a failed write.
 * @returns The append port.
 */
export const ledgerSink =
    (file: string, append: (file: string, event: LedgerEvent) => void, log: (line: string) => void) =>
    (event: LedgerEvent): void => {
        try {
            append(file, event);
        } catch (error) {
            log(`the run ledger was not written: ${error instanceof Error ? error.message : String(error)}`);
        }
    };
