/**
 * The run ledger: what each device-run door did, as an append-only JSON-lines log.
 *
 * One line is one event, at most 4 KB. A run is a `start`, one `flow` per selected flow and an `end`, never one large
 * line. `version: 1` is on every line, fields are only ever added, and a reader
 * skips and reports a line of a version or kind it does not know. Whether a run counts as device evidence is one pure
 * decision here, `evidenceVerdict`, over the lines alone.
 *
 * @pattern Event Log — append-only, versioned lines, read back by pure folds
 * @pattern Specification — `summarizeRuns` and `evidenceVerdict` are predicates over plain events
 */
import { createHash } from 'node:crypto';

import { z } from 'zod';

export const LEDGER_VERSION = 1;

/** The most bytes one line may take. A line that cannot fit is a defect of the event, not a case to truncate. */
export const MAX_LINE_BYTES = 4096;

const escapedBytes = (value: string): number => Buffer.byteLength(JSON.stringify(value)) - 2;

/**
 * An identifier the code makes (run id, flow id, host). Over its byte bound it is refused, never cut: a cut id is a
 * different id. The bound is in bytes once escaped for the line.
 */
const ident = (maxBytes: number) =>
    z
        .string()
        .min(1)
        .refine((value) => escapedBytes(value) <= maxBytes, `at most ${String(maxBytes)} bytes once escaped`);

/**
 * Text a cook or a tool produced. The encoder cuts it to its byte budget, so no writer can skip the cut and a real
 * failure is never lost for being long.
 */
const freeText = (maxChars: number, maxBytes: number) =>
    z
        .string()
        .refine((value) => value.trim() !== '', 'not blank text')
        .transform((value) => capText(value, maxChars, maxBytes));

const at = z.iso.datetime({ precision: 3 });
const phases = z
    .record(z.string().regex(/^[A-Za-z0-9_.-]{1,24}$/u), z.number().nonnegative())
    .refine((record) => Object.keys(record).length <= 16, 'at most 16 phases');
const commit = z.string().regex(/^[0-9a-f]{40}$/u);

/** Whether the ledger accepts `value` as a commit. */
export const isCommit = (value: string): boolean => commit.safeParse(value).success;
const digest = z.string().regex(/^[0-9a-f]{64}$/u);

/*
 * Byte budgets, in bytes once escaped. The invariant is that every kind of event, with every field at its cap in the
 * worst escaping, fits under MAX_LINE_BYTES with room to spare. The worst-case test builds each kind and holds it.
 */
const MAX_REASONS = 8;
const REASON_CHARS = 120;
const REASON_BYTES = 240;
const NOTE_BYTES = 200;
const FAILED_STEP_BYTES = 400;
const ERROR_TEXT_BYTES = 1500;
const STORY_BYTES = 300;
const RUN_ID_BYTES = 80;
const FLOW_ID_BYTES = 120;
const HOST_BYTES = 253;

/**
 * Cuts a text to at most `maxChars` characters and `maxBytes` bytes once escaped for the line (an ANSI escape is six
 * bytes, a CJK character three), without splitting a character. A real failure's text is cut, never refused.
 *
 * @param value - The text.
 * @param maxChars - The most characters.
 * @param maxBytes - The most bytes after JSON escaping.
 * @returns The text, or its longest prefix that fits both limits.
 */
function capText(value: string, maxChars: number, maxBytes: number): string {
    const chars = Array.from(value).slice(0, maxChars);

    while (chars.length > 0 && escapedBytes(chars.join('')) > maxBytes) {
        chars.pop();
    }

    return chars.join('');
}

/**
 * The reasons a `start` may carry: the first {@link MAX_REASONS}, each cut to a fixed length.
 *
 * @param reasons - Every reason the selector gave.
 * @returns The reasons to write, and `reasonsTruncated: true` when any was dropped or cut.
 */
function clampReasons(reasons: readonly string[]): {
    readonly reasons: string[];
    readonly reasonsTruncated?: true;
} {
    const kept = reasons.slice(0, MAX_REASONS).map((reason) => capText(reason, REASON_CHARS, REASON_BYTES));
    const cut = reasons.length > MAX_REASONS || kept.some((reason, index) => reason !== reasons[index]);

    return cut ? { reasons: kept, reasonsTruncated: true } : { reasons: kept };
}

