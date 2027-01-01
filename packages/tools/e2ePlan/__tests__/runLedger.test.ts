import { describe, expect, it } from 'vitest';

import { isCommit } from '../src/commit.js';
import {
    LEDGER_VERSION,
    encodeLedgerLine,
    evidenceVerdict,
    pairFailures,
    parseLedger,
    selectionDigest,
    summarizeRuns,
    type EvidenceContext,
    type LedgerEvent,
} from '../src/runLedger.js';

const AT = '2026-12-14T10:00:00.000Z';
/** The event with one field taken out, to try a line that lacks it. */
const without = (event: LedgerEvent, key: string): LedgerEvent =>
    Object.fromEntries(Object.entries(event).filter(([name]) => name !== key)) as unknown as LedgerEvent;
const sha = (c: string): string => c.repeat(40);
const HEAD = sha('1');
const MB = sha('2');

const start = (over: Record<string, unknown> = {}, flows: readonly string[] = ['a', 'b']): LedgerEvent => ({
    v: LEDGER_VERSION,
    ev: 'start',
    runId: 'r1',
    host: 'mac',
    platform: 'android',
    head: HEAD,
    at: AT,
    runKind: 'tier',
    selected: flows.length,
    selection: selectionDigest(flows),
    reasons: ['a file the graph cannot place'],
    base: { kind: 'mergeBase', commit: MB },
    ...over,
});

const flow = (id: string, over: Record<string, unknown> = {}): LedgerEvent => ({
    v: LEDGER_VERSION,
    ev: 'flow',
    runId: 'r1',
    flow: id,
    outcome: 'passed',
    seconds: 61,
    phases: { build: 3, boot: 20, run: 38 },
    at: AT,
    ...over,
});

const failed = (id: string, over: Record<string, unknown> = {}): LedgerEvent =>
    flow(id, {
        outcome: 'failed',
        failureClass: 'app',
        firstFailedStep: 'tapOn: Save',
        errorText: 'Element not found: Save',
        ...over,
    });

const end = (over: Record<string, unknown> = {}): LedgerEvent => ({
    v: LEDGER_VERSION,
    ev: 'end',
    runId: 'r1',
    at: AT,
    selected: 2,
    passed: 2,
    failed: 0,
    skipped: 0,
    ...over,
});

/** A run read as the reader reads it when its file had no unreadable line. */
const sum = (events: readonly LedgerEvent[]) => {
    const run = summarizeRuns({ events, tornTail: false, unreadable: [] }).get(events[0]?.runId ?? '');

    if (run === undefined) {
        throw new Error('no run in the events');
    }

    return run;
};

const answerOf = (run: Parameters<typeof evidenceVerdict>[0], context: EvidenceContext) =>
    evidenceVerdict(run, context).evidence;

const ctx: EvidenceContext = {
    mergeBaseWithFetchedBase: MB,
    ownPassRecordCommit: undefined,
    tierDigest: selectionDigest(['a', 'b']),
    platform: 'android',
    prHead: HEAD,
};

/** A base run: a diagnosis run on the merge base commit, with the given failures. */
const baseRun = (failures: readonly LedgerEvent[], over: Record<string, unknown> = {}) =>
    sum([
        start({ runId: 'b1', runKind: 'diagnosis', diagnosisReason: 'main failure', head: MB, ...over }, ['a', 'b']),
        ...failures.map((failure) => ({ ...failure, runId: 'b1' })),
        end({ runId: 'b1', failed: failures.length, passed: 2 - failures.length }),
    ]);

