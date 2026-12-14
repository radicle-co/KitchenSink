import { describe, expect, it } from 'vitest';

import {
    LEDGER_VERSION,
    encodeLedgerLine,
    evidenceVerdict,
    pairFailures,
    parseLedger,
    selectionDigest,
    capText,
    clampReasons,
    ERROR_TEXT_BYTES,
    FAILED_STEP_BYTES,
    summarizeRun,
    summarizeRuns,
    type EvidenceContext,
    type LedgerEvent,
} from '../src/runLedger.js';

const AT = '2026-12-14T10:00:00.000Z';
const sha = (c: string): string => c.repeat(40);
const HEAD = sha('1');
const MB = sha('2');

const start = (over: Record<string, unknown> = {}, flows: readonly string[] = ['a', 'b']): LedgerEvent =>
    ({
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
    }) as LedgerEvent;

const flow = (id: string, over: Record<string, unknown> = {}): LedgerEvent =>
    ({
        v: LEDGER_VERSION,
        ev: 'flow',
        runId: 'r1',
        flow: id,
        outcome: 'passed',
        seconds: 61,
        phases: { build: 3, boot: 20, run: 38 },
        at: AT,
        ...over,
    }) as LedgerEvent;

const failed = (id: string, over: Record<string, unknown> = {}): LedgerEvent =>
    flow(id, {
        outcome: 'failed',
        failureClass: 'app',
        firstFailedStep: 'tapOn: Save',
        errorText: 'Element not found: Save',
        ...over,
    });

const end = (over: Record<string, unknown> = {}): LedgerEvent =>
    ({
        v: LEDGER_VERSION,
        ev: 'end',
        runId: 'r1',
        at: AT,
        selected: 2,
        passed: 2,
        failed: 0,
        skipped: 0,
        ...over,
    }) as LedgerEvent;

/** A run read as the reader reads it when its file had no unreadable line. */
const sum = (events: readonly LedgerEvent[]) => summarizeRun(events, false);

const ctx: EvidenceContext = {
    mergeBaseWithFetchedBase: MB,
    ownPassRecordCommit: undefined,
    tierDigest: selectionDigest(['a', 'b']),
    baseRuns: [],
};

/** A base run: a diagnosis run on the merge base commit, with the given failures. */
const baseRun = (failures: readonly LedgerEvent[], over: Record<string, unknown> = {}) =>
    sum([
        start({ runId: 'b1', runKind: 'diagnosis', diagnosisReason: 'main failure', head: MB, ...over }, ['a', 'b']),
        ...failures,
        end({ runId: 'b1', failed: failures.length, passed: 2 - failures.length }),
    ]);

