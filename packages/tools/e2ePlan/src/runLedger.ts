/**
 * The run ledger: what each device-run door did, as an append-only JSON-lines log (SELECT and MPOLICY plan, decision 1).
 *
 * One line is one event, at most 4 KB. A run is a `start`, one `flow` per selected flow and an `end`; a whole tier of 87
 * flows is 89 short lines, never one large one. `version: 1` is on every line, fields are only ever added, and a reader
 * refuses a major version it does not know. Whether a run counts as device evidence is one pure decision here,
 * `evidenceVerdict`, over the lines alone.
 *
 * @pattern Event Log — append-only, versioned lines, read back by pure folds
 * @pattern Specification — `summarizeRun` and `evidenceVerdict` are predicates over plain events
 */
import { z } from 'zod';

export const LEDGER_VERSION = 1;

/** The most bytes one line may take. A line that cannot fit is a defect of the event, not a case to truncate. */
export const MAX_LINE_BYTES = 4096;

const text = z.string().min(1);
const at = z.iso.datetime();
const phases = z.record(z.string(), z.number().nonnegative());

const common = { v: z.literal(LEDGER_VERSION), runId: text, at };

/** What kind of run the door made: `tier` is the selected suite; `diagnosis` and `oneOff` are never evidence. */
export const RUN_KINDS = ['tier', 'diagnosis', 'oneOff'] as const;

/**
 * What the selection was measured from: the merge base, this branch's own pass record, or neither (the whole tier).
 * All three are defined now so that a later producer adds no value a reader would refuse. `none` has a reason and no
 * commit, so "none with a commit" cannot be written.
 */
const BaseSpec = z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('mergeBase'), commit: text }),
    z.object({ kind: z.literal('passRecord'), commit: text }),
    z.object({ kind: z.literal('none'), reason: text }),
]);

const StartEvent = z.object({
    ...common,
    ev: z.literal('start'),
    host: text,
    platform: z.enum(['android', 'ios']),
    head: text,
    runKind: z.enum(RUN_KINDS),
    diagnosisReason: text.optional(),
    selected: z.number().int().nonnegative(),
    reasons: z.array(z.string()),
    base: BaseSpec,
});

const FlowEvent = z.object({
    ...common,
    ev: z.literal('flow'),
    flow: text,
    outcome: z.enum(['passed', 'failed', 'skipped']),
    seconds: z.number().nonnegative(),
    phases,
    firstFailedStep: z.string().max(400).optional(),
    failureClass: z.enum(['app', 'flow', 'main', 'machine', 'unknown']).optional(),
});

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
    from: z.enum(['door', 'tier', 'hook']),
    seconds: z.number().nonnegative(),
    host: text,
});

const StoryEvent = z.object({
    ...common,
    ev: z.literal('story'),
    story: text,
    result: z.enum(['passed', 'failed', 'caught']),
});

const LedgerEventSchema = z.discriminatedUnion('ev', [StartEvent, FlowEvent, EndEvent, LoadWaitEvent, StoryEvent]);

export type LedgerEvent = z.infer<typeof LedgerEventSchema>;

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
        throw new LedgerError(`the line passes ${MAX_LINE_BYTES} bytes`);
    }

    return line;
}

/**
 * The events of a ledger file.
 *
 * @param content - The file's text.
 * @returns Its events, in order. A field this version does not know is dropped.
 * @throws {LedgerError} On a line of another major version or one that fails the schema.
 */
export function parseLedger(content: string): readonly LedgerEvent[] {
    return content
        .split('\n')
        .filter((line) => line.trim() !== '')
        .map((line, index) => {
            const raw: unknown = JSON.parse(line);
            const version = z.object({ v: z.number() }).safeParse(raw);

            if (!version.success || version.data.v !== LEDGER_VERSION) {
                throw new LedgerError(`line ${index + 1} has an unknown version`);
            }

            return LedgerEventSchema.parse(raw);
        });
}

/** One run read from its lines. */
export interface RunSummary {
    readonly start: z.infer<typeof StartEvent> | undefined;
    readonly end: z.infer<typeof EndEvent> | undefined;
    /** The last `flow` event of each flow. */
    readonly flows: ReadonlyMap<string, z.infer<typeof FlowEvent>>;
    /** One start, one end, and one distinct flow event per selected flow, with both counts agreeing. */
    readonly complete: boolean;
}

/**
 * Folds the events of one run. A run is complete only when it has one `start`, one `end` that agrees with it, and as
 * many distinct `flow` events as were selected. The `end` line alone never decides it.
 *
 * @param events - The events of a single run id.
 * @returns The summary.
 */
export function summarizeRun(events: readonly LedgerEvent[]): RunSummary {
    const starts = events.filter((event) => event.ev === 'start');
    const ends = events.filter((event) => event.ev === 'end');
    const flows = new Map<string, z.infer<typeof FlowEvent>>();

    for (const event of events) {
        if (event.ev === 'flow') {
            flows.set(event.flow, event);
        }
    }

    const start = starts.length === 1 ? starts[0] : undefined;
    const end = ends.length === 1 ? ends[0] : undefined;
    const complete =
        start !== undefined && end !== undefined && end.selected === start.selected && flows.size === start.selected;

    return { start, end, flows, complete };
}

/** What the reader knows from outside the ledger when it judges a run. */
export interface EvidenceContext {
    /** The merge base of the PR head with the freshly fetched base commit. */
    readonly mergeBaseWithFetchedBase: string;
    /** Whether the run's pass record is this branch's own on the run's platform. */
    readonly ownPassRecordOn: boolean;
    /** The number of flows in the whole tier for the run's platform, read from the planner. */
    readonly tierInventory: number;
}

/**
 * Whether a run is device evidence for a PR head: complete, every flow passed, a tier run (never a diagnosis or a
 * one-off run), and chosen from a base the evidence rule accepts (the merge base with the fetched base, this
 * branch's own pass record, or no base with the whole tier selected). The head is checked by the caller, which knows the PR head.
 *
 * @param run - The run.
 * @param context - What the reader knows from outside the ledger.
 * @returns `yes` or `no`.
 */
export function evidenceVerdict(run: RunSummary, context: EvidenceContext): 'yes' | 'no' {
    const { start, end } = run;

    if (!run.complete || start === undefined || end === undefined || start.runKind !== 'tier') {
        return 'no';
    }

    if (end.failed > 0 || end.skipped > 0 || end.passed !== end.selected) {
        return 'no';
    }

    if ([...run.flows.values()].some((flow) => flow.outcome !== 'passed')) {
        return 'no';
    }

    const { base } = start;
    // `none` selected the whole tier, a superset of any merge-base selection, so it proves at least as much, but only
    // when the count says it really was the whole tier (the kind alone is never trusted).
    const baseOk =
        (base.kind === 'mergeBase' && base.commit === context.mergeBaseWithFetchedBase) ||
        (base.kind === 'passRecord' && context.ownPassRecordOn) ||
        (base.kind === 'none' && start.selected === context.tierInventory);

    return baseOk ? 'yes' : 'no';
}