describe('encodeLedgerLine', () => {
    it('writes one JSON line carrying the version', () => {
        const line = encodeLedgerLine(start());
        expect(line.endsWith('\n')).toBe(true);
        expect(JSON.parse(line)).toMatchObject({ v: 1, ev: 'start', runId: 'r1' });
    });

    it('carries the pull request number when the writer knows it, and reads a start line without one', () => {
        // mutant: the number is stripped, or the schema requires it
        const withPr = parseLedger(encodeLedgerLine(start({ pr: 692 }))).events[0];
        const bare = parseLedger(encodeLedgerLine(start())).events[0];

        expect(withPr).toMatchObject({ ev: 'start', pr: 692 });
        expect(bare).toMatchObject({ ev: 'start' });
        expect(bare).not.toHaveProperty('pr');
    });

    it.each([0, -1, 1.5, '692'])('refuses a pull request number of %s', (pr) => {
        expect(() => encodeLedgerLine(start({ pr }))).toThrow();
    });

    it('refuses an empty run id, flow id and host', () => {
        // mutant: the one-character minimum of an identifier dropped
        expect(() => encodeLedgerLine(start({ runId: '' }))).toThrow();
        expect(() => encodeLedgerLine(flow(''))).toThrow();
        expect(() => encodeLedgerLine(start({ host: '' }))).toThrow();
    });

    it('accepts a loadWait from the device lock, and refuses one from a source the schema does not know (A1-8)', () => {
        const wait = { v: LEDGER_VERSION, ev: 'loadWait', runId: 'r1', at: AT, host: 'mac', seconds: 12 } as const;

        expect(JSON.parse(encodeLedgerLine({ ...wait, from: 'lock' }))).toMatchObject({ from: 'lock' });
        expect(() => encodeLedgerLine({ ...wait, from: 'queue' } as unknown as LedgerEvent)).toThrow();
    });

    it('refuses an event that does not fit the schema (a dropped field)', () => {
        expect(() => encodeLedgerLine(without(start(), 'host'))).toThrow();
    });

    it('M1: refuses a failed flow with no failure class', () => {
        const noClass = without(failed('a'), 'failureClass');
        expect(() => encodeLedgerLine(noClass)).toThrow();
    });

    it('M1: accepts a failed flow with no step and no text (unknown)', () => {
        const unknown = failed('a', { firstFailedStep: undefined, errorText: undefined, failureClass: 'unknown' });
        expect(() => encodeLedgerLine(unknown)).not.toThrow();
    });

    it('M3: refuses a diagnosis start with no reason, and a tier or one-off start with one', () => {
        expect(() => encodeLedgerLine(start({ runKind: 'diagnosis' }))).toThrow();
        expect(() => encodeLedgerLine(start({ runKind: 'diagnosis', diagnosisReason: '' }))).toThrow();
        expect(() => encodeLedgerLine(start({ runKind: 'tier', diagnosisReason: 'x' }))).toThrow();
        expect(() => encodeLedgerLine(start({ runKind: 'oneOff', diagnosisReason: 'x' }))).toThrow();
        expect(() => encodeLedgerLine(start({ runKind: 'diagnosis', diagnosisReason: 'bisect' }))).not.toThrow();
    });

    it('M4: refuses a head or a base commit that is not 40 hex characters', () => {
        expect(() => encodeLedgerLine(start({ head: 'abc123' }))).toThrow();
        expect(() => encodeLedgerLine(start({ head: sha('A') }))).toThrow();
        expect(() => encodeLedgerLine(start({ base: { kind: 'mergeBase', commit: 'HEAD~1' } }))).toThrow();
        expect(() => encodeLedgerLine(start({ base: { kind: 'passRecord', commit: 'p1' } }))).toThrow();
    });

    it('cannot write a base of none that carries a commit, or a mergeBase without one', () => {
        expect(() => encodeLedgerLine(start({ base: { kind: 'mergeBase' } }))).toThrow();
        expect(() => encodeLedgerLine(start({ base: { kind: 'none' } }))).toThrow();
    });
});