const common = { v: z.literal(LEDGER_VERSION), runId: ident(RUN_ID_BYTES), at };

/**
 * UTF-16 code-unit order (JavaScript string comparison). It never reads locale data, so the digest is the same on every
 * machine.
 */
const compareIds = (a: string, b: string): number => {
    if (a < b) {
        return -1;
    }

    return a > b ? 1 : 0;
};

/**
 * The sha256 of the JSON of the sorted flow ids a run selected (JSON, so no id can run into the next). `start` carries
 * it so that completeness checks WHICH flows ran, not only how many: a stray flow cannot fill the gap a missing one
 * left. A list of flow ids can outgrow one line, so `start` carries its digest. The digest sorts in UTF-16 code-unit
 * order (JavaScript string comparison) and must never change within version 1: a sort that reads locale data could
 * differ between Node builds, and older runs would then read as incomplete.
 *
 * @param flows - The selected flow ids.
 * @returns A 64-character hex digest.
 */
export const selectionDigest = (flows: readonly string[]): string =>
    createHash('sha256')
        .update(JSON.stringify([...flows].sort(compareIds)))
        .digest('hex');

/**
 * What the selection was measured from: the merge base, this branch's own pass record, or neither (the whole tier).
 * All three are defined now so that a later producer adds no value a reader would refuse. `none` has a reason and no
 * commit, so "none with a commit" cannot be written.
 */
const BaseSpec = z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('mergeBase'), commit }),
    z.object({ kind: z.literal('passRecord'), commit }),
    z.object({ kind: z.literal('none'), reason: freeText(NOTE_BYTES, NOTE_BYTES) }),
]);

const startCommon = {
    ...common,
    ev: z.literal('start'),
    host: ident(HOST_BYTES),
    platform: z.enum(['android', 'ios']),
    head: commit,
    /** The pull request the run was for, when the writer knows it. Optional, so a version 1 line without it reads. */
    pr: z.number().int().positive().optional(),
    selected: z.number().int().nonnegative(),
    selection: digest,
    reasons: z.array(z.string()),
    reasonsTruncated: z.boolean().optional(),
    base: BaseSpec,
};

/**
 * A `tier` run is the selected suite. A `oneOff` run is
 * named flows. Neither carries a reason; a `diagnosis` run must, and none of the three can be evidence except a tier run.
 */
const StartEvent = z
    .union([
        z.object({ ...startCommon, runKind: z.literal('tier'), diagnosisReason: z.undefined().optional() }),
        z.object({ ...startCommon, runKind: z.literal('oneOff'), diagnosisReason: z.undefined().optional() }),
        z.object({
            ...startCommon,
            runKind: z.literal('diagnosis'),
            diagnosisReason: freeText(NOTE_BYTES, NOTE_BYTES),
        }),
    ])
    .transform((event) => ({ ...event, ...clampReasons(event.reasons) }));

const flowCommon = {
    ...common,
    ev: z.literal('flow'),
    flow: ident(FLOW_ID_BYTES),
    seconds: z.number().nonnegative(),
    phases,
};

/** An absent step or error text means unknown, and such a failure never pairs with a base failure. */
const FlowEvent = z.discriminatedUnion('outcome', [
    z.object({ ...flowCommon, outcome: z.literal('passed') }),
    z.object({ ...flowCommon, outcome: z.literal('skipped') }),
    z.object({
        ...flowCommon,
        outcome: z.literal('failed'),
        failureClass: z.enum(['app', 'flow', 'main', 'machine', 'unknown']),
        firstFailedStep: freeText(400, FAILED_STEP_BYTES).optional(),
        errorText: freeText(1000, ERROR_TEXT_BYTES).optional(),
    }),
]);

const EndEvent = z.object({
    ...common,
    ev: z.literal('end'),
    selected: z.number().int().nonnegative(),
    passed: z.number().int().nonnegative(),
    failed: z.number().int().nonnegative(),
    skipped: z.number().int().nonnegative(),
});

const LoadWaitEvent = z.object({
    ...common,
    ev: z.literal('loadWait'),
    from: z.enum(['door', 'tier', 'hook', 'lock']),
    seconds: z.number().nonnegative(),
    host: ident(HOST_BYTES),
});

