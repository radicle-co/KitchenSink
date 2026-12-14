/**
 * The phase file of a lane: one tab-separated `timing <flow> <phase> <ms>` row for each phase the runner timed. The runner
 * writes it (`maestro_phase_record` in `runMaestroFlows.sh`) and the door reads it back into a flow's ledger event. It is a
 * file of its own because `parseScreenRecords` throws on any row it does not know, and CI reads the screen record.
 *
 * The `flow` phase is the whole time of the flow. The first failed command is not recorded: the pinned Maestro's output is
 * not checked for it, so a failed flow keeps an unknown failure class, which never pairs.
 *
 * @pattern Adapter — the runner's text rows onto the recorder's `FlowDetail`
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

import type { FlowDetail } from './runRecorder.js';

/** The phase file's name in a lane's state folder. */
export const PHASE_RECORD_FILE = 'phaseRecord.tsv';

/**
 * Reads a phase file. A row that is cut off, not a number, or not a `timing` row is left out, and a flow with no `flow`
 * time is left out, because a flow without a time was not seen to finish.
 *
 * @param text - The file's content.
 * @returns Each flow's detail, by flow name.
 */
export function parsePhaseRecord(text: string): ReadonlyMap<string, FlowDetail> {
    const phasesOf = new Map<string, Record<string, number>>();

    for (const line of text.split('\n')) {
        const [kind, flow, phase, ms, ...rest] = line.split('\t');

        if (kind !== 'timing' || flow === undefined || phase === undefined || ms === undefined || rest.length > 0) {
            continue;
        }

        const value = Number(ms);

        if (flow === '' || phase === '' || ms === '' || !Number.isInteger(value) || value < 0) {
            continue;
        }

        phasesOf.set(flow, { ...phasesOf.get(flow), [phase]: value });
    }

    const details = new Map<string, FlowDetail>();

    for (const [flow, phases] of phasesOf) {
        const whole = phases['flow'];

        if (whole !== undefined) {
            details.set(flow, { seconds: whole / 1000, phases });
        }
    }

    return details;
}

/**
 * The detail of one flow of a platform, from whichever lane of that platform ran it.
 *
 * @sideEffect Reads the lanes' phase files. A missing folder or file answers `undefined`.
 * @param lanesDir - The folder holding one `<platform>-<index>` folder for each lane.
 * @param platform - `ios` or `android`.
 * @param flow - The flow name.
 * @returns The flow's detail, or `undefined` when no lane of the platform recorded it.
 */
export function detailFromLanes(lanesDir: string, platform: string, flow: string): FlowDetail | undefined {
    let lanes: string[];

    try {
        lanes = readdirSync(lanesDir).filter((lane) => lane.startsWith(`${platform}-`));
    } catch {
        return undefined;
    }

    for (const lane of lanes) {
        try {
            const detail = parsePhaseRecord(readFileSync(path.join(lanesDir, lane, PHASE_RECORD_FILE), 'utf8')).get(
                flow,
            );

            if (detail !== undefined) {
                return detail;
            }
        } catch {
            // A lane that never wrote a phase file has no detail to give.
        }
    }

    return undefined;
}