describe('the encoder cuts free text and refuses oversize identifiers, so a line never passes 4 KB', () => {
    const ansi = '\u001b[31mred\u001b[0m '.repeat(300);
    const cjk = '\u6f22\u5b57'.repeat(600);
    const control = '\u0001'.repeat(1000);
    const worstTexts = [ansi, cjk, control];
    /** The longest id each field takes, in the worst escaping (a control character is six bytes). */
    const id = (bytes: number) => '\u0001'.repeat(Math.floor(bytes / 6)) + 'a'.repeat(bytes % 6);
    const fullPhases = Object.fromEntries(
        Array.from({ length: 16 }, (_, i) => [`${'p'.repeat(22)}${String(i).padStart(2, '0')}`, Number.MAX_VALUE]),
    );

    it('cuts a failure text by its escaped bytes inside the encoder, with no helper a writer could skip', () => {
        for (const raw of worstTexts) {
            const line = encodeLedgerLine(
                failed('recipes/some/long/flow/name', { firstFailedStep: raw, errorText: raw }),
            );

            expect(Buffer.byteLength(line)).toBeLessThanOrEqual(4096);
            expect(parseLedger(line).events).toHaveLength(1);
        }
    });

    it('cuts text without splitting a character', () => {
        const emoji = '\u{1f600}'.repeat(500);
        const line = encodeLedgerLine(failed('a', { errorText: emoji }));
        const kept = (JSON.parse(line) as { errorText: string }).errorText;

        expect(Array.from(kept).every((char) => char === '\u{1f600}')).toBe(true);
        expect(Array.from(kept).length).toBeLessThan(1000);
    });

    it('keeps the first reasons and flags the cut, so a long reason list never loses the run', () => {
        const many = Array.from({ length: 40 }, (_, i) => `reason ${String(i)} ${'x'.repeat(300)}`);
        const written = JSON.parse(encodeLedgerLine(start({ reasons: many }))) as {
            reasons: string[];
            reasonsTruncated?: boolean;
        };

        expect(written.reasons).toHaveLength(8);
        expect(written.reasons[0]?.startsWith('reason 0 ')).toBe(true);
        expect(written.reasonsTruncated).toBe(true);
    });

    it('flags the cut when only the count was over, and when only one reason was cut short', () => {
        const flag = (reasons: string[]) =>
            (JSON.parse(encodeLedgerLine(start({ reasons }))) as { reasonsTruncated?: boolean }).reasonsTruncated;

        expect(flag(Array.from({ length: 9 }, () => 'short'))).toBe(true);
        expect(flag(['x'.repeat(121)])).toBe(true);
        expect(flag(Array.from({ length: 8 }, () => 'short'))).toBeUndefined();
        expect(flag(['one'])).toBeUndefined();
    });

    it.each([
        [
            'start with a diagnosis reason',
            () =>
                start({
                    runId: id(80),
                    runKind: 'diagnosis',
                    diagnosisReason: control,
                    host: id(253),
                    base: { kind: 'none', reason: control },
                    reasons: Array.from({ length: 8 }, () => control),
                }),
        ],
        [
            'failed flow',
            () =>
                flow('f', {
                    runId: id(80),
                    flow: id(120),
                    outcome: 'failed',
                    failureClass: 'unknown',
                    firstFailedStep: control,
                    errorText: control,
                    phases: fullPhases,
                    seconds: Number.MAX_VALUE,
                }),
        ],
        [
            'end',
            () =>
                end({
                    runId: id(80),
                    selected: Number.MAX_SAFE_INTEGER,
                    passed: Number.MAX_SAFE_INTEGER,
                    failed: Number.MAX_SAFE_INTEGER,
                    skipped: Number.MAX_SAFE_INTEGER,
                }),
        ],
        [
            'loadWait',
            () =>
                ({
                    v: LEDGER_VERSION,
                    ev: 'loadWait',
                    runId: id(80),
                    at: AT,
                    host: id(253),
                    seconds: Number.MAX_VALUE,
                    from: 'tier',
                }) as const,
        ],
        [
            'story',
            () =>
                ({ v: LEDGER_VERSION, ev: 'story', runId: id(80), at: AT, story: control, result: 'caught' }) as const,
        ],
    ])('holds the worst %s under 4 KB and reads it back', (_kind, build) => {
        const event = build();
        const line = encodeLedgerLine(event);

        expect(Buffer.byteLength(line)).toBeLessThanOrEqual(4096 - 500);
        expect(parseLedger(line).events).toHaveLength(1);
        expect(parseLedger(line).events[0]?.runId).toBe(event.runId);
    });

    it.each([
        ['run id', () => start({ runId: id(81) })],
        ['flow id', () => flow('x', { flow: id(121) })],
        ['host', () => start({ host: id(254) })],
        ['phase name', () => flow('a', { phases: { ['n'.repeat(25)]: 1 } })],
        [
            'a 17th phase',
            () => flow('a', { phases: Object.fromEntries(Array.from({ length: 17 }, (_, i) => [`p${String(i)}`, 1])) }),
        ],
        ['an at with a long fraction', () => start({ at: `2026-12-14T10:00:00.${'1'.repeat(40)}Z` })],
    ])('refuses an oversize or blank %s, never cuts it', (_name, build) => {
        expect(() => encodeLedgerLine(build())).toThrow();
    });
});

describe('isCommit', () => {
    it('takes a full object id and nothing shorter, longer or in capitals', () => {
        expect(isCommit('a'.repeat(40))).toBe(true);
        expect(['a'.repeat(39), 'a'.repeat(41), 'A'.repeat(40), 'main'].filter(isCommit)).toEqual([]);
    });
});