const StoryEvent = z.object({
    ...common,
    ev: z.literal('story'),
    story: freeText(200, STORY_BYTES),
    result: z.enum(['passed', 'failed', 'caught']),
});

const LedgerEventSchema = z.union([StartEvent, FlowEvent, EndEvent, LoadWaitEvent, StoryEvent]);

export type LedgerEvent = z.infer<typeof LedgerEventSchema>;
type StartEventT = Extract<LedgerEvent, { ev: 'start' }>;
type FlowEventT = Extract<LedgerEvent, { ev: 'flow' }>;
type EndEventT = Extract<LedgerEvent, { ev: 'end' }>;

/** Raised for an event that does not fit the schema or the line limit, or a line this reader does not understand. */
export class LedgerError extends Error {
    public constructor(detail: string) {
        super(`run ledger: ${detail}`);
        this.name = 'LedgerError';
        Object.setPrototypeOf(this, LedgerError.prototype);
    }
}

/**
 * Type guard for {@link LedgerError}.
 *
 * @param error - Any thrown value.
 * @returns Whether it is a {@link LedgerError}.
 */
export function isLedgerError(error: unknown): error is LedgerError {
    return error instanceof LedgerError;
}

/**
 * One event as the line the ledger stores.
 *
 * @param event - The event.
 * @returns The JSON line with its newline.
 * @throws {LedgerError} When the event fails the schema or the line passes {@link MAX_LINE_BYTES}.
 */
export function encodeLedgerLine(event: LedgerEvent): string {
    const parsed = LedgerEventSchema.safeParse(event);

    if (!parsed.success) {
        throw new LedgerError(`the event does not fit the schema (${parsed.error.issues[0]?.message ?? 'unknown'})`);
    }

    const line = `${JSON.stringify(parsed.data)}\n`;

    if (Buffer.byteLength(line) > MAX_LINE_BYTES) {
        throw new LedgerError(`the line passes ${String(MAX_LINE_BYTES)} bytes`);
    }

    return line;
}

/** A complete line the reader could not take as an event of this version. */
export interface UnreadableLine {
    /** The line number in the file, counting from 1. */
    readonly line: number;
    /** The run the raw line names, when it is JSON with a text `runId`; the run it belongs to is not complete. */
    readonly runId?: string;
}

/** What a ledger file holds, and whether its last line was a torn write that was skipped. */
export interface ParsedLedger {
    readonly events: readonly LedgerEvent[];
    /** The file ended in a line with no newline: a write cut short by a crash, skipped and never read as an event. */
    readonly tornTail: boolean;
    /**
     * The complete lines this version could not read: not JSON, of another version, of an event kind or value it does not
     * know, or failing the schema. A newer branch shares this file (the key is the repository's, not the worktree's), so a
     * reader skips what it cannot read and reports it, and never fails the whole file.
     */
    readonly unreadable: readonly UnreadableLine[];
}

const RawLine = z.object({ runId: z.string().min(1) });

/**
 * The events of a ledger file. Never throws: a line it cannot read is reported in `unreadable`, so one line from a newer
 * writer leaves every other run readable.
 *
 * @param content - The file's text.
 * @returns Its events in order, the lines it could not read, and whether a torn last line was skipped. A field this
 *   version does not know is dropped.
 */
export function parseLedger(content: string): ParsedLedger {
    const lines = content.split('\n');
    const tornTail = lines[lines.length - 1] !== '';
    const events: LedgerEvent[] = [];
    const unreadable: UnreadableLine[] = [];

    // The last element is the empty string after the final newline, or a torn write: either way it is not a line.
    lines.slice(0, -1).forEach((line, index) => {
        if (line.trim() === '') {
            return;
        }

        let raw: unknown;

        try {
            raw = JSON.parse(line);
        } catch {
            unreadable.push({ line: index + 1 });

            return;
        }

        const parsed = LedgerEventSchema.safeParse(raw);

        if (parsed.success) {
            events.push(parsed.data);

            return;
        }

        const named = RawLine.safeParse(raw);
        unreadable.push(named.success ? { line: index + 1, runId: named.data.runId } : { line: index + 1 });
    });

    return { events, tornTail, unreadable };
}