describe('encodeLedgerLine', () => {
    it('writes one JSON line carrying the version', () => {
        const line = encodeLedgerLine(start());
        expect(line.endsWith('\n')).toBe(true);
        expect(JSON.parse(line)).toMatchObject({ v: 1, ev: 'start', runId: 'r1' });
    });

    it('accepts a loadWait from the device lock, and refuses one from a source the schema does not know (A1-8)', () => {
        const wait = { v: LEDGER_VERSION, ev: 'loadWait', runId: 'r1', at: AT, host: 'mac', seconds: 12 };

        expect(JSON.parse(encodeLedgerLine({ ...wait, from: 'lock' } as LedgerEvent))).toMatchObject({ from: 'lock' });
        expect(() => encodeLedgerLine({ ...wait, from: 'queue' } as unknown as LedgerEvent)).toThrow();
    });

    it('refuses an event that does not fit the schema (a dropped field)', () => {
        const { host: _host, ...withoutHost } = start() as unknown as Record<string, unknown>;
        expect(() => encodeLedgerLine(withoutHost as unknown as LedgerEvent)).toThrow();
    });

    it('takes a line of exactly 4096 bytes with its newline and refuses one of 4097, counting bytes and not characters', () => {
        const story = (name: string): LedgerEvent =>
            ({ v: LEDGER_VERSION, ev: 'story', runId: 'r1', at: AT, story: name, result: 'passed' }) as LedgerEvent;
        const room = 4096 - Buffer.byteLength(encodeLedgerLine(story('x')));

        expect(Buffer.byteLength(encodeLedgerLine(story('x'.repeat(1 + room))))).toBe(4096);
        expect(() => encodeLedgerLine(story('x'.repeat(2 + room)))).toThrow(/4096/u);
        // Three bytes a character: the same character count is over the limit in bytes.
        expect(() => encodeLedgerLine(story('\u6f22'.repeat(Math.ceil((room + 1) / 3) + 1)))).toThrow(/4096/u);
    });

    it('keeps the largest real failed-flow line under 4 KB', () => {
        const worst = failed('recipes/some/long/flow/name/for/the/worst/case', {
            firstFailedStep: 'x'.repeat(400),
            errorText: 'y'.repeat(1000),
        });
        expect(Buffer.byteLength(encodeLedgerLine(worst))).toBeLessThan(4096);
    });

    it('refuses an over-long error text or failed step, so the cap holds', () => {
        expect(() => encodeLedgerLine(failed('a', { errorText: 'y'.repeat(1001) }))).toThrow();
        expect(() => encodeLedgerLine(failed('a', { firstFailedStep: 'x'.repeat(401) }))).toThrow();
    });

    it('M1: refuses a failed flow with no failure class', () => {
        const { failureClass: _class, ...noClass } = failed('a') as unknown as Record<string, unknown>;
        expect(() => encodeLedgerLine(noClass as unknown as LedgerEvent)).toThrow();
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

describe('the caps keep a real line under 4 KB', () => {
    const ansi = '\u001b[31mred\u001b[0m '.repeat(300);
    const cjk = '\u6f22\u5b57'.repeat(600);

    it('cuts a failure text by its escaped bytes, so ANSI escapes and CJK text never overflow the line', () => {
        for (const raw of [ansi, cjk, '\u0001'.repeat(1000)]) {
            const line = encodeLedgerLine(
                failed('recipes/some/long/flow/name', {
                    firstFailedStep: capText(raw, 400, FAILED_STEP_BYTES),
                    errorText: capText(raw, 1000, ERROR_TEXT_BYTES),
                }),
            );

            expect(Buffer.byteLength(line)).toBeLessThanOrEqual(4096);
            expect(parseLedger(line).events).toHaveLength(1);
        }
    });

    it('cuts text without splitting a character, and leaves a short text alone', () => {
        expect(capText('abc', 10, 100)).toBe('abc');
        expect(capText('\u{1f600}\u{1f600}\u{1f600}', 2, 100)).toBe('\u{1f600}\u{1f600}');
        expect(capText('\u{1f600}'.repeat(10), 100, 30)).toBe('\u{1f600}'.repeat(7));
    });

    it('keeps the first reasons and flags the cut, so a long reason list never loses the run', () => {
        const many = Array.from({ length: 40 }, (_, i) => `reason ${i} ${'x'.repeat(300)}`);
        const { reasons, reasonsTruncated } = clampReasons(many);

        expect(reasons).toHaveLength(8);
        expect(reasonsTruncated).toBe(true);
        expect(clampReasons(['one']).reasonsTruncated).toBeUndefined();
        expect(Buffer.byteLength(encodeLedgerLine(start({ reasons, reasonsTruncated })))).toBeLessThanOrEqual(4096);
    });

    it('flags the cut when only the count was over, and when only one reason was cut short', () => {
        expect(clampReasons(Array.from({ length: 9 }, () => 'short')).reasonsTruncated).toBe(true);
        expect(clampReasons(['x'.repeat(121)]).reasonsTruncated).toBe(true);
        expect(clampReasons(Array.from({ length: 8 }, () => 'short')).reasonsTruncated).toBeUndefined();
    });

    it('holds the worst start event under 4 KB: eight longest reasons, a long host, a long diagnosis reason', () => {
        const worst = start({
            runKind: 'diagnosis',
            diagnosisReason: 'd'.repeat(200),
            host: 'h'.repeat(100),
            base: { kind: 'none', reason: 'n'.repeat(200) },
            reasons: clampReasons(Array.from({ length: 8 }, () => '\u0001'.repeat(300))).reasons,
        });

        expect(Buffer.byteLength(encodeLedgerLine(worst))).toBeLessThanOrEqual(4096);
    });

    it('refuses more phases, a longer phase name or a longer host than the caps allow', () => {
        const phaseNames = Object.fromEntries(Array.from({ length: 17 }, (_, i) => [`p${i}`, 1]));

        expect(() => encodeLedgerLine(flow('a', { phases: phaseNames }))).toThrow();
        expect(() => encodeLedgerLine(flow('a', { phases: { ['n'.repeat(41)]: 1 } }))).toThrow();
        expect(() => encodeLedgerLine(start({ host: 'h'.repeat(101) }))).toThrow();
    });
});

describe('selectionDigest', () => {
    it('does not depend on the order of the ids', () => {
        expect(selectionDigest(['b', 'a', 'c'])).toBe(selectionDigest(['c', 'a', 'b']));
    });

    it('tells apart two lists whose ids join to the same text', () => {
        expect(selectionDigest(['a', 'b\nc'])).not.toBe(selectionDigest(['a\nb', 'c']));
    });

    it('tells apart a list from a longer list', () => {
        expect(selectionDigest(['a'])).not.toBe(selectionDigest(['a', 'a']));
    });
});

describe('parseLedger', () => {
    const ids87 = Array.from({ length: 87 }, (_, i) => `f${i}`);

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

    it('refuses an event of another run among the events of one run', () => {
        expect(sum([start(), flow('a'), flow('b', { runId: 'other' }), end()]).complete).toBe(false);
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
        const events = parsed.events.filter((event) => event.runId === 'r1');
        const hurt = parsed.unreadable.some((line) => line.runId === 'r1');

        expect(summarizeRun(events, hurt).complete).toBe(false);
        expect(summarizeRun(events, false).complete).toBe(true);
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
        expect(evidenceVerdict(sum(green), ctx)).toBe('yes');
    });

    it('is no when the run is incomplete', () => {
        expect(evidenceVerdict(sum([start(), flow('a'), end()]), ctx)).toBe('no');
    });

    it('is no when the end line says 0 failed but a flow event failed', () => {
        // mutant: the verdict trusts the end counts over the flow events
        const lying = [start(), failed('a'), flow('b'), end({ passed: 2, failed: 0 })];
        expect(evidenceVerdict(sum(lying), { ...ctx, baseRuns: [baseRun([failed('a')])] })).toBe('no');
        expect(evidenceVerdict(sum(lying), ctx)).toBe('no');
    });

    it('is no when a flow was skipped', () => {
        const skipped = [start(), flow('a'), flow('b', { outcome: 'skipped' }), end({ passed: 1, skipped: 1 })];
        expect(evidenceVerdict(sum(skipped), ctx)).toBe('no');
    });

    it('E2: is no when the start names another base commit', () => {
        const other = [start({ base: { kind: 'mergeBase', commit: sha('9') } }), flow('a'), flow('b'), end()];
        expect(evidenceVerdict(sum(other), ctx)).toBe('no');
    });

    it('is yes on this branch own pass record at that commit, and no on any other pass record (A1-1 review 1)', () => {
        const record = [start({ base: { kind: 'passRecord', commit: sha('3') } }), flow('a'), flow('b'), end()];
        expect(evidenceVerdict(sum(record), { ...ctx, ownPassRecordCommit: sha('3') })).toBe('yes');
        expect(evidenceVerdict(sum(record), { ...ctx, ownPassRecordCommit: sha('4') })).toBe('no');
        expect(evidenceVerdict(sum(record), ctx)).toBe('no');
    });

    it('is never yes for a run that selected no flow: nothing ran', () => {
        const empty = [start({}, []), end({ selected: 0, passed: 0 })];
        expect(sum(empty).complete).toBe(true);
        expect(evidenceVerdict(sum(empty), ctx)).toBe('no');
    });

    it('is yes for a whole-tier run with no base (A1 before merge-base selection)', () => {
        const none = [start({ base: { kind: 'none', reason: 'no green run' } }), flow('a'), flow('b'), end()];
        expect(evidenceVerdict(sum(none), ctx)).toBe('yes');
    });

    it('is no for a run with no base that selected only part of the tier', () => {
        // mutant: `none` counted as evidence whatever it selected
        const partial = [
            start({ base: { kind: 'none', reason: 'no green run' } }, ['a']),
            flow('a'),
            end({ selected: 1, passed: 1 }),
        ];
        expect(evidenceVerdict(sum(partial), ctx)).toBe('no');
    });

    it('is no for a run with no base that ran as many flows as the tier has but not the same ones (the digest decides)', () => {
        const other = [
            start({ base: { kind: 'none', reason: 'no green run' } }, ['a', 'z']),
            flow('a'),
            flow('z'),
            end(),
        ];

        expect(evidenceVerdict(sum(other), ctx)).toBe('no');
    });

    it('is no for a diagnosis run, however green and complete', () => {
        // D4: a diagnosis run is never evidence
        const diagnosis = [start({ runKind: 'diagnosis', diagnosisReason: 'bisect' }), flow('a'), flow('b'), end()];
        expect(evidenceVerdict(sum(diagnosis), ctx)).toBe('no');
    });

    it('is no for a one-off run', () => {
        const oneOff = [start({ runKind: 'oneOff' }), flow('a'), flow('b'), end()];
        expect(evidenceVerdict(sum(oneOff), ctx)).toBe('no');
    });

    it('is no for a ledger with only story events (a story event is not a run)', () => {
        const stories = [{ v: 1, ev: 'story', runId: 'r1', story: 's', result: 'caught', at: AT } as LedgerEvent];
        expect(evidenceVerdict(sum(stories), ctx)).toBe('no');
    });
});

describe('pairFailures and the failed-run branch of evidenceVerdict (R6)', () => {
    const failedRun = [start(), failed('a'), flow('b'), end({ passed: 1, failed: 1 })];

    it('pairs a failure with the same flow, step and error text in a base run at the same merge base', () => {
        const pairing = pairFailures(sum(failedRun), [baseRun([failed('a')])], MB);
        expect(pairing).toEqual({ paired: ['a'], unpaired: [] });
        expect(evidenceVerdict(sum(failedRun), { ...ctx, baseRuns: [baseRun([failed('a')])] })).toBe('yes');
    });

    it('is no for a failure with no base run', () => {
        expect(evidenceVerdict(sum(failedRun), ctx)).toBe('no');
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

    it('never pairs a machine failure with an app failure of the same step and text', () => {
        // mutant: the failure class is not compared
        const machine = baseRun([failed('a', { failureClass: 'machine' })]);
        expect(pairFailures(sum(failedRun), [machine], MB).unpaired).toEqual(['a']);
    });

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

    it('never pairs an unknown failure, on either side', () => {
        // mutant: unknown counted as a match
        const unknown = (id: string) =>
            failed(id, { firstFailedStep: undefined, errorText: undefined, failureClass: 'unknown' });
        const run = sum([start(), unknown('a'), flow('b'), end({ passed: 1, failed: 1 })]);
        expect(pairFailures(run, [baseRun([unknown('a')])], MB).unpaired).toEqual(['a']);
        expect(pairFailures(run, [baseRun([failed('a')])], MB).unpaired).toEqual(['a']);
        expect(pairFailures(sum(failedRun), [baseRun([unknown('a')])], MB).unpaired).toEqual(['a']);
    });

    it('never pairs a failure whose class is unknown, even with a matching step and text', () => {
        // mutant: unknown class paired when step and text are present
        const unk = (id: string) => failed(id, { failureClass: 'unknown' });
        const run = sum([start(), unk('a'), flow('b'), end({ passed: 1, failed: 1 })]);
        expect(pairFailures(run, [baseRun([failed('a')])], MB).unpaired).toEqual(['a']);
        expect(pairFailures(sum(failedRun), [baseRun([unk('a')])], MB).unpaired).toEqual(['a']);
    });

    it('is no when only some failures pair', () => {
        const two = sum([start(), failed('a'), failed('b'), end({ passed: 0, failed: 2 })]);
        expect(evidenceVerdict(two, { ...ctx, baseRuns: [baseRun([failed('a')])] })).toBe('no');
        expect(evidenceVerdict(two, { ...ctx, baseRuns: [baseRun([failed('a'), failed('b')])] })).toBe('yes');
    });

    it('is no for a paired failure when the run itself is a diagnosis run', () => {
        const diagnosis = sum([
            start({ runKind: 'diagnosis', diagnosisReason: 'x' }),
            failed('a'),
            flow('b'),
            end({ passed: 1, failed: 1 }),
        ]);
        expect(evidenceVerdict(diagnosis, { ...ctx, baseRuns: [baseRun([failed('a')])] })).toBe('no');
    });
});