describe('selectionDigest', () => {
    it('does not depend on the order of the ids', () => {
        expect(selectionDigest(['b', 'a', 'c'])).toBe(selectionDigest(['c', 'a', 'b']));
    });

    it('pins the digest of a fixed list, sorted in UTF-16 code-unit order on every machine', () => {
        // mutant: a locale sort, which orders these ids differently and so gives another digest
        const ids = ['Zeta-9', 'alpha_2', 'émile', 'a-1', 'B_3', 'b-0', '10-x', '_edge'];

        expect(selectionDigest(ids)).toBe('03238f7de58d937ce97a1ed2fd48222742cb4c3f6f421428d4227239bcd4fe6e');
    });

    it('tells apart two lists whose ids join to the same text', () => {
        expect(selectionDigest(['a', 'b\nc'])).not.toBe(selectionDigest(['a\nb', 'c']));
    });

    it('tells apart a list from a longer list', () => {
        expect(selectionDigest(['a'])).not.toBe(selectionDigest(['a', 'a']));
    });
});

describe('parseLedger', () => {
    const ids87 = Array.from({ length: 87 }, (_, i) => `f${String(i)}`);

    it('round-trips every event of an 87-flow whole tier, each line under 4 KB', () => {
        const events = [start({}, ids87), ...ids87.map((id) => flow(id)), end({ selected: 87, passed: 87 })];
        const text = events.map(encodeLedgerLine).join('');
        expect(parseLedger(text)).toEqual({ events, tornTail: false, unreadable: [] });
        expect(
            text
                .split('\n')
                .filter(Boolean)
                .every((l) => Buffer.byteLength(l) < 4096),
        ).toBe(true);
    });

    it('skips a line of another major version and reports it with its run, keeping every other line readable', () => {
        const text = `${encodeLedgerLine(start())}${JSON.stringify({ ...start(), v: 2 })}\n${encodeLedgerLine(flow('a'))}`;
        const parsed = parseLedger(text);

        expect(parsed.events.map((event) => event.ev)).toEqual(['start', 'flow']);
        expect(parsed.unreadable).toEqual([{ line: 2, runId: 'r1' }]);
    });

    it('skips an event kind and a failure class this version does not know, and keeps the other runs readable', () => {
        const unknownEv = JSON.stringify({ v: 1, ev: 'later', runId: 'r9', at: AT });
        const unknownClass = JSON.stringify({ ...failed('x'), runId: 'r8', failureClass: 'cosmic' });
        const text = [
            encodeLedgerLine(start()),
            `${unknownEv}\n`,
            `${unknownClass}\n`,
            encodeLedgerLine(flow('a')),
        ].join('');
        const parsed = parseLedger(text);

        expect(parsed.events).toHaveLength(2);
        expect(parsed.unreadable).toEqual([
            { line: 2, runId: 'r9' },
            { line: 3, runId: 'r8' },
        ]);
    });

    it('accepts a field it does not know within the same version (fields are only added)', () => {
        expect(parseLedger(`${JSON.stringify({ ...start(), later: 'x' })}\n`).events).toHaveLength(1);
    });

    it('M6: reports a line that is not JSON with no run, and a line that fails the schema with its run, and never throws', () => {
        expect(parseLedger('{not json\n')).toEqual({ events: [], tornTail: false, unreadable: [{ line: 1 }] });
        expect(parseLedger(`${JSON.stringify({ ...start(), head: 'x' })}\n`).unreadable).toEqual([
            { line: 1, runId: 'r1' },
        ]);
    });

    it('skips a blank line without calling it unreadable', () => {
        // mutant: the blank-line skip deleted
        const line = encodeLedgerLine(start());

        expect(parseLedger(`\n${line}\n${line}`).unreadable).toEqual([]);
    });

    it('M6: skips a torn last line and says so, keeping the history before it', () => {
        const whole = encodeLedgerLine(start());
        const torn = `${whole}${encodeLedgerLine(flow('a')).slice(0, 40)}`;
        const parsed = parseLedger(torn);
        expect(parsed.events).toHaveLength(1);
        expect(parsed.tornTail).toBe(true);
    });

    it('M6: a torn last line that happens to be valid JSON with no newline is still skipped', () => {
        const text = `${encodeLedgerLine(start())}${JSON.stringify(flow('a'))}`;
        const parsed = parseLedger(text);
        expect(parsed.events).toHaveLength(1);
        expect(parsed.tornTail).toBe(true);
    });
});

