/**
 * The door's platform turns. Each turn gets its own recorder, because a recorder ends every platform it started, and
 * the report is printed however the turns end. The report never changes how the run exits.
 *
 * @pattern Template Method — one order for every turn, with the recorder, the turn and the report passed in
 */
import { mkdirSync } from 'node:fs';

import type { LaneRunDeps, RunLedgerPort } from './laneRun.js';
import { exitForRunError } from './lockWaitExit.js';
import type { DeviceAdapter, LanePlatform } from './laneTypes.js';
import { slotFilesOf, slotOfTurn, slotPlanOf, type SlotPlan } from './slotPlan.js';

/** The parts of a lane run that differ by slot, each still waiting for its slot's value. */
export interface TurnParts {
    adapterFor(platform: LanePlatform, slot: SlotPlan): DeviceAdapter;
    startServices(serviceLog: (name: string) => string): ReturnType<LaneRunDeps['startServices']>;
    admit(slot: SlotPlan): ReturnType<NonNullable<LaneRunDeps['admit']>>;
}

/**
 * One turn's slot, chosen here once and handed to everything that differs by slot.
 *
 * @sideEffect Makes the slot's state folder, the owner's only: it holds lane fixtures.
 * @param root - The state root.
 * @param platforms - The turn's platforms.
 * @param parts - What takes the slot.
 * @returns The slot's part of the run's deps.
 */
export function turnDeps(
    root: string,
    platforms: readonly LanePlatform[],
    parts: TurnParts,
): Pick<LaneRunDeps, 'stateDir' | 'adapterFor' | 'startServices' | 'admit'> {
    const id = slotOfTurn(platforms);
    const slot = slotPlanOf(id);
    const { stateDir, serviceLog } = slotFilesOf(root, id);

    mkdirSync(stateDir, { recursive: true, mode: 0o700 });

    return {
        stateDir,
        adapterFor: (platform) => parts.adapterFor(platform, slot),
        startServices: () => parts.startServices(serviceLog),
        admit: () => parts.admit(slot),
    };
}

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
 * @throws What a turn threw, unless it is a wait that a signal ended.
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
        return exitForRunError(error, input.signalCode());
    } finally {
        try {
            await input.report();
        } catch (error) {
            input.log(`the run report was not printed: ${error instanceof Error ? error.message : String(error)}`);
        }
    }

    return worst;
}