/** One run read from its lines. */
export interface RunSummary {
    readonly start: StartEventT | undefined;
    readonly end: EndEventT | undefined;
    /** The `flow` events of the run by flow id; a flow that appears twice is in `duplicated` and the run is incomplete. */
    readonly flows: ReadonlyMap<string, FlowEventT>;
    readonly duplicated: boolean;
    /**
     * One start, one end that agrees with it, and exactly the selected flows, each once: the digest of the flow events'
     * ids equals the digest in `start`, so a wrong or stray flow never fills the gap of a missing one.
     */
    readonly complete: boolean;
}

/**
 * Folds the events of one run. Private: {@link summarizeRuns} is the one fold, so no caller can skip an unreadable line.
 *
 * @param events - The events of a single run id.
 * @param hasUnreadable - Whether the file holds a line of this run that could not be read (`ParsedLedger.unreadable`): the
 *   run is then not complete, because the line may have been one of its events.
 * @returns The summary.
 */
function summarizeRun(events: readonly LedgerEvent[], hasUnreadable: boolean): RunSummary {
    const starts = events.filter((event) => event.ev === 'start');
    const ends = events.filter((event) => event.ev === 'end');
    const flows = new Map<string, FlowEventT>();
    let duplicated = false;

    for (const event of events) {
        if (event.ev === 'flow') {
            duplicated ||= flows.has(event.flow);
            flows.set(event.flow, event);
        }
    }

    const start = starts.length === 1 ? starts[0] : undefined;
    const end = ends.length === 1 ? ends[0] : undefined;
    const outcomes = [...flows.values()].map((event) => event.outcome);
    const count = (outcome: string): number => outcomes.filter((candidate) => candidate === outcome).length;
    const complete =
        !hasUnreadable &&
        start !== undefined &&
        end !== undefined &&
        !duplicated &&
        end.selected === start.selected &&
        end.passed === count('passed') &&
        end.failed === count('failed') &&
        end.skipped === count('skipped') &&
        flows.size === start.selected &&
        selectionDigest([...flows.keys()]) === start.selection;

    return { start, end, flows, duplicated, complete };
}

/**
 * One summary per run of a parsed ledger: the events grouped by run id, each run judged with the unreadable lines that
 * name it. The one way to fold a file, so a caller cannot forget an unreadable line.
 *
 * @param parsed - From {@link parseLedger}.
 * @returns The summaries by run id. A run named only by an unreadable line is listed, and is not complete.
 */
export function summarizeRuns(parsed: ParsedLedger): ReadonlyMap<string, RunSummary> {
    const byRun = new Map<string, LedgerEvent[]>();

    for (const event of parsed.events) {
        byRun.set(event.runId, [...(byRun.get(event.runId) ?? []), event]);
    }

    for (const line of parsed.unreadable) {
        if (line.runId !== undefined && !byRun.has(line.runId)) {
            byRun.set(line.runId, []);
        }
    }

    return new Map(
        [...byRun].map(([runId, events]) => [
            runId,
            summarizeRun(
                events,
                parsed.unreadable.some((line) => line.runId === runId),
            ),
        ]),
    );
}

/** How a failed flow of a PR run pairs with the base runs at the same merge base. */
export interface Pairing {
    readonly paired: readonly string[];
    readonly unpaired: readonly string[];
}

/**
 * Which failed flows of a run also fail in a base run at the SAME merge base: the same flow, the same failed step and
 * the same error text, byte for byte as the ledger stores it. A failure with no step or no text is unknown and never
 * pairs. A base run counts only when it ran on that merge base commit on the same platform. The failure class is not
 * compared: a person sets it at triage, and a pair is how they learn that a failure is main's.
 *
 * @param run - The PR run.
 * @param baseRuns - Runs at the merge base, of any kind and whether complete or not. A flow line is written only after
 *   its flow ends, so it is a whole observation even when its run is not complete. The caller reads only the door's
 *   own ledger files: the door refuses a dirty working copy and a story writer does not, so a dirty tree cannot record
 *   a false failure on main.
 * @param mergeBase - The merge base commit of the PR head with the fetched base.
 * @returns The failed flows of the run, split into paired and unpaired.
 */