describe('summarizeRuns', () => {
    it('folds a parsed ledger into one summary per run, each judged with its own unreadable lines', () => {
        const hurt = JSON.stringify({ ...flow('b', { runId: 'r2' }), failureClass: 'cosmic', outcome: 'failed' });
        const text = [
            ...[start({}, ['a']), flow('a'), end({ selected: 1, passed: 1 })].map(encodeLedgerLine),
            ...[
                start({ runId: 'r2' }, ['a']),
                flow('a', { runId: 'r2' }),
                end({ runId: 'r2', selected: 1, passed: 1 }),
            ].map(encodeLedgerLine),
            `${hurt}\n`,
        ].join('');
        const runs = summarizeRuns(parseLedger(text));

        expect(runs.get('r1')?.complete).toBe(true);
        expect(runs.get('r2')?.complete).toBe(false);
    });

    it('leaves a run out of nothing: a run with only an unreadable line is still listed as incomplete', () => {
        const only = JSON.stringify({ v: 1, ev: 'later', runId: 'r7', at: AT });
        const runs = summarizeRuns(parseLedger(`${only}\n`));

        expect(runs.get('r7')?.complete).toBe(false);
    });
});

describe('a run with an unreadable line of its own', () => {
    it('is not complete, while a run beside it stays complete', () => {
        const own = JSON.stringify({ ...flow('b'), failureClass: 'cosmic', outcome: 'failed' });
        const text = [
            ...[start({}, ['a']), flow('a'), end({ selected: 1, passed: 1 })].map(encodeLedgerLine),
            `${own}\n`,
        ].join('');
        const parsed = parseLedger(text);

        expect(summarizeRuns(parsed).get('r1')?.complete).toBe(false);
        expect(summarizeRuns({ ...parsed, unreadable: [] }).get('r1')?.complete).toBe(true);
    });
});

describe('summarizeRun', () => {
    it('is complete with one start, one end and the selected flows, each once', () => {
        expect(sum([start(), flow('a'), flow('b'), end()]).complete).toBe(true);
    });

    it('is incomplete when one flow event is missing, though the end line says all passed', () => {
        // mutant: completeness judged from `end` only
        expect(sum([start(), flow('a'), end()]).complete).toBe(false);
    });

    it('is incomplete with no end (a lane crashed)', () => {
        expect(sum([start(), flow('a'), flow('b')]).complete).toBe(false);
    });

    it('M5: is incomplete when a stray flow id fills the gap of a missing one', () => {
        // mutant: completeness counts flows without checking which
        expect(sum([start(), flow('a'), flow('zzz'), end()]).complete).toBe(false);
    });

    it('a duplicate flow event makes the run incomplete, so a retry cannot turn a failure green', () => {
        const retried = sum([start(), failed('a'), flow('a'), flow('b'), end({ passed: 2 })]);
        expect(retried.duplicated).toBe(true);
        expect(retried.complete).toBe(false);
        expect(sum([start(), flow('a'), flow('a'), end()]).complete).toBe(false);
    });

    it('is incomplete with two start lines, so a second start cannot hide the first', () => {
        expect(sum([start(), start({}, ['a']), flow('a'), end({ selected: 1 })]).complete).toBe(false);
    });

    it('is incomplete with a repeated start line even when every flow ran', () => {
        expect(sum([start(), start(), flow('a'), flow('b'), end()]).complete).toBe(false);
    });

    it('is incomplete when the end counts disagree with the flow events (the flow events are the facts)', () => {
        const lying = sum([start(), failed('a'), flow('b'), end({ passed: 2, failed: 0 })]);
        expect(lying.complete).toBe(false);
        expect(sum([start(), flow('a'), flow('b'), end({ passed: 1, skipped: 1 })]).complete).toBe(false);
        // each count alone: the other two agree with the flow events
        expect(sum([start(), flow('a'), flow('b'), end({ failed: 1 })]).complete).toBe(false);
        expect(sum([start(), flow('a'), flow('b'), end({ skipped: 1 })]).complete).toBe(false);
        expect(sum([start(), flow('a'), flow('b'), end({ passed: 1 })]).complete).toBe(false);
    });

    it('is incomplete when the end line disagrees with the start on the selected count', () => {
        expect(sum([start(), flow('a'), flow('b'), end({ selected: 3 })]).complete).toBe(false);
    });
});

