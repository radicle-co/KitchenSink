/**
 * The door's platform turns. Each turn gets its own recorder, because a recorder ends every platform it started, and the
 * report is printed however the turns end. The report never changes how the run exits.
 *
 * @pattern Template Method — one order for every turn, with the recorder, the turn and the report passed in
 */
import type { RunLedgerPort } from './laneRun.js';
import type { LanePlatform } from './laneTypes.js';

export interface TurnRun {
    readonly turns: readonly (readonly LanePlatform[])[];
    recorderFor(): RunLedgerPort;
    runTurn(platforms: readonly LanePlatform[], record: RunLedgerPort): Promise<number>;
    /** Whether the run was told to stop. */
    aborted(): boolean;
    /** The exit code of the signal received, or 0. */
    signalCode(): number;
    report(): Promise<void>;
    log(line: string): void;
}

/**
 * @sideEffect Runs the turns, then the report.
 * @param input - The turns and what each needs.
 * @returns The worst exit code of the turns, or the signal's code when a signal ended a wait.
 * @throws What a turn threw, when no signal was received.
 */
export async function runTurns(input: TurnRun): Promise<number> {
    let worst = 0;

    try {
        for (const platforms of input.turns) {
            worst = Math.max(worst, await input.runTurn(platforms, input.recorderFor()));

            if (input.aborted()) {
                break;
            }
        }
    } catch (error) {
        // A signal ends a wait by rejecting it, and each wait rejects with its own error.
        if (input.signalCode() === 0) {
            throw error;
        }

        return input.signalCode();
    } finally {
        try {
            await input.report();
        } catch (error) {
            input.log(`the run report was not printed: ${error instanceof Error ? error.message : String(error)}`);
        }
    }

    return worst;
}