export function pairFailures(run: RunSummary, baseRuns: readonly RunSummary[], mergeBase: string): Pairing {
    const baseFailures = baseRuns
        .filter(
            (base) =>
                base.start?.head === mergeBase &&
                base.start.platform === run.start?.platform &&
                base.start.runId !== run.start.runId,
        )
        .flatMap((base) => [...base.flows.values()])
        .filter((flow) => flow.outcome === 'failed');
    const paired: string[] = [];
    const unpaired: string[] = [];

    for (const flow of run.flows.values()) {
        if (flow.outcome !== 'failed') {
            continue;
        }

        const known = flow.firstFailedStep !== undefined && flow.errorText !== undefined;
        const matches =
            known &&
            baseFailures.some(
                (other) =>
                    other.flow === flow.flow &&
                    other.firstFailedStep === flow.firstFailedStep &&
                    other.errorText === flow.errorText,
            );
        (matches ? paired : unpaired).push(flow.flow);
    }

    return { paired, unpaired };
}

/** What the reader knows from outside the ledger when it judges a run. */
export interface EvidenceContext {
    /** The merge base of the PR head with the freshly fetched base commit. */
    readonly mergeBaseWithFetchedBase: string;
    /** The commit of this branch's own pass record on the run's platform; `undefined` when it has none. */
    readonly ownPassRecordCommit: string | undefined;
    /** The digest of the flow ids of the whole tier for the run's platform, from the planner (`selectionDigest`). */
    readonly tierDigest: string;
    /** The platform the question is about; a run on another platform is not evidence for it. */
    readonly platform: 'android' | 'ios';
    /** The PR head the question is about; a run of another head is not evidence for it. */
    readonly prHead: string;
}

/** A run's answer as device evidence, and why when its kind or completeness decides it. */
export interface Verdict {
    readonly evidence: 'yes' | 'no';
    readonly reason?: string;
}

/**
 * Whether a run is device evidence for a PR head (MPOLICY R6): a complete tier run (never a diagnosis or a one-off run)
 * from a base the rule accepts (the merge base with the fetched base, this branch's own pass record, or no base with the
 * whole tier selected), on the asked platform and PR head, that passed every flow. A failed flow never counts, even
 * when the same failure is on main, and a skipped flow never passes.
 *
 * @param run - The run.
 * @param context - What the reader knows from outside the ledger.
 * @returns `yes` or `no`, with the reason for a run of a kind, or a completeness, that can never be `yes`.
 */
export function evidenceVerdict(run: RunSummary, context: EvidenceContext): Verdict {
    const { start, end } = run;

    if (start?.runKind === 'oneOff' || start?.runKind === 'diagnosis') {
        const kind = start.runKind === 'oneOff' ? 'one-off' : 'diagnosis';

        return { evidence: 'no', reason: `a ${kind} run is never evidence` };
    }

    if (!run.complete) {
        return { evidence: 'no', reason: 'the run is not complete' };
    }

    // A run that selected nothing ran nothing, however complete its lines are.
    if (
        start === undefined ||
        end === undefined ||
        start.selected === 0 ||
        start.platform !== context.platform ||
        start.head !== context.prHead
    ) {
        return { evidence: 'no' };
    }

    const { base } = start;
    // `none` selected the whole tier, a superset of any merge-base selection, so it proves at least as much, but only
    // when the digest says it really was the whole tier (the kind alone is never trusted).
    const baseOk =
        (base.kind === 'mergeBase' && base.commit === context.mergeBaseWithFetchedBase) ||
        (base.kind === 'passRecord' && base.commit === context.ownPassRecordCommit) ||
        (base.kind === 'none' && start.selection === context.tierDigest);

    if (!baseOk || [...run.flows.values()].some((flow) => flow.outcome === 'skipped')) {
        return { evidence: 'no' };
    }

    // Owner ruling 2026-12-14, always fix in the PR: any failed flow, paired with main or not, is never evidence.
    // `pairFailures` is a report fact only. The flow events are the facts; `end` is a summary `complete` made agree.
    return { evidence: [...run.flows.values()].some((flow) => flow.outcome === 'failed') ? 'no' : 'yes' };
}