describe('evidenceVerdict, a clean run', () => {
    const green = [start(), flow('a'), flow('b'), end()];

    it('is yes for a complete green run on the merge base with the fetched base', () => {
        expect(answerOf(sum(green), ctx)).toBe('yes');
    });

    it('is no when the run is incomplete', () => {
        expect(answerOf(sum([start(), flow('a'), end()]), ctx)).toBe('no');
    });

    it('is no when the end line says 0 failed but a flow event failed', () => {
        // mutant: the verdict trusts the end counts over the flow events
        const lying = [start(), failed('a'), flow('b'), end({ passed: 2, failed: 0 })];
        expect(answerOf(sum(lying), ctx)).toBe('no');
        expect(answerOf(sum(lying), ctx)).toBe('no');
    });

    it('is no when a flow was skipped', () => {
        const skipped = [start(), flow('a'), flow('b', { outcome: 'skipped' }), end({ passed: 1, skipped: 1 })];
        expect(answerOf(sum(skipped), ctx)).toBe('no');
    });

    it('E2: is no when the start names another base commit', () => {
        const other = [start({ base: { kind: 'mergeBase', commit: sha('9') } }), flow('a'), flow('b'), end()];
        expect(answerOf(sum(other), ctx)).toBe('no');
    });

    it('is yes on this branch own pass record at that commit, and no on any other pass record (A1-1 review 1)', () => {
        const record = [start({ base: { kind: 'passRecord', commit: sha('3') } }), flow('a'), flow('b'), end()];
        expect(answerOf(sum(record), { ...ctx, ownPassRecordCommit: sha('3') })).toBe('yes');
        expect(answerOf(sum(record), { ...ctx, ownPassRecordCommit: sha('4') })).toBe('no');
        expect(answerOf(sum(record), ctx)).toBe('no');
    });

    it('is never yes for a run that selected no flow: nothing ran', () => {
        const empty = [start({}, []), end({ selected: 0, passed: 0 })];
        expect(sum(empty).complete).toBe(true);
        expect(answerOf(sum(empty), ctx)).toBe('no');
    });

    it('is yes for a whole-tier run with no base (A1 before merge-base selection)', () => {
        const none = [start({ base: { kind: 'none', reason: 'no green run' } }), flow('a'), flow('b'), end()];
        expect(answerOf(sum(none), ctx)).toBe('yes');
    });

    it('is no for a run with no base that selected only part of the tier', () => {
        // mutant: `none` counted as evidence whatever it selected
        const partial = [
            start({ base: { kind: 'none', reason: 'no green run' } }, ['a']),
            flow('a'),
            end({ selected: 1, passed: 1 }),
        ];
        expect(answerOf(sum(partial), ctx)).toBe('no');
    });

    it('is no for a run with no base that ran as many flows as the tier has but not the same ones (the digest decides)', () => {
        const other = [
            start({ base: { kind: 'none', reason: 'no green run' } }, ['a', 'z']),
            flow('a'),
            flow('z'),
            end(),
        ];

        expect(answerOf(sum(other), ctx)).toBe('no');
    });

    it('is no for a diagnosis run, however green and complete', () => {
        // D4: a diagnosis run is never evidence
        const diagnosis = [start({ runKind: 'diagnosis', diagnosisReason: 'bisect' }), flow('a'), flow('b'), end()];
        expect(answerOf(sum(diagnosis), ctx)).toBe('no');
    });

    it('is no for a one-off run', () => {
        const oneOff = [start({ runKind: 'oneOff' }), flow('a'), flow('b'), end()];
        expect(answerOf(sum(oneOff), ctx)).toBe('no');
    });

    it('is no for a ledger with only story events (a story event is not a run)', () => {
        const stories = [{ v: 1, ev: 'story', runId: 'r1', story: 's', result: 'caught', at: AT } as LedgerEvent];
        expect(answerOf(sum(stories), ctx)).toBe('no');
    });
});

