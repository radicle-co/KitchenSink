/**
 * The phase file of a lane: one tab-separated `timing <flow> <phase> <ms>` row for each phase the runner timed, and for
 * a failed flow one `step <flow> <command>` and one `error <flow> <text>` row. The runner writes it
 * (`maestro_phase_record` and `maestro_phase_failure` in `runMaestroFlows.sh`) and the door reads it back into a flow's
 * ledger event.
 *
 * The `flow` phase is the whole time of the flow.
 *
 * @pattern Adapter — the runner's text rows onto the recorder's `FlowDetail`
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

/** What the runner knows about one flow's run. */
export interface FlowDetail {
    readonly seconds: number;
    readonly phases: Readonly<Record<string, number>>;
    readonly firstFailedStep?: string;
    readonly errorText?: string;
}

/** The phase file's name in a lane's state folder. */
export const PHASE_RECORD_FILE = 'phaseRecord.tsv';

/**
 * Reads a phase file. A row that is cut off, not a number, or of no known kind is left out, the first `step` and
 * `error` row of a flow wins, and a flow with no `flow` time is left out, because a flow without a time was not seen to
 * finish.
 *
 * @param text - The file's content.
 * @returns Each flow's detail, by flow name.
 */
export function parsePhaseRecord(text: string): ReadonlyMap<string, FlowDetail> {
    const phasesOf = new Map<string, Map<string, number>>();
    const stepOf = new Map<string, string>();
    const errorOf = new Map<string, string>();
    const textRowsOf = new Map([
        ['step', stepOf],
        ['error', errorOf],
    ]);

    for (const line of text.split('\n')) {
        const row = rowOf(line);

        if (row === undefined) {
            continue;
        }

        const { kind, flow, third, ms } = row;
        const textRows = textRowsOf.get(kind);

        if (textRows !== undefined && ms === undefined && !textRows.has(flow)) {
            textRows.set(flow, third);
        }

        if (kind === 'timing' && isPhaseTime(ms)) {
            phasesOf.set(flow, (phasesOf.get(flow) ?? new Map<string, number>()).set(third, Number(ms)));
        }
    }

    return detailsOf(phasesOf, stepOf, errorOf);
}

/** The flows that were seen to finish, with what each recorded. */
const detailsOf = (
    phasesOf: ReadonlyMap<string, ReadonlyMap<string, number>>,
    stepOf: ReadonlyMap<string, string>,
    errorOf: ReadonlyMap<string, string>,
): Map<string, FlowDetail> => {
    const details = new Map<string, FlowDetail>();

    for (const [flow, phases] of phasesOf) {
        const whole = phases.get('flow');

        if (whole !== undefined) {
            const step = stepOf.get(flow);
            const error = errorOf.get(flow);

            details.set(flow, {
                seconds: whole / 1000,
                phases: Object.fromEntries(phases),
                ...(step === undefined ? {} : { firstFailedStep: step }),
                ...(error === undefined ? {} : { errorText: error }),
            });
        }
    }

    return details;
};

/** A row's cells, or `undefined` for a row that is cut off or too long. */
const rowOf = (line: string): { kind: string; flow: string; third: string; ms: string | undefined } | undefined => {
    const cells = line.split('\t');
    const flow = cells.at(1);
    const third = cells.at(2);

    return cells.length > 4 || flow === undefined || flow === '' || third === undefined || third === ''
        ? undefined
        : { kind: cells.at(0) ?? '', flow, third, ms: cells.at(3) };
};

/** A row's time: whole milliseconds, never negative. */
const isPhaseTime = (ms: string | undefined): boolean =>
    ms !== undefined && ms !== '' && Number.isInteger(Number(ms)) && Number(ms) >= 0;

/**
 * The detail of one flow, from whichever lane of this run ran it. Only the lanes named are read: a lane folder left by
 * an earlier run with more lanes keeps its file.
 *
 * @sideEffect Reads the lanes' phase files. A missing folder or file answers `undefined`.
 * @param laneDirs - The state folders of this run's lanes of one platform.
 * @param flow - The flow name.
 * @returns The flow's detail, or `undefined` when no lane recorded it.
 */
export function detailFromLanes(laneDirs: readonly string[], flow: string): FlowDetail | undefined {
    for (const laneDir of laneDirs) {
        try {
            const detail = parsePhaseRecord(readFileSync(path.join(laneDir, PHASE_RECORD_FILE), 'utf8')).get(flow);

            if (detail !== undefined) {
                return detail;
            }
        } catch {
            // A lane that never wrote a phase file has no detail to give.
        }
    }

    return undefined;
}