describe('pairFailures and the failed-run branch of evidenceVerdict (R6)', () => {
    const failedRun = [start(), failed('a'), flow('b'), end({ passed: 1, failed: 1 })];

    it('pairs a failure with the same flow, step and error text in a base run at the same merge base', () => {
        const pairing = pairFailures(sum(failedRun), [baseRun([failed('a')])], MB);
        expect(pairing).toEqual({ paired: ['a'], unpaired: [] });
        // owner ruling 2026-12-14: always fix in the PR, so a paired failure is a report fact and never evidence
        expect(answerOf(sum(failedRun), ctx)).toBe('no');
    });

    it('is no for a failure with no base run', () => {
        expect(answerOf(sum(failedRun), ctx)).toBe('no');
    });

    it('never pairs by flow only: another step or another error text does not pair', () => {
        // mutant: pairing by flow only
        const otherStep = baseRun([failed('a', { firstFailedStep: 'assertVisible: Home' })]);
        const otherText = baseRun([failed('a', { errorText: 'Timeout' })]);
        expect(pairFailures(sum(failedRun), [otherStep], MB).unpaired).toEqual(['a']);
        expect(pairFailures(sum(failedRun), [otherText], MB).unpaired).toEqual(['a']);
    });

    it('never pairs a run with itself: a base run with the same run id is skipped', () => {
        // mutant: the run id of the base run is not compared
        const self = sum([
            start({ runKind: 'diagnosis', diagnosisReason: 'x', head: MB }),
            failed('a'),
            flow('b'),
            end({ passed: 1, failed: 1 }),
        ]);
        expect(pairFailures(self, [self], MB).unpaired).toEqual(['a']);
    });

    it.each(['app', 'flow', 'main', 'machine', 'unknown'])(
        'pairs whatever the class of either side: a base %s failure pairs with an unknown one',
        (failureClass) => {
            // mutant: any class comparison put back. A class is a person's step at triage, and pairing is how they
            // learn that a failure is main's (po, under staff A1-22).
            const run = sum([
                start(),
                failed('a', { failureClass: 'unknown' }),
                flow('b'),
                end({ passed: 1, failed: 1 }),
            ]);
            const base = baseRun([failed('a', { failureClass })]);

            expect(pairFailures(run, [base], MB).paired).toEqual(['a']);
        },
    );

    it('refuses an empty failed step or error text at the schema, so an empty string never counts as known', () => {
        expect(() => encodeLedgerLine(failed('a', { firstFailedStep: '' }))).toThrow();
        expect(() => encodeLedgerLine(failed('a', { errorText: '' }))).toThrow();
    });

    it('never pairs across merge bases: a base run on another commit is ignored', () => {
        // mutant: pairing across merge bases
        const elsewhere = baseRun([failed('a')], { head: sha('8') });
        expect(pairFailures(sum(failedRun), [elsewhere], MB).unpaired).toEqual(['a']);
    });

    it('never pairs across platforms', () => {
        const ios = baseRun([failed('a')], { platform: 'ios' });
        expect(pairFailures(sum(failedRun), [ios], MB).unpaired).toEqual(['a']);
    });

    it('is evidence only for the platform and the PR head it was asked about', () => {
        // mutant: the verdict ignores the platform, or the head, of the run's start line
        const green = sum([start(), flow('a'), flow('b'), end({ passed: 2 })]);

        expect(answerOf(green, ctx)).toBe('yes');
        expect(answerOf(green, { ...ctx, platform: 'ios' })).toBe('no');
        expect(answerOf(green, { ...ctx, prHead: sha('9') })).toBe('no');
    });

    it.each(['tier', 'oneOff'])('pairs against a base run of kind %s too, not only a diagnosis run', (runKind) => {
        // mutant: base runs filtered to diagnosis runs, which the staff ruling does not ask for
        const base = baseRun([failed('a')], { runKind, diagnosisReason: undefined });

        expect(pairFailures(sum(failedRun), [base], MB).paired).toEqual(['a']);
    });

    it('does not pair a failure that only a story run at the merge base reports', () => {
        // mutant: a story event counted as a flow event of a base run
        const storyRun = sum([
            start({ runId: 'b1', head: MB }),
            { v: LEDGER_VERSION, ev: 'story', runId: 'b1', story: 'a', result: 'failed', at: AT },
        ]);

        expect(pairFailures(sum(failedRun), [storyRun], MB).unpaired).toEqual(['a']);
    });

    it.each(['firstFailedStep', 'errorText'])('never pairs a failure that has no %s, even on both sides', (key) => {
        // mutant: the step or the text check dropped, so that `undefined === undefined` pairs
        const bare = (id: string) => failed(id, { [key]: undefined });
        const run = sum([start(), bare('a'), flow('b'), end({ passed: 1, failed: 1 })]);

        expect(pairFailures(run, [baseRun([bare('a')])], MB).unpaired).toEqual(['a']);
        expect(pairFailures(run, [baseRun([failed('a')])], MB).unpaired).toEqual(['a']);
        expect(pairFailures(sum(failedRun), [baseRun([bare('a')])], MB).unpaired).toEqual(['a']);
    });

    it.each([
        ['differs only in case', 'Element not found', 'element not found'],
        ['differs only in surrounding whitespace', 'Element not found', ' Element not found\n'],
        ['differs only in a digit', 'Timed out after 30 s', 'Timed out after 31 s'],
        ['is a prefix of the other', 'Element not found', 'Element not found: Home'],
        ['has the base as its prefix', 'Element not found: Home', 'Element not found'],
    ])('does not pair an error text that %s', (_name, head, base) => {
        // mutants: a trimmed, lowercased or prefix compare (po: exact stored text)
        const run = sum([start(), failed('a', { errorText: head }), flow('b'), end({ passed: 1, failed: 1 })]);

        expect(pairFailures(run, [baseRun([failed('a', { errorText: base })])], MB).unpaired).toEqual(['a']);
    });

    it('pairs two error texts that are equal up to the byte cut, because both are stored cut alike', () => {
        // mutant: the cut applied to one side only
        const stored = (tail: string): LedgerEvent => {
            const line = encodeLedgerLine(failed('a', { errorText: `${'x'.repeat(2000)}${tail}` }));
            const event = parseLedger(line).events.at(0);

            expect(event).toBeDefined();

            return event ?? failed('a');
        };

        const run = sum([start(), stored('head'), flow('b'), end({ passed: 1, failed: 1 })]);

        expect(pairFailures(run, [baseRun([stored('base')])], MB).paired).toEqual(['a']);
    });

    it('keeps the events of a base run that also has an unreadable line, so its failures still pair', () => {
        // mutant: an unreadable line wipes the events its run already has
        const events = [
            start({ runId: 'b1', runKind: 'diagnosis', diagnosisReason: 'main failure', head: MB }, ['a', 'b']),
            { ...failed('a'), runId: 'b1' },
            end({ runId: 'b1', failed: 1, passed: 1 }),
        ];
        const read = summarizeRuns({ events, tornTail: false, unreadable: [{ line: 3, runId: 'b1' }] }).get('b1');
        const run = sum([start(), failed('a'), flow('b'), end({ passed: 1, failed: 1 })]);

        expect(read?.start).toBeDefined();
        expect(pairFailures(run, read === undefined ? [] : [read], MB).paired).toEqual(['a']);
    });

    it('is no whether some or all failures pair', () => {
        const two = sum([start(), failed('a'), failed('b'), end({ passed: 0, failed: 2 })]);
        const bothMain = [baseRun([failed('a'), failed('b')])];
        const oneMain = [baseRun([failed('a')])];

        expect(pairFailures(two, bothMain, MB).paired).toEqual(['a', 'b']);
        expect(pairFailures(two, oneMain, MB).unpaired).toEqual(['b']);
        expect(answerOf(two, ctx)).toBe('no');
    });

    it('is no for a paired failure when the run itself is a diagnosis run', () => {
        const diagnosis = sum([
            start({ runKind: 'diagnosis', diagnosisReason: 'x' }),
            failed('a'),
            flow('b'),
            end({ passed: 1, failed: 1 }),
        ]);
        expect(answerOf(diagnosis, ctx)).toBe('no');
    });
});

describe('mutation survivors: pairing and the verdict', () => {
    it('leaves a failure unpaired, without throwing, when its run has no start line', () => {
        const startless = sum([failed('a')]);

        expect(pairFailures(startless, [baseRun([failed('a')])], MB).unpaired).toEqual(['a']);
    });

    it('is no for a pass record base that only happens to be the merge base', () => {
        // mutant: the merge base accepted whatever kind the base is
        const run = sum([start({ base: { kind: 'passRecord', commit: MB } }), flow('a'), flow('b'), end()]);

        expect(answerOf(run, { ...ctx, ownPassRecordCommit: undefined })).toBe('no');
    });
});

describe('evidenceVerdict: why a run of this kind or completeness is never evidence', () => {
    it.each([
        ['oneOff', 'a one-off run is never evidence'],
        ['diagnosis', 'a diagnosis run is never evidence'],
    ])('names a %s run', (runKind, reason) => {
        const over = { runKind, diagnosisReason: runKind === 'diagnosis' ? 'why' : undefined };
        const run = sum([start(over), flow('a'), flow('b'), end()]);

        expect(evidenceVerdict(run, ctx)).toEqual({ evidence: 'no', reason });
    });

    it('says a run with no end is not complete', () => {
        expect(evidenceVerdict(sum([start(), flow('a'), flow('b')]), ctx)).toEqual({
            evidence: 'no',
            reason: 'the run is not complete',
        });
    });
});

describe('pairFailures: a base run whose start line was lost', () => {
    it('is skipped, without throwing', () => {
        const lost = { ...baseRun([failed('a')]), start: undefined };

        expect(pairFailures(sum([start(), failed('a'), end()]), [lost], MB).unpaired).toEqual(['a']);
    });
});
