/**
 * A BARE `scrollUntilVISIBLE` FOLLOWED BY A TAP ON THE SAME ELEMENT TAPS WHATEVER COVERS IT ON iOS.
 *
 * `scrollUntilVisible` stops the moment the element counts as visible, which is when it has just come in at the screen's
 * edge. iOS (XCUITest) counts an element visible while the sticky editor header, the pinned action bar or the tab bar
 * covers it, so the `tapOn` that follows lands on the covering control (ingredientGroups, full local iOS shard 1,
 * 2026-10-18: a row's ⋯ was under the header's ⋯ and the header's menu opened). Android drops what an overlay covers, so
 * it never shows.
 *
 * Maestro's `centerElement: true` would fix the middle of a page, but it keeps swiping until the element is near the
 * centre or the timeout ends and never notices the end of a page (`Orchestra.scrollUntilVisible`, read from
 * maestro-orchestra's bytecode), so a blanket `centerElement` fails at a page's end. The fix is ONE shared step,
 * `common/scrollIntoTapView.yaml`: a required scroll, then an OPTIONAL short centring pass.
 *
 * A second rule, `unsettledScrolls`: every `scrollUntilVisible` is followed straight away by a call to the shared
 * settle step (`SETTLE_STEP`), so a tap at the end of a scroll is not spent stopping it (iOS
 * keeps decelerating, and Maestro's own wait does not cover it).
 *
 * The rule, over every committed flow, parsed as YAML (not grepped, so comments and quoting cannot hide a pair): a
 * `scrollUntilVisible` immediately followed, in the same command list, by a `tapOn` of the same text is refused unless
 * the scroll has `centerElement: true`.
 *
 * Exempt by rule: the shared step's own file, and LEFT/RIGHT scrolls. A horizontal rail is covered by neither the
 * sticky header nor the bars, which sit above and below the page, never beside it.
 *
 * A flow that does not parse FAILS this suite. Prettier ignores `.maestro`, so this is the only syntax check a scripted
 * edit of the flows gets before Maestro loads them.
 */

import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join, posix } from 'node:path';

import { describe, expect, it } from 'vitest';
import { parseAllDocuments } from 'yaml';

import {
    FLOW_ROOT,
    callsSettleStep,
    REPO_ROOT,
    SETTLE_STEP,
    commandLists,
    committedFlowFiles,
    isRecord,
    namesFlow,
    parseFlow,
    textOf,
} from './maestroFlowYaml.js';

const SHARED_STEP = 'common/scrollIntoTapView.yaml';
const SHARED_STEP_FILE = `${FLOW_ROOT}/recipes/${SHARED_STEP}`;
const SHARED_STEP_NAME = 'scrollIntoTapView.yaml';

/** The default tab-bar lift, in percent of the screen height: main's value, which every caller was proven with. */
const MAIN_LIFT_PERCENT = 10;

/** The flows (paths under the flow root) that may pass `TALL_LIFT`. Closed: a new caller is a reviewed change. */
const TALL_LIFT_CALLERS = ['accountErasure.yaml'] as const;

/** Whether a path names the shared step, by file name (`namesFlow`). Pure. */
const isSharedStep = (path: string): boolean => namesFlow(path, SHARED_STEP_NAME);

/**
 * How many bare pairs the suite held when the shared step was introduced (136 found, 6 already centred). The floor
 * keeps the scan honest: a parser change that stopped seeing pairs would otherwise pass with nothing to refuse.
 */
const MIN_SHARED_STEP_CALLS = 125;

/**
 * Pairs that stay bare on purpose, because the shared step cannot carry them. Closed: keyed by flow and element text,
 * each entry needs a reason, and an entry that matches no pair fails the suite. Empty now: the last entry,
 * `landscape.yaml`'s slow scroll to "Add an ingredient", is followed by a centring pass since the iOS run of 2026-10-19.
 */
const BARE_ALLOWED: ReadonlyArray<{ readonly file: string; readonly text: string; readonly reason: string }> = [];

/** One `scrollUntilVisible` followed, past any further scrolls, by a `tapOn` of the same text. */
interface ScrollTapPair {
    readonly file: string;
    readonly text: string;
    readonly direction: string;
    readonly centered: boolean;
}

/**
 * Every scroll-then-tap pair in one flow, vertical or not. Pure.
 *
 * @param file - The flow's path, for the report.
 * @param source - The flow's YAML.
 * @returns One entry per `scrollUntilVisible` whose next command past any further scrolls taps the same text.
 */
export function scrollTapPairsIn(file: string, source: string): readonly ScrollTapPair[] {
    return parseFlow(file, source).flatMap((document) =>
        [...commandLists(document)].flatMap((commands) =>
            commands.flatMap((command, index): ScrollTapPair[] => {
                if (!isRecord(command) || !isRecord(command['scrollUntilVisible'])) {
                    return [];
                }

                // The scrolls straight after this one, then the first command that is not a scroll. A second scroll (to a
                // hint under a label, say) moves nothing when its own target is already "visible", so a tap after the
                // run still taps what THIS scroll stopped on.
                const run = commands.slice(index + 1);
                const after = run.findIndex((each) => !isRecord(each) || !isRecord(each['scrollUntilVisible']));
                const next = after === -1 ? undefined : run[after];
                const scroll = command['scrollUntilVisible'];
                const scrolled = textOf(scroll['element']);

                if (!isRecord(next) || scrolled === undefined || scrolled !== textOf(next['tapOn'])) {
                    return [];
                }

                const direction = typeof scroll['direction'] === 'string' ? scroll['direction'].toUpperCase() : 'DOWN';
                const centered = [command, ...run.slice(0, after)].some(
                    (each) =>
                        isRecord(each) &&
                        isRecord(each['scrollUntilVisible']) &&
                        textOf(each['scrollUntilVisible']['element']) === scrolled &&
                        each['scrollUntilVisible']['centerElement'] === true,
                );

                return [{ file, text: scrolled, direction, centered }];
            }),
        ),
    );
}

/** Whether a direction is horizontal: a rail, which neither sticky chrome nor the bars cover. Pure. */
const isHorizontal = (direction: string): boolean => direction === 'LEFT' || direction === 'RIGHT';

/** Whether the pair is on the closed allowlist. Pure. */
const isAllowed = (pair: ScrollTapPair): boolean =>
    BARE_ALLOWED.some(({ file, text }) => pair.file === file && pair.text === text);

/**
 * The pairs this rule refuses. Pure.
 *
 * @param pairs - Every pair found.
 * @returns One message per vertical, uncentred, unallowlisted pair, outside the shared step's own file.
 */
export function refusedPairs(pairs: readonly ScrollTapPair[]): readonly string[] {
    return pairs
        .filter(({ file }) => !isSharedStep(file))
        .filter((pair) => !pair.centered && !isHorizontal(pair.direction) && !isAllowed(pair))
        .map(
            ({ file, text, direction }) =>
                `${file}: scrolls ${direction} to ${JSON.stringify(text)} and taps it bare; use runFlow ${SHARED_STEP}`,
        );
}

/** One call to the shared step, with the env it passes. */
interface StepCall {
    readonly file: string;
    readonly env: Record<string, unknown>;
}

/**
 * Every call to the shared step in one flow. Pure.
 *
 * @param file - The flow's path, for the report.
 * @param source - The flow's YAML.
 * @returns One entry per `runFlow` whose file is the shared step.
 */
export function stepCallsIn(file: string, source: string): readonly StepCall[] {
    return parseFlow(file, source).flatMap((document) =>
        [...commandLists(document)].flatMap((commands) =>
            commands.flatMap((command): StepCall[] => {
                if (!isRecord(command) || !isRecord(command['runFlow'])) {
                    return [];
                }

                const call = command['runFlow'];
                const target = call['file'];

                return typeof target === 'string' && isSharedStep(target)
                    ? [{ file, env: isRecord(call['env']) ? call['env'] : {} }]
                    : [];
            }),
        ),
    );
}

/** Calls that omit a TARGET, or pass a DIRECTION the step does not take. Pure. */
export function malformedCalls(calls: readonly StepCall[]): readonly string[] {
    return calls
        .filter(
            ({ env }) =>
                typeof env['TARGET'] !== 'string' ||
                env['TARGET'] === '' ||
                (env['DIRECTION'] !== 'UP' && env['DIRECTION'] !== 'DOWN'),
        )
        .map(({ file, env }) => `${file}: ${SHARED_STEP} called with ${JSON.stringify(env)}`);
}

/** The settle step's file name, derived from the one constant that names the step, so no second copy can drift. */
const SETTLE_STEP_NAME = posix.basename(SETTLE_STEP);

/**
 * Every `scrollUntilVisible` whose run of scrolls is not followed straight away by a call to the settle step. Pure.
 *
 * iOS keeps decelerating after a scroll, and Maestro's own wait does not cover it, so a tap at the end of the scroll is
 * spent stopping the scroll (the #640 step-4 finding). A run of consecutive scrolls needs ONE settle, after its last.
 * The wait itself lives only in the step (`maestroNoTimingCrutches.test.ts` allows it nowhere else), so the flows hold
 * one piece of knowledge about it: the call.
 *
 * @param file - The flow's path, for the report.
 * @param source - The flow's YAML.
 * @returns One message per unsettled run of scrolls.
 */
export function unsettledScrolls(file: string, source: string): readonly string[] {
    const scrolls = (command: unknown): boolean => isRecord(command) && isRecord(command['scrollUntilVisible']);

    return parseFlow(file, source).flatMap((document) =>
        [...commandLists(document)].flatMap((commands) =>
            commands.flatMap((command, index): string[] =>
                scrolls(command) && !scrolls(commands[index + 1]) && !callsSettleStep(file, commands[index + 1])
                    ? [`${file}: a scrollUntilVisible is not followed by runFlow ${SETTLE_STEP_NAME}`]
                    : [],
            ),
        ),
    );
}

/** A flow file two levels under the flow root, so `../` and `common/` calls resolve against a real tree. */
const AT = `${FLOW_ROOT}/recipes/a.yaml`;

/**
 * Every call to the settle step that does not directly follow a scroll gesture. Pure.
 *
 * The owner approved one wait, after a scroll gesture (decision 2026-12-12, amended: a `scrollUntilVisible` or a
 * swipe), so the step is not a general pause: a call at the start of a flow, after a tap or any other command, or twice
 * in a row is refused. A call counts by the step's file name, so a conditional or mis-pathed call is still judged.
 *
 * @param file - The flow's path, for the report.
 * @param source - The flow's YAML.
 * @returns One message per stray call.
 */
export function strayCalls(file: string, source: string): readonly string[] {
    const names = (command: unknown): boolean => {
        const call = isRecord(command) ? command['runFlow'] : undefined;
        const target = isRecord(call) ? call['file'] : call;

        return typeof target === 'string' && namesFlow(target, SETTLE_STEP_NAME);
    };

    const gesture = (command: unknown): boolean =>
        isRecord(command) && (isRecord(command['scrollUntilVisible']) || isRecord(command['swipe']));

    return parseFlow(file, source).flatMap((document) =>
        [...commandLists(document)].flatMap((commands) =>
            commands.flatMap((command, index): string[] =>
                names(command) && !gesture(commands[index - 1])
                    ? [`${file}: runFlow ${SETTLE_STEP_NAME} does not directly follow a scrollUntilVisible or a swipe`]
                    : [],
            ),
        ),
    );
}

const flow = (body: string): string => `appId: x\n---\n${body}`;
const PAIR = "- scrollUntilVisible:\n    element: 'Save'\n    direction: DOWN\n- tapOn: 'Save'\n";

describe('the rules themselves', () => {
    it('refuses a bare pair', () => {
        expect(refusedPairs(scrollTapPairsIn('a.yaml', flow(PAIR)))).toHaveLength(1);
    });

    it('finds a pair nested inside runFlow commands, a repeat and a when block', () => {
        const nested = flow(
            `- runFlow:\n    when:\n      platform: iOS\n    commands:\n      - repeat:\n          times: 2\n          commands:\n            - scrollUntilVisible:\n                element: 'Save'\n                direction: UP\n            - tapOn: 'Save'\n`,
        );

        expect(refusedPairs(scrollTapPairsIn('a.yaml', nested))).toHaveLength(1);
    });

    it('reads dict selectors on both sides, and a direction left at its DOWN default', () => {
        const dict = flow(
            "- scrollUntilVisible:\n    element:\n      text: 'Save'\n- tapOn:\n    text: 'Save'\n    index: 1\n",
        );
        const [pair] = scrollTapPairsIn('a.yaml', dict);

        expect(pair).toMatchObject({ text: 'Save', direction: 'DOWN', centered: false });
        expect(refusedPairs([pair as ScrollTapPair])).toHaveLength(1);
    });

    it('finds a pair across a run of scrolls: the tap after the LAST scroll still taps what the first one stopped on', () => {
        // Local iOS run, 2026-10-20, `addIngredientLine`: a scroll to the field's label, then one to its hint, then a tap
        // on the label. Both scrolls stopped with the label under the pinned action bar, and the tap missed the field.
        const run = flow(
            "- scrollUntilVisible:\n    element: 'Add'\n    direction: DOWN\n- scrollUntilVisible:\n    element: 'Hint'\n    direction: DOWN\n- tapOn: 'Add'\n",
        );

        expect(refusedPairs(scrollTapPairsIn('a.yaml', run))).toHaveLength(1);
    });

    it('accepts a run of scrolls when a scroll to the tapped text centres it', () => {
        const run = flow(
            "- scrollUntilVisible:\n    element: 'Add'\n    direction: DOWN\n- scrollUntilVisible:\n    element: 'Add'\n    direction: DOWN\n    centerElement: true\n- tapOn: 'Add'\n",
        );

        expect(refusedPairs(scrollTapPairsIn('a.yaml', run))).toEqual([]);
    });

    it('ignores a pair that is only in a comment', () => {
        const commented = flow("# - scrollUntilVisible:\n#     element: 'Save'\n# - tapOn: 'Save'\n- tapOn: 'Other'\n");

        expect(scrollTapPairsIn('a.yaml', commented)).toEqual([]);
    });

    it('ignores a scroll followed by a tap on a different element, or by something else', () => {
        expect(scrollTapPairsIn('a.yaml', flow(PAIR.replace("- tapOn: 'Save'", "- tapOn: 'Cancel'")))).toEqual([]);
        expect(scrollTapPairsIn('a.yaml', flow(PAIR.replace("- tapOn: 'Save'", "- assertVisible: 'Save'")))).toEqual(
            [],
        );
    });

    it('accepts a centred pair', () => {
        const centred = PAIR.replace('direction: DOWN', 'direction: DOWN\n    centerElement: true');

        expect(refusedPairs(scrollTapPairsIn('a.yaml', flow(centred)))).toEqual([]);
    });

    it('does not accept centerElement: false as centred', () => {
        const off = PAIR.replace('direction: DOWN', 'direction: DOWN\n    centerElement: false');

        expect(refusedPairs(scrollTapPairsIn('a.yaml', flow(off)))).toHaveLength(1);
    });

    it('exempts horizontal rails, in either direction', () => {
        for (const direction of ['LEFT', 'RIGHT']) {
            expect(refusedPairs(scrollTapPairsIn('a.yaml', flow(PAIR.replace('DOWN', direction))))).toEqual([]);
        }
    });

    it('exempts the shared step’s own file', () => {
        expect(refusedPairs(scrollTapPairsIn(`x/${SHARED_STEP}`, flow(PAIR)))).toEqual([]);
    });

    it('finds a call written beside the step, by its bare file name, and ignores a look-alike name', () => {
        const call = (file: string): string =>
            flow(`- runFlow:\n    file: ${file}\n    env:\n      TARGET: 'Save'\n      DIRECTION: UP\n`);

        expect(stepCallsIn('a.yaml', call('scrollIntoTapView.yaml'))).toHaveLength(1);
        expect(stepCallsIn('a.yaml', call('../recipes/common/scrollIntoTapView.yaml'))).toHaveLength(1);
        expect(stepCallsIn('a.yaml', call('notscrollIntoTapView.yaml'))).toEqual([]);
    });

    it('refuses a scroll with no settle after it, and one whose settle comes after another command', () => {
        const scroll = "- scrollUntilVisible:\n    element: 'Save'\n    direction: DOWN\n";

        expect(unsettledScrolls(AT, flow(scroll))).toHaveLength(1);
        expect(
            unsettledScrolls(AT, flow(`${scroll}- tapOn: 'Save'\n- runFlow: common/${SETTLE_STEP_NAME}\n`)),
        ).toHaveLength(1);
    });

    it('accepts a run of scrolls settled once after the last, by either call form and any path', () => {
        const scroll = "- scrollUntilVisible:\n    element: 'Save'\n    direction: DOWN\n";

        expect(
            unsettledScrolls(AT, flow(`${scroll}${scroll}- runFlow: ../recipes/common/${SETTLE_STEP_NAME}\n`)),
        ).toEqual([]);
        expect(unsettledScrolls(AT, flow(`${scroll}- runFlow:\n    file: common/${SETTLE_STEP_NAME}\n`))).toEqual([]);
    });

    it('refuses an inline waitForAnimationToEnd and a call to another step in place of the settle', () => {
        const scroll = "- scrollUntilVisible:\n    element: 'Save'\n    direction: DOWN\n";

        expect(unsettledScrolls(AT, flow(`${scroll}- waitForAnimationToEnd:\n    timeout: 2000\n`))).toHaveLength(1);
        expect(unsettledScrolls(AT, flow(`${scroll}- runFlow: common/notSettleAfterScroll.yaml\n`))).toHaveLength(1);
    });

    it('refuses a call that resolves to a different file with the settle step’s name', () => {
        const scroll = "- scrollUntilVisible:\n    element: 'Save'\n    direction: DOWN\n";

        expect(unsettledScrolls(AT, flow(`${scroll}- runFlow: other/${SETTLE_STEP_NAME}\n`))).toHaveLength(1);
        expect(unsettledScrolls(AT, flow(`${scroll}- runFlow: ${SETTLE_STEP_NAME}\n`))).toHaveLength(1);
    });

    it('refuses a call to the settle step that carries a condition, which could skip the settle', () => {
        const scroll = "- scrollUntilVisible:\n    element: 'Save'\n    direction: DOWN\n";
        const guarded = `${scroll}- runFlow:\n    file: common/${SETTLE_STEP_NAME}\n    when:\n      platform: iOS\n`;

        expect(unsettledScrolls(AT, flow(guarded))).toHaveLength(1);
    });

    it('refuses a settle call at the start of a flow, after a tap, and twice in a row', () => {
        const call = `- runFlow: common/${SETTLE_STEP_NAME}\n`;
        const scroll = "- scrollUntilVisible:\n    element: 'Save'\n    direction: DOWN\n";

        expect(strayCalls(AT, flow(call))).toHaveLength(1);
        expect(strayCalls(AT, flow(`- tapOn: 'Save'\n${call}`))).toHaveLength(1);
        expect(strayCalls(AT, flow(`${scroll}${call}${call}`))).toHaveLength(1);
    });

    it.each(["- assertVisible: 'Save'\n", "- inputText: 'milk'\n", '- back\n'])(
        'refuses a settle call straight after a command that is neither a tap nor a scroll gesture: %s',
        (command) => {
            expect(strayCalls(AT, flow(`${command}- runFlow: common/${SETTLE_STEP_NAME}\n`))).toHaveLength(1);
        },
    );

    it('judges a call built from SETTLE_STEP itself, so a renamed step cannot leave the rule matching nothing', () => {
        const call = `- runFlow: ${posix.relative(posix.dirname(AT), SETTLE_STEP)}\n`;

        expect(strayCalls(AT, flow(`- tapOn: 'Save'\n${call}`))).toHaveLength(1);
    });

    it('accepts a settle call straight after a swipe, which is a scroll, and leaves a swipe without one alone', () => {
        const swipe = '- swipe:\n    direction: UP\n';

        expect(strayCalls(AT, flow(`${swipe}- runFlow: common/${SETTLE_STEP_NAME}\n`))).toEqual([]);
        expect(strayCalls(AT, flow(swipe))).toEqual([]);
        expect(unsettledScrolls(AT, flow(swipe))).toEqual([]);
    });

    it('refuses a conditional settle call that does not follow a scroll, and accepts one that does', () => {
        const scroll = "- scrollUntilVisible:\n    element: 'Save'\n    direction: DOWN\n";

        const conditional = `- runFlow:\n    file: common/${SETTLE_STEP_NAME}\n    when:\n      platform: iOS\n`;

        expect(strayCalls(AT, flow(`- tapOn: 'Save'\n${conditional}`))).toHaveLength(1);
        expect(strayCalls(AT, flow(`${scroll}- runFlow: common/${SETTLE_STEP_NAME}\n`))).toEqual([]);
    });

    it('finds an unsettled scroll inside onFlowStart', () => {
        const hook = "appId: x\nonFlowStart:\n  - scrollUntilVisible:\n      element: 'Save'\n---\n- tapOn: 'Save'\n";

        expect(unsettledScrolls(AT, hook)).toHaveLength(1);
    });

    it('finds an unsettled scroll nested inside runFlow commands', () => {
        const nested = flow(
            "- runFlow:\n    commands:\n      - scrollUntilVisible:\n          element: 'Save'\n" +
                "      - tapOn: 'Save'\n",
        );

        expect(unsettledScrolls(AT, nested)).toHaveLength(1);
    });

    it('fails, rather than skips, a flow that does not parse', () => {
        expect(() => scrollTapPairsIn('broken.yaml', flow("- tapOn: 'Save\n- tapOn: [\n"))).toThrow(
            /broken.yaml does not parse/,
        );
    });

    it('finds shared-step calls and refuses one with no TARGET or a bad DIRECTION', () => {
        const call = (env: string): string => flow(`- runFlow:\n    file: ../${SHARED_STEP}\n    env:\n${env}`);
        const good = stepCallsIn('a.yaml', call("      TARGET: 'Save'\n      DIRECTION: UP\n"));
        const bad = stepCallsIn('a.yaml', call("      TARGET: 'Save'\n      DIRECTION: LEFT\n"));
        const none = stepCallsIn('a.yaml', call('      DIRECTION: UP\n'));

        expect(good).toHaveLength(1);
        expect(malformedCalls(good)).toEqual([]);
        expect(malformedCalls(bad)).toHaveLength(1);
        expect(malformedCalls(none)).toHaveLength(1);
    });
});

describe('every scroll-then-tap in the Maestro suite is centred', () => {
    const flows = committedFlowFiles().map((file) => ({ file, source: readFileSync(join(REPO_ROOT, file), 'utf8') }));
    const pairs = flows.flatMap(({ file, source }) => scrollTapPairsIn(file, source));
    const calls = flows.flatMap(({ file, source }) => stepCallsIn(file, source));

    it('parses every flow and finds the shared step', () => {
        expect(flows.length).toBeGreaterThan(20);
        expect(flows.some(({ file }) => isSharedStep(file))).toBe(true);
    });

    it('leaves no bare scroll-then-tap on the same element', () => {
        expect(refusedPairs(pairs)).toEqual([]);
    });

    it('still calls the shared step at least as often as the suite needed it (non-vacuity)', () => {
        expect(calls.length).toBeGreaterThanOrEqual(MIN_SHARED_STEP_CALLS);
    });

    it('calls the shared step with a TARGET and an UP or DOWN DIRECTION', () => {
        expect(malformedCalls(calls)).toEqual([]);
    });

    it('keeps every allowlist entry live, so the allowlist cannot grow stale', () => {
        const live = (entry: (typeof BARE_ALLOWED)[number]): boolean =>
            pairs.some((pair) => pair.file === entry.file && pair.text === entry.text && !pair.centered);

        expect(BARE_ALLOWED.filter((entry) => !live(entry)).map(({ file, text }) => `${file}: ${text}`)).toEqual([]);
        expect(BARE_ALLOWED.filter(({ reason }) => reason.trim() === '')).toEqual([]);
    });
});

describe('every scroll in the Maestro suite settles before the next command', () => {
    it('calls the settle step only straight after a scrollUntilVisible or a swipe', () => {
        const refused = committedFlowFiles().flatMap((file) =>
            strayCalls(file, readFileSync(join(REPO_ROOT, file), 'utf8')),
        );

        expect(refused).toEqual([]);
    });

    it('leaves no scrollUntilVisible without a call to the settle step straight after it', () => {
        const refused = committedFlowFiles().flatMap((file) =>
            unsettledScrolls(file, readFileSync(join(REPO_ROOT, file), 'utf8')),
        );

        expect(refused).toEqual([]);
    });
});

/**
 * The shared step scrolls ONLY when its target is not on screen yet. A target that arrives from off screen comes in at
 * the edge it was scrolled toward, so the centring pass (in the same direction) moves it toward the middle. A target
 * already on screen may sit on the FAR side of the middle, and the same pass then pushes it away: on iOS, with the
 * add-ingredient field still focused, it pushed the row under the keyboard, and the tap typed a letter instead
 * (full local iOS shard 1, 2026-10-18: ingredientGroups typed "P", ingredientRowEditor typed "F"). Leaving an
 * on-screen target where it is is what the bare `scrollUntilVisible` did, which passed there.
 */
describe('the shared step leaves an on-screen target where it is', () => {
    const source = readFileSync(join(REPO_ROOT, SHARED_STEP_FILE), 'utf8');
    const steps = parseAllDocuments(source).at(-1)?.toJS() as unknown;
    const blocks = (Array.isArray(steps) ? steps : []).flatMap((step: unknown) => {
        const run = isRecord(step) ? step['runFlow'] : undefined;

        return isRecord(run) && Array.isArray(run['commands']) ? [run] : [];
    });

    const scrollBlocks = blocks.filter((block) => JSON.stringify(block['commands']).includes('scrollUntilVisible'));

    it('has one scroll block per direction', () => {
        expect(scrollBlocks).toHaveLength(2);
    });

    it('gates every scroll block on the target NOT being visible yet', () => {
        const ungated = scrollBlocks.filter((block) => {
            const when = isRecord(block['when']) ? block['when'] : {};
            const notVisible = when['notVisible'];
            const target = isRecord(notVisible) ? notVisible['text'] : notVisible;

            return target !== '${TARGET}';
        });

        expect(ungated).toEqual([]);
    });
});

/**
 * Every swipe in the shared step, in any block, not followed straight away by a call to the settle step. Pure.
 *
 * Main's repo-wide rule leaves swipes alone, so the shared step's own swipes (the default lift, the tall lift and the
 * pinned-header swipe) are checked here, each one: a tap after an unsettled swipe is spent stopping it (the #640 step-4
 * finding).
 *
 * @param file - The step's path, for the report and for resolving the settle call.
 * @param source - The step's YAML.
 * @returns One message per unsettled swipe.
 */
export function unsettledSwipes(file: string, source: string): readonly string[] {
    return parseFlow(file, source).flatMap((document) =>
        [...commandLists(document)].flatMap((commands) =>
            commands.flatMap((command, index): string[] =>
                isRecord(command) && isRecord(command['swipe']) && !callsSettleStep(file, commands[index + 1])
                    ? [
                          `${file}: a swipe (${JSON.stringify(command['swipe']['start'])}) is not followed by the settle step`,
                      ]
                    : [],
            ),
        ),
    );
}

describe('every swipe in the shared step settles before the next command', () => {
    const source = readFileSync(join(REPO_ROOT, SHARED_STEP_FILE), 'utf8');

    /** The step's source with the settle call that follows the swipe from `start` to `end` removed. */
    const withoutSettleAfter = (start: string, end: string): string => {
        const lines = source.split('\n');
        const swipeAt = lines.findIndex(
            (line, at) => line.includes(`start: ${start}`) && (lines[at + 1] ?? '').includes(`end: ${end}`),
        );
        const settleAt = lines.findIndex((line, at) => at > swipeAt && line.includes('settleAfterScroll.yaml'));

        return swipeAt === -1 || settleAt === -1 ? source : lines.filter((_, at) => at !== settleAt).join('\n');
    };

    it('holds on the real step, in all three blocks', () => {
        expect(source.match(/- swipe:/gu)).toHaveLength(3);
        expect(unsettledSwipes(SHARED_STEP_FILE, source)).toEqual([]);
    });

    it.each([
        ['the default lift', '50%, 70%', '50%, 60%'],
        ['the tall lift', '50%, 70%', '50%, 52%'],
        ['the pinned-header swipe', '50%, 40%', '50%, 60%'],
    ])('refuses the step with the settle removed after %s', (_name, start, end) => {
        const mutant = withoutSettleAfter(start, end);

        expect(mutant).not.toBe(source);
        expect(unsettledSwipes(SHARED_STEP_FILE, mutant)).toHaveLength(1);
    });
});

/**
 * Scrolling DOWN also lifts the target clear of the tab bar. XCUITest counts an element visible while the tab bar covers
 * it, and Maestro's `above` compares a target's TOP edge, so no `above` anchor can say "its bottom is inside the bar"
 * (device check at 1cc473ed3, QA Private at the cap: the button at [16,752][232,808] against a bar at [0,774][402,874],
 * 752 < 774). `centerElement` cannot help either: the target is already on screen, so the scroll block never runs. So,
 * whenever the tab bar is on screen, one fixed short swipe up follows a downward step and the target must still be
 * visible after it. At a page end the swipe moves nothing. No tab bar (the editor, a keyboard) means no swipe.
 */
describe('the shared step lifts the target clear of the tab bar', () => {
    const source = readFileSync(join(REPO_ROOT, SHARED_STEP_FILE), 'utf8');
    const steps = parseAllDocuments(source).at(-1)?.toJS() as unknown;
    const clearance = (Array.isArray(steps) ? steps : []).flatMap((step: unknown) => {
        const run = isRecord(step) ? step['runFlow'] : undefined;

        const when = isRecord(run) ? run['when'] : undefined;
        const visible = isRecord(when) ? when['visible'] : undefined;

        return isRecord(run) && isRecord(visible) && visible['id'] === 'appTabBar' ? [run] : [];
    });

    /** The tab-bar block for a mode: the default (no `TALL_LIFT` passed) or the tall one (a caller passed it). */
    const blockFor = (mode: 'default' | 'tall') =>
        clearance.filter((block) =>
            JSON.stringify(block['when']).includes(
                mode === 'default' ? "typeof TALL_LIFT === 'undefined'" : "typeof TALL_LIFT !== 'undefined'",
            ),
        );

    it('has one swipe block per mode, each for a downward step with the tab bar on screen', () => {
        expect(clearance).toHaveLength(2);
        expect(blockFor('default')).toHaveLength(1);
        expect(blockFor('tall')).toHaveLength(1);

        for (const block of clearance) {
            expect(block['when']).toMatchObject({ visible: { id: 'appTabBar' } });
            expect(JSON.stringify(block['when'])).toContain("DIRECTION != 'UP'");
        }
    });

    /**
     * Which blocks open for a call, as a truth table over the two gates. `passed` is whether the caller passed
     * `TALL_LIFT` at all: Maestro's `typeof` sees a variable that is defined even when its value is false.
     */
    const opened = (direction: 'UP' | 'DOWN', passed: boolean): string[] =>
        (['default', 'tall'] as const).filter((mode) => {
            const when = blockFor(mode)[0]?.['when'];
            const gate = isRecord(when) && typeof when['true'] === 'string' ? when['true'] : '';
            const parsed = /^\$\{DIRECTION != 'UP' && typeof TALL_LIFT (===|!==) 'undefined'\}$/u.exec(gate);

            return parsed !== null && direction !== 'UP' && (parsed[1] === '===' ? !passed : passed);
        });

    it('opens exactly one block for a downward call and none for an upward one, by whether TALL_LIFT is passed', () => {
        expect(opened('DOWN', false)).toEqual(['default']);
        expect(opened('DOWN', true)).toEqual(['tall']);
        expect(opened('UP', false)).toEqual([]);
        expect(opened('UP', true)).toEqual([]);
    });

    it('swipes once in each block, never in a loop, and asserts the target is still visible afterwards', () => {
        for (const block of clearance) {
            const commands = JSON.stringify(block['commands']);

            expect(commands).not.toContain('repeat');
            expect(commands.match(/"swipe"/gu)).toHaveLength(1);
            expect(commands).toContain('assertVisible');
            expect(commands).toContain('${TARGET}');
        }
    });

    it('settles straight after the swipe, so the tap that follows is not spent stopping it', () => {
        const commands = clearance[0]?.['commands'];
        const swipeAt = Array.isArray(commands) ? commands.findIndex((c) => isRecord(c) && 'swipe' in c) : -1;
        const next: unknown = Array.isArray(commands) ? commands[swipeAt + 1] : undefined;

        expect(swipeAt).toBeGreaterThanOrEqual(0);
        expect(callsSettleStep(SHARED_STEP_FILE, next)).toBe(true);
    });

    it('anchors nothing to a position, which a top-edge comparison cannot read', () => {
        for (const block of clearance) {
            expect(JSON.stringify(block)).not.toContain('above');
        }
    });

    /**
     * The size of the lift, in two modes. The step cannot see where its target sits, so a lift that is too large pushes
     * a target that is already high on the page into the status bar (Home's "See all recipes", iOS default text, run of
     * 2026-12-13: the 18% lift put it at [329,30][386,78] and the tap missed). So the DEFAULT is main's 10% lift, which
     * the 85 callers were proven with, and a caller that knows its own geometry asks for more by passing `TALL_LIFT`.
     * The two modes are two literal blocks, because Maestro reads a swipe's points before it evaluates any `${}` (a
     * templated end fails to parse: Android accountErasure, run of 2026-12-13). On the iOS lane device (402 x 874 pt)
     * the 10% lift (87 pt, which moved the row 76 pt) left accountErasure's "Erase my data" row 46 pt under the bar
     * (run of 2026-12-11), so that caller needs at least 122 pt of move plus a margin: a swipe of at least 18% of the
     * screen height. Both lifts go up (the start lies below the end), and both ends lie below the pinned header band
     * (above 20%) and above the bottom edge (under 95%).
     */
    const liftOf = (mode: 'default' | 'tall') => {
        const raw: unknown = blockFor(mode)[0]?.['commands'];
        const commands: readonly unknown[] = Array.isArray(raw) ? raw : [];
        const swipe = commands.find((command) => isRecord(command) && 'swipe' in command);

        return swipeYs(isRecord(swipe) ? swipe['swipe'] : undefined);
    };

    it('lifts by exactly 10% of the screen height by default, upward, inside the screen', () => {
        const lift = liftOf('default');

        expect(lift).toBeDefined();
        expect((lift?.start ?? 0) - (lift?.end ?? 0)).toBe(MAIN_LIFT_PERCENT);
        expect(lift?.end ?? 0).toBeGreaterThan(20);
        expect(lift?.start ?? 100).toBeLessThan(95);
    });

    it('lifts by at least 18% of the screen height in the tall block, upward, inside the screen', () => {
        const lift = liftOf('tall');

        expect(lift).toBeDefined();
        expect((lift?.start ?? 0) - (lift?.end ?? 0)).toBeGreaterThanOrEqual(18);
        expect(lift?.end ?? 0).toBeGreaterThan(20);
        expect(lift?.start ?? 100).toBeLessThan(95);
    });

    it('is asked for the tall lift only by the flows on the allow list', () => {
        const callers = readdirSync(join(REPO_ROOT, FLOW_ROOT), { recursive: true, encoding: 'utf8' })
            .filter((file) => file.endsWith('.yaml') && !file.endsWith(SHARED_STEP))
            .filter((file) => readFileSync(join(REPO_ROOT, FLOW_ROOT, file), 'utf8').includes('TALL_LIFT'));

        expect(callers).toEqual([...TALL_LIFT_CALLERS]);
    });
});

/**
 * The shared step also clears the editor's PINNED HEADER. iOS counts a target covered by the header as visible, and
 * Android clips its bounds to the scroller, so a target can be "on screen" and under the header. The editor's scroller
 * carries the testID `pinnedHeaderScroller`; a screen opts in by carrying it, and the step never needs to change for
 * another screen. The LAST block of the step runs when the scroller is on screen and the target's top is NOT below the
 * scroller's top. It makes one swipe with the finger moving DOWN (which moves the content down, away from the header),
 * then asserts the target is below the scroller, with a label that names the target and the scroller, so a failure
 * says what happened. It has no direction gate and no "target not visible" gate: a target that is already on screen but
 * covered is the case it exists for.
 *
 * Each rule is a pure function over the step's source, so the rules are proven on a good fixture and on one mutant per
 * rule, and then applied to the real step.
 */
const HEADER_ID = 'pinnedHeaderScroller';

type Direction = 'UP' | 'DOWN';

const topLevelBlocks = (source: string): ReadonlyArray<Record<string, unknown>> => {
    const steps = parseAllDocuments(source).at(-1)?.toJS() as unknown;

    return (Array.isArray(steps) ? steps : []).flatMap((step: unknown) => {
        const run = isRecord(step) ? step['runFlow'] : undefined;

        return isRecord(run) ? [run] : [];
    });
};

/**
 * Whether a block's `when` lets the block run for a direction. Reads `${DIRECTION == 'X'}` and `${DIRECTION !=
 * 'X'}`. Pure.
 */
function gateOpens(when: Record<string, unknown>, direction: Direction): boolean {
    const gate = when['true'];

    if (typeof gate !== 'string') {
        return true;
    }

    const parsed = /DIRECTION\s*(==|!=)\s*'(UP|DOWN)'/u.exec(gate);

    if (parsed === null) {
        return false;
    }

    return (parsed[1] === '==') === (parsed[2] === direction);
}

/** The `y` percentages of a swipe's start and end, or undefined when it is not written as percentages. Pure. */
function swipeYs(swipe: unknown): { readonly start: number; readonly end: number } | undefined {
    const read = (point: unknown): number | undefined => {
        const parsed = typeof point === 'string' ? /^\s*\d+%\s*,\s*(\d+)%\s*$/u.exec(point) : null;

        return parsed?.[1] === undefined ? undefined : Number(parsed[1]);
    };

    const start = isRecord(swipe) ? read(swipe['start']) : undefined;
    const end = isRecord(swipe) ? read(swipe['end']) : undefined;

    return start === undefined || end === undefined ? undefined : { start, end };
}

/** Every rule name. A step with no header block breaks all of them, so no row can pass on an absent block. */
const ALL_HEADER_RULES = [
    'one-header-block',
    'header-block-last',
    'when-visible-scroller',
    'when-not-below-scroller',
    'closed-for-UP',
    'closed-for-DOWN',
    'not-inside-a-target-branch',
    'one-swipe',
    'swipe-moves-down',
    'final-assert-names-target-and-scroller',
] as const;

/** What the header rules read from the step's one pinned-header block. */
interface HeaderView {
    readonly blocks: readonly Record<string, unknown>[];
    readonly block: Record<string, unknown>;
    readonly when: Record<string, unknown>;
    readonly visible: Record<string, unknown>;
    readonly notVisible: Record<string, unknown>;
    readonly below: Record<string, unknown>;
    readonly commands: readonly unknown[];
    readonly swipes: readonly unknown[];
    readonly ys: { readonly start: number; readonly end: number } | undefined;
    readonly assertion: Record<string, unknown> | undefined;
    readonly assertionBelow: Record<string, unknown>;
    readonly label: string;
}

/** A record's property as a record, or an empty one. Pure. */
const recordAt = (parent: Record<string, unknown> | undefined, key: string): Record<string, unknown> => {
    const value = parent?.[key];

    return isRecord(value) ? value : {};
};

/** The view of one header block. Pure. */
function headerViewOf(blocks: readonly Record<string, unknown>[], block: Record<string, unknown>): HeaderView {
    const when = recordAt(block, 'when');
    const notVisible = recordAt(when, 'notVisible');
    const rawCommands = block['commands'];
    const commands: readonly unknown[] = Array.isArray(rawCommands) ? rawCommands : [];
    const swipes = commands.filter((command) => isRecord(command) && 'swipe' in command);
    const firstSwipe = swipes[0];
    const last = commands.at(-1);
    const assertion = isRecord(last) && isRecord(last['assertVisible']) ? last['assertVisible'] : undefined;
    const label = assertion?.['label'];

    return {
        blocks,
        block,
        when,
        visible: recordAt(when, 'visible'),
        notVisible,
        below: recordAt(notVisible, 'below'),
        commands,
        swipes,
        ys: swipeYs(isRecord(firstSwipe) ? firstSwipe['swipe'] : undefined),
        assertion,
        assertionBelow: recordAt(assertion, 'below'),
        label: typeof label === 'string' ? label : '',
    };
}

/** Whether another block, gated on the target not being visible, itself holds the header id: a nested header block. */
const isNestedInTargetBranch = (view: HeaderView): boolean =>
    view.blocks.some((other) => {
        const gated = recordAt(recordAt(other, 'when'), 'notVisible');

        return (
            other !== view.block &&
            typeof gated['text'] === 'string' &&
            gated['below'] === undefined &&
            JSON.stringify(other['commands']).includes(HEADER_ID)
        );
    });

/** Whether the final assert names both the target and the scroller, and says so in its label. Pure. */
const finalAssertNamesBoth = (view: HeaderView): boolean =>
    view.assertion !== undefined &&
    view.assertion['optional'] !== true &&
    view.assertion['text'] === '${TARGET}' &&
    view.assertionBelow['id'] === HEADER_ID &&
    view.label.includes('${TARGET}') &&
    view.label.includes(HEADER_ID);

/** Each header rule, with whether the view BREAKS it. Order is the order problems are reported in. */
const HEADER_RULE_BREAKS: ReadonlyArray<readonly [string, (view: HeaderView) => boolean]> = [
    ['header-block-last', (view) => view.blocks.at(-1) !== view.block],
    ['when-visible-scroller', (view) => view.visible['id'] !== HEADER_ID],
    ['when-not-below-scroller', (view) => view.notVisible['text'] !== '${TARGET}' || view.below['id'] !== HEADER_ID],
    ['closed-for-UP', (view) => !gateOpens(view.when, 'UP')],
    ['closed-for-DOWN', (view) => !gateOpens(view.when, 'DOWN')],
    [
        'not-inside-a-target-branch',
        (view) =>
            isNestedInTargetBranch(view) ||
            JSON.stringify(view.commands.filter((c) => isRecord(c) && 'runFlow' in c)).includes(HEADER_ID),
    ],
    ['one-swipe', (view) => view.swipes.length !== 1],
    ['swipe-moves-down', (view) => view.swipes.length === 1 && (view.ys === undefined || view.ys.end <= view.ys.start)],
    ['final-assert-names-target-and-scroller', (view) => !finalAssertNamesBoth(view)],
];

/** The rule names the step breaks for the pinned header, empty when it holds them all. Pure. */
function headerProblems(source: string): readonly string[] {
    const blocks = topLevelBlocks(source);
    const header = blocks.filter((candidate) => JSON.stringify(candidate['when'] ?? {}).includes(HEADER_ID));
    const block = header.at(0);

    if (header.length !== 1 || block === undefined) {
        return ALL_HEADER_RULES;
    }

    const view = headerViewOf(blocks, block);

    return HEADER_RULE_BREAKS.filter(([, breaks]) => breaks(view)).map(([rule]) => rule);
}

/** Every `id:` selector the step uses, in any command. Pure. */
function selectedIds(source: string): readonly string[] {
    const ids: string[] = [];

    const walk = (value: unknown): void => {
        if (Array.isArray(value)) {
            value.forEach(walk);
        } else if (isRecord(value)) {
            for (const [key, item] of Object.entries(value)) {
                if (key === 'id' && typeof item === 'string') {
                    ids.push(item);
                }

                walk(item);
            }
        }
    };

    walk(parseAllDocuments(source).at(-1)?.toJS());

    return [...new Set(ids)];
}

/** Git by absolute path, so a writable directory on PATH cannot stand in for it (Linux and macOS both ship it here). */
const GIT = '/usr/bin/git';

/**
 * Whether app source (not a test) declares a testID, as `testID="id"`. Reads the index, so an untracked file cannot
 * satisfy it.
 */
function declaredInAppSource(id: string): boolean {
    const found = spawnSync(GIT, ['grep', '-l', '-F', `testID="${id}"`, '--', 'packages/apps/commise'], {
        cwd: REPO_ROOT,
        encoding: 'utf8',
    });

    return found.stdout.split('\n').some((path) => path !== '' && !/__tests__|\.test\./u.test(path));
}

const GOOD_STEP = `appId: x
---
- runFlow:
      when:
          true: \${DIRECTION == 'UP'}
          notVisible:
              text: \${TARGET}
      commands:
          - scrollUntilVisible:
                element:
                    text: \${TARGET}
                direction: UP
- runFlow:
      when:
          visible:
              id: pinnedHeaderScroller
          notVisible:
              text: \${TARGET}
              below:
                  id: pinnedHeaderScroller
      commands:
          - swipe:
                start: 50%, 30%
                end: 50%, 45%
                duration: 500
          - assertVisible:
                label: 'scrollIntoTapView: \${TARGET} is under the pinned header (pinnedHeaderScroller)'
                text: \${TARGET}
                below:
                    id: pinnedHeaderScroller
`;

/** The good step with one text replaced; fails if the text is not there, so a mutant cannot be a no-op. Pure. */
function mutate(from: string, to: string): string {
    if (!GOOD_STEP.includes(from)) {
        throw new Error(`the good step has no "${from}" to mutate`);
    }

    return GOOD_STEP.replace(from, to);
}

describe('the pinned-header rules, on a good step and on one mutant per rule', () => {
    const MUTANTS: ReadonlyArray<readonly [string, string, string]> = [
        [
            'the `below` relation removed',
            mutate(
                '              below:\n                  id: pinnedHeaderScroller\n      commands',
                '      commands',
            ),
            'when-not-below-scroller',
        ],
        [
            'the scroller condition removed',
            mutate('          visible:\n              id: pinnedHeaderScroller\n', ''),
            'when-visible-scroller',
        ],
        [
            'gated to a DOWN step only',
            mutate(
                '          visible:\n              id: pinnedHeaderScroller\n',
                "          true: ${DIRECTION != 'UP'}\n          visible:\n              id: pinnedHeaderScroller\n",
            ),
            'closed-for-UP',
        ],
        [
            'gated to an UP step only',
            mutate(
                '          visible:\n              id: pinnedHeaderScroller\n',
                "          true: ${DIRECTION == 'UP'}\n          visible:\n              id: pinnedHeaderScroller\n",
            ),
            'closed-for-DOWN',
        ],
        [
            'the swipe direction flipped',
            mutate('start: 50%, 30%\n                end: 50%, 45%', 'start: 50%, 45%\n                end: 50%, 30%'),
            'swipe-moves-down',
        ],
        [
            'a second swipe added',
            mutate(
                '          - assertVisible:\n                label',
                '          - swipe:\n                start: 50%, 30%\n                end: 50%, 45%\n          - assertVisible:\n                label',
            ),
            'one-swipe',
        ],
        [
            'the final assert optional',
            mutate(
                '                text: ${TARGET}\n                below',
                '                optional: true\n                text: ${TARGET}\n                below',
            ),
            'final-assert-names-target-and-scroller',
        ],
        [
            'the final assert label dropped',
            mutate(
                "                label: 'scrollIntoTapView: ${TARGET} is under the pinned header (pinnedHeaderScroller)'\n",
                '',
            ),
            'final-assert-names-target-and-scroller',
        ],
        [
            'another runFlow block after the header block',
            `${GOOD_STEP}- runFlow:\n      when:\n          visible:\n              id: other\n      commands:\n          - tapOn: x\n`,
            'header-block-last',
        ],
        [
            'the notVisible text another target',
            mutate(
                '          notVisible:\n              text: ${TARGET}\n              below',
                '          notVisible:\n              text: ${OTHER}\n              below',
            ),
            'when-not-below-scroller',
        ],
        [
            'a gate the rule cannot read, as closed for DOWN',
            mutate(
                '          visible:\n              id: pinnedHeaderScroller\n',
                "          true: ${DIRECTION != 'DOWN'}\n          visible:\n              id: pinnedHeaderScroller\n",
            ),
            'closed-for-DOWN',
        ],
        [
            'a nested runFlow on the scroller inside the block, before the swipe',
            mutate(
                '      commands:\n          - swipe:',
                '      commands:\n          - runFlow:\n                when:\n                    visible:\n                        id: pinnedHeaderScroller\n                commands:\n                    - tapOn: x\n          - swipe:',
            ),
            'not-inside-a-target-branch',
        ],
        ['a level swipe', mutate('end: 50%, 45%', 'end: 50%, 30%'), 'swipe-moves-down'],
        [
            'the swipe written as a direction',
            mutate('start: 50%, 30%\n                end: 50%, 45%', 'direction: DOWN'),
            'swipe-moves-down',
        ],
        ['only the swipe start in points', mutate('end: 50%, 45%', 'end: 200, 300'), 'swipe-moves-down'],
        ['only the swipe end in points', mutate('start: 50%, 30%', 'start: 100, 200'), 'swipe-moves-down'],
        [
            'the final assert removed',
            GOOD_STEP.slice(0, GOOD_STEP.indexOf('          - assertVisible:')),
            'final-assert-names-target-and-scroller',
        ],
        [
            'the final assert on another target',
            mutate(
                '                text: ${TARGET}\n                below',
                '                text: ${OTHER}\n                below',
            ),
            'final-assert-names-target-and-scroller',
        ],
        [
            'the final assert below another id',
            mutate(
                '                below:\n                    id: pinnedHeaderScroller\n',
                '                below:\n                    id: otherScroller\n',
            ),
            'final-assert-names-target-and-scroller',
        ],
        [
            'the final assert label without the target',
            mutate(
                "label: 'scrollIntoTapView: ${TARGET} is under the pinned header (pinnedHeaderScroller)'",
                "label: 'under the pinned header (pinnedHeaderScroller)'",
            ),
            'final-assert-names-target-and-scroller',
        ],
    ];

    it('accepts the good step', () => {
        expect(headerProblems(GOOD_STEP)).toEqual([]);
    });

    it.each(MUTANTS)('refuses %s', (_name, mutant, rule) => {
        expect(headerProblems(mutant)).toEqual([rule]);
    });

    it('refuses a header block written twice, with every rule', () => {
        const block = GOOD_STEP.slice(GOOD_STEP.indexOf('- runFlow:\n      when:\n          visible'));

        expect(headerProblems(GOOD_STEP + block)).toEqual(ALL_HEADER_RULES);
    });

    it('refuses a gate the rule cannot read, as closed for both directions', () => {
        const unreadable = mutate(
            '          visible:\n              id: pinnedHeaderScroller\n',
            '          true: ${SOMETHING}\n          visible:\n              id: pinnedHeaderScroller\n',
        );

        expect(headerProblems(unreadable)).toEqual(['closed-for-UP', 'closed-for-DOWN']);
    });

    it('refuses a header block nested in a "target not visible" branch', () => {
        const nested = GOOD_STEP.replace(
            '- runFlow:\n      when:\n          visible:',
            '- runFlow:\n      when:\n          notVisible:\n              text: ${TARGET}\n      commands:\n          - runFlow:\n                when:\n                    visible:\n                        id: pinnedHeaderScroller\n                commands:\n                    - tapOn: x\n- runFlow:\n      when:\n          visible:',
        );

        expect(headerProblems(nested)).toEqual(['not-inside-a-target-branch']);
    });

    it('refuses a step with no header block, which is the step on main', () => {
        expect(
            headerProblems(GOOD_STEP.slice(0, GOOD_STEP.indexOf('- runFlow:\n      when:\n          visible'))),
        ).toEqual(ALL_HEADER_RULES);
    });

    it('refuses an id that no app source declares', () => {
        expect(selectedIds(GOOD_STEP)).toEqual(['pinnedHeaderScroller']);
        expect(selectedIds(mutate('id: pinnedHeaderScroller\n      commands', 'id: ghost\n      commands'))).toContain(
            'ghost',
        );
        expect(declaredInAppSource('ghostScrollerIdNobodyDeclares')).toBe(false);
    });
});

describe('the shared step clears the editor’s pinned header', () => {
    const source = readFileSync(join(REPO_ROOT, FLOW_ROOT, 'recipes', SHARED_STEP), 'utf8');
    const problems = headerProblems(source);

    it.each([
        'one-header-block',
        'header-block-last',
        'when-visible-scroller',
        'when-not-below-scroller',
        'not-inside-a-target-branch',
        'one-swipe',
        'swipe-moves-down',
        'final-assert-names-target-and-scroller',
    ])('holds the rule %s', (rule) => {
        expect(problems).not.toContain(rule);
    });

    it('runs for an UP caller', () => {
        expect(problems).not.toContain('closed-for-UP');
    });

    it('runs for a DOWN caller', () => {
        expect(problems).not.toContain('closed-for-DOWN');
    });

    it('selects only ids that app source declares as a testID', () => {
        expect(selectedIds(source).filter((id) => !declaredInAppSource(id))).toEqual([]);
    });
});

/**
 * A scroll that must clear pinned chrome names that chrome in its own selector (AE3 and the erase dialog, iOS
 * 2026-12-13 and 2026-12-14). `scrollUntilVisible` stops when the element first counts as visible, and iOS counts one
 * drawn under the pinned footer as visible, so a bare scroll leaves the target under the chrome and the assert that
 * follows fails.
 * Maestro's `above` compares TOP edges, so a flow that asserts a target `above` a footer scrolls to an element whose
 * `above` names the same footer: the scroll then keeps going until that element clears it.
 *
 * Pure, over the flow source. A scroll run is the scrolls directly before an assert, and the last of them is the one
 * whose selector must carry the assert's `above`.
 */

/** The `above` of a selector, a text or an id, or undefined. Pure. */
const aboveOf = (selector: unknown): string | undefined => {
    const above = isRecord(selector) ? selector['above'] : undefined;
    const id = isRecord(above) ? above['id'] : undefined;

    return typeof id === 'string' ? id : textOf(above);
};

/** The steps that read the screen and change nothing, so a scroll before them still governs an assert after them. */
const READ_ONLY_STEPS = ['assertVisible', 'assertNotVisible', 'takeScreenshot', 'extendedWaitUntil'] as const;

/** Whether a step only reads the screen, or only waits (the settle step after a scroll). Pure. */
const isReadOnly = (file: string, step: unknown): boolean =>
    callsSettleStep(file, step) || (isRecord(step) && READ_ONLY_STEPS.some((name) => name in step));

/** Whether a step moves the scroller without being the scroll itself: a swipe or a gated `runFlow`. Pure. */
const movesScroller = (step: unknown): boolean =>
    isRecord(step) && ('swipe' in step || (isRecord(step['runFlow']) && 'when' in step['runFlow']));

/** The scroll that governs an assert, and whether a swipe or gated `runFlow` came between them. */
interface GoverningScroll {
    readonly scroll: Record<string, unknown>;
    readonly disturbed: boolean;
}

/**
 * The first `scrollUntilVisible` met walking back from the step at `index` over steps that only read the screen, a
 * swipe or a gated `runFlow`, or undefined when another step ends the walk first. Pure.
 */
function governingScrollOf(file: string, commands: readonly unknown[], index: number): GoverningScroll | undefined {
    let disturbed = false;

    for (let back = index - 1; back >= 0; back -= 1) {
        const step = commands[back];
        const scroll = isRecord(step) ? step['scrollUntilVisible'] : undefined;

        if (isRecord(scroll)) {
            return { scroll, disturbed };
        }

        if (movesScroller(step)) {
            disturbed = true;
        } else if (!isReadOnly(file, step)) {
            return undefined;
        }
    }

    return undefined;
}

/**
 * Every `assertVisible` that carries `above:` and whose governing scroll does not name the same element in its own
 * `above`. Pure.
 *
 * The governing scroll is the first `scrollUntilVisible` met walking back from the assert over steps that only read the
 * screen, a swipe or a gated `runFlow`. Any other step (a tap, typing, a key, an ungated `runFlow`) ends the walk with
 * no rule, because the screen is then driven by that step and not by a scroll. A swipe or a gated `runFlow` between the
 * scroll and the assert fails the rule: the scroll's stop point is no longer what the assert sees.
 *
 * @param file - The flow's path, for the report.
 * @param source - The flow's YAML.
 * @returns One message per assert whose scroll leaves the target free to stop under the chrome.
 */
export function unclearedScrolls(file: string, source: string): readonly string[] {
    return parseFlow(file, source).flatMap((document) =>
        [...commandLists(document)].flatMap((commands) =>
            commands.flatMap((command, index): string[] => {
                const assert = isRecord(command) ? command['assertVisible'] : undefined;
                const chrome = aboveOf(assert);
                const governing = chrome === undefined ? undefined : governingScrollOf(file, commands, index);
                const direction = governing?.scroll['direction'];
                // Chrome pinned below the scroller is met by a DOWN scroll. An UP scroll moves toward the header.
                const upward = typeof direction === 'string' && direction.toUpperCase() !== 'DOWN';

                if (chrome === undefined || governing === undefined || upward) {
                    return [];
                }

                return !governing.disturbed && aboveOf(governing.scroll['element']) === chrome
                    ? []
                    : [
                          `${file}: asserts ${JSON.stringify(textOf(assert))} above ${JSON.stringify(chrome)} after a scroll that does not name it${governing.disturbed ? ' directly' : ''}`,
                      ];
            }),
        ),
    );
}

describe('a scroll before an assert above an element names that element', () => {
    const asserted = "- assertVisible:\n    text: 'Field'\n    above:\n        text: 'Cancel'\n";
    const scrollTo = (element: string): string =>
        `- scrollUntilVisible:\n    element:\n${element}\n    direction: DOWN\n`;
    const named = "        text: 'Field'\n        above:\n            text: 'Cancel'";

    it('accepts a scroll whose selector carries the same above', () => {
        expect(unclearedScrolls('a.yaml', flow(scrollTo(named) + asserted))).toEqual([]);
    });

    it('ends the walk at a tap: a bare scroll, a tap, then the assert reports nothing', () => {
        const bare = "- scrollUntilVisible:\n    element: 'Field'\n    direction: DOWN\n";

        expect(unclearedScrolls('a.yaml', flow(bare + "- tapOn: 'x'\n" + asserted))).toEqual([]);
    });

    it('refuses a bare scroll before the assert', () => {
        expect(
            unclearedScrolls(
                'a.yaml',
                flow("- scrollUntilVisible:\n    element: 'Field'\n    direction: DOWN\n" + asserted),
            ),
        ).toHaveLength(1);
    });

    it('refuses a scroll that names other chrome', () => {
        const other = named.replace('Cancel', 'Preview');

        expect(unclearedScrolls('a.yaml', flow(scrollTo(other) + asserted))).toHaveLength(1);
    });

    it('accepts a scroll to the element below the target, which names the chrome', () => {
        const below = "        text: 'Add a group'\n        above:\n            text: 'Cancel'";

        expect(unclearedScrolls('a.yaml', flow(scrollTo(below) + asserted))).toEqual([]);
    });

    it('ignores an assert that is not directly after a scroll, and an assert with no above', () => {
        expect(unclearedScrolls('a.yaml', flow("- tapOn: 'x'\n" + asserted))).toEqual([]);
        expect(
            unclearedScrolls('a.yaml', flow("- scrollUntilVisible:\n    element: 'Field'\n- assertVisible: 'Field'\n")),
        ).toEqual([]);
    });

    it.each(['accountDangerZone.yaml', 'accountErasure.yaml'])(
        'refuses %s with the above removed from its scroll to the phrase field',
        (name) => {
            const source = readFileSync(join(REPO_ROOT, FLOW_ROOT, name), 'utf8');
            const bare = source.replace(
                "          text: 'Confirmation phrase'\n          above:\n              text: 'Cancel'\n",
                "          text: 'Confirmation phrase'\n",
            );

            expect(bare).not.toBe(source);
            expect(unclearedScrolls(`${FLOW_ROOT}/${name}`, bare)).toHaveLength(1);
            expect(unclearedScrolls(`${FLOW_ROOT}/${name}`, source)).toEqual([]);
        },
    );

    it('refuses pasteMatchChoose with the above removed from its scroll to the control below the paste button', () => {
        const name = 'recipes/pasteMatchChoose.yaml';
        const source = readFileSync(join(REPO_ROOT, FLOW_ROOT, name), 'utf8');
        const bare = source.replace(
            "          text: 'Add a group'\n          above:\n              text: 'Preview'\n",
            "          text: 'Add a group'\n",
        );

        expect(bare).not.toBe(source);
        expect(unclearedScrolls(`${FLOW_ROOT}/${name}`, bare)).toHaveLength(1);
        expect(unclearedScrolls(`${FLOW_ROOT}/${name}`, source)).toEqual([]);
    });

    it('refuses the old pasteMatchChoose shape: a bare scroll, a gated swipe, then the assert', () => {
        const old =
            "- scrollUntilVisible:\n    element: 'Paste a list'\n    direction: DOWN\n" +
            "- runFlow:\n    when:\n      notVisible: 'x'\n    commands:\n      - swipe:\n          start: 50%,70%\n          end: 50%,58%\n" +
            "- assertVisible:\n    text: 'Paste a list'\n    above:\n        text: 'Preview'\n";

        expect(unclearedScrolls('a.yaml', flow(old))).toHaveLength(1);
    });

    it('refuses a bare scroll with only a screenshot between it and the assert', () => {
        const bare = "- scrollUntilVisible:\n    element: 'Field'\n    direction: DOWN\n- takeScreenshot: s\n";

        expect(unclearedScrolls('a.yaml', flow(bare + asserted))).toHaveLength(1);
    });

    it('walks over the settle step: a bare scroll, the settle, then the assert is refused', () => {
        const settle = `- runFlow: ${posix.relative(posix.dirname(AT), SETTLE_STEP)}\n`;
        const bare = "- scrollUntilVisible:\n    element: 'Field'\n    direction: DOWN\n";

        expect(unclearedScrolls(AT, flow(bare + settle + asserted))).toHaveLength(1);
        expect(unclearedScrolls(AT, flow(scrollTo(named) + settle + asserted))).toEqual([]);
    });

    it('refuses a correct scroll followed by a swipe before the assert', () => {
        const swiped = scrollTo(named) + '- swipe:\n    start: 50%,70%\n    end: 50%,58%\n';

        expect(unclearedScrolls('a.yaml', flow(swiped + asserted))).toHaveLength(1);
    });

    it('does not check an assert that follows a tap, or an UP scroll', () => {
        expect(unclearedScrolls('a.yaml', flow(scrollTo(named) + "- tapOn: 'x'\n" + asserted))).toEqual([]);
        expect(
            unclearedScrolls(
                'a.yaml',
                flow("- scrollUntilVisible:\n    element: 'Field'\n    direction: UP\n" + asserted),
            ),
        ).toEqual([]);
    });

    it('holds for every committed flow', () => {
        const refused = committedFlowFiles().flatMap((file) =>
            unclearedScrolls(file, readFileSync(join(REPO_ROOT, file), 'utf8')),
        );

        expect(refused).toEqual([]);
    });
});

/** The commands list that holds the footer assert, and the assert's index in it. Pure. */
function footerAssertIn(
    file: string,
    source: string,
    target: string,
    chrome: string,
): { readonly commands: readonly unknown[]; readonly index: number } | undefined {
    for (const document of parseFlow(file, source)) {
        for (const commands of commandLists(document)) {
            const index = commands.findIndex(
                (step) =>
                    isRecord(step) &&
                    textOf(step['assertVisible']) === target &&
                    aboveOf(step['assertVisible']) === chrome,
            );

            if (index !== -1) {
                return { commands, index };
            }
        }
    }

    return undefined;
}

/**
 * One pin per flow: the step directly before the flow's footer assert is a scroll that looks for `scrollTo` and whose
 * selector carries the assert's `above` (and `centerElement: true` where the target has nothing below it to scroll
 * to). A flow that loses its scroll, scrolls to another text, loses its `above` or loses its centring is refused.
 * Pure.
 */
function scrollPinProblems(
    file: string,
    source: string,
    target: string,
    scrollTo: string,
    chrome: string,
    centred: boolean,
): readonly string[] {
    const found = footerAssertIn(file, source, target, chrome);
    const before = found === undefined ? [] : found.commands.slice(0, found.index);
    const previous = before.findLast((step) => !callsSettleStep(file, step));
    const scroll = isRecord(previous) ? previous['scrollUntilVisible'] : undefined;

    return [
        ...(isRecord(scroll) ? [] : ['scroll-before-assert']),
        ...(isRecord(scroll) && textOf(scroll['element']) === scrollTo ? [] : ['scroll-target']),
        ...(isRecord(scroll) && aboveOf(scroll['element']) === chrome ? [] : ['scroll-above']),
        ...(!centred || (isRecord(scroll) && scroll['centerElement'] === true) ? [] : ['centered']),
    ];
}

describe.each([
    {
        name: 'accountDangerZone.yaml',
        target: 'Confirmation phrase',
        scrollTo: 'Confirmation phrase',
        chrome: 'Cancel',
        centred: true,
    },
    {
        name: 'accountErasure.yaml',
        target: 'Confirmation phrase',
        scrollTo: 'Confirmation phrase',
        chrome: 'Cancel',
        centred: true,
    },
    {
        name: 'recipes/pasteMatchChoose.yaml',
        target: 'Paste a list',
        scrollTo: 'Add a group',
        chrome: 'Preview',
        centred: false,
    },
    {
        name: 'recipes/decimalInput.yaml',
        target: 'Add a range',
        scrollTo: 'Add a range',
        chrome: 'ingredientSheetFooter',
        centred: false,
    },
])('$name pins the scroll before its footer assert', ({ name, target, scrollTo, chrome, centred }) => {
    const source = readFileSync(join(REPO_ROOT, FLOW_ROOT, name), 'utf8');
    const problems = (text: string): readonly string[] =>
        scrollPinProblems(`${FLOW_ROOT}/${name}`, text, target, scrollTo, chrome, centred);
    /** The scroll block directly above the assert, as written in the flow. */
    const scrollBlock =
        /- scrollUntilVisible:\n(?: {6}.*\n)+?- runFlow: \S*settleAfterScroll\.yaml\n(?=- assertVisible:\n {6}text: ')/u;

    it('holds on the real flow', () => {
        expect(problems(source)).toEqual([]);
    });

    it('fails when the scroll is deleted', () => {
        const deleted = source.replace(scrollBlock, '');

        expect(deleted).not.toBe(source);
        expect(problems(deleted)).toContain('scroll-above');
    });

    it('fails when the scroll looks for another text', () => {
        const other = source.replace(scrollBlock, (block) =>
            block.replace(`text: '${scrollTo}'`, "text: 'Another text'"),
        );

        expect(other).not.toBe(source);
        expect(problems(other)).toEqual(['scroll-target']);
    });

    it('fails when the above is dropped from the scroll', () => {
        const dropped = source.replace(
            /(- scrollUntilVisible:\n(?: {6}.*\n)*? {10}text: '[^']+'\n) {10}above:\n {14}(?:text|id): '[^']+'\n/u,
            '$1',
        );

        expect(dropped).not.toBe(source);
        expect(problems(dropped)).toEqual(['scroll-above']);
    });
});

describe('scrollPinProblems judges the assert that belongs to the pin', () => {
    const scrolled =
        "- scrollUntilVisible:\n      element:\n          text: 'Confirmation phrase'\n          above:\n              text: 'Cancel'\n      direction: DOWN\n";
    const real = "- assertVisible:\n      text: 'Confirmation phrase'\n      above:\n          text: 'Cancel'\n";
    const problems = (source: string): readonly string[] =>
        scrollPinProblems(AT, flow(source), 'Confirmation phrase', 'Confirmation phrase', 'Cancel', false);

    it.each([
        [
            'another text above the same chrome',
            "- assertVisible:\n      text: 'Other'\n      above:\n          text: 'Cancel'\n",
        ],
        ['the target with no above', "- assertVisible:\n      text: 'Confirmation phrase'\n"],
        [
            'the target above another chrome',
            "- assertVisible:\n      text: 'Confirmation phrase'\n      above:\n          text: 'Preview'\n",
        ],
    ])('does not take %s for the pin, when the real assert has no scroll before it', (_name, first) => {
        expect(problems(scrolled + first + "- tapOn: 'x'\n" + real)).toEqual([
            'scroll-before-assert',
            'scroll-target',
            'scroll-above',
        ]);
    });

    it('finds the scroll and the assert inside a nested list that follows a list without them', () => {
        const nested = `- runFlow:\n    commands:\n      - tapOn: 'x'\n- runFlow:\n    commands:\n${(scrolled + real)
            .split('\n')
            .filter((line) => line !== '')
            .map((line) => `      ${line}`)
            .join('\n')}\n`;

        expect(problems(nested)).toEqual([]);
    });
});

describe.each(['accountDangerZone.yaml', 'accountErasure.yaml'])('%s centres the phrase field', (name) => {
    it('fails when centerElement is dropped from the scroll', () => {
        const source = readFileSync(join(REPO_ROOT, FLOW_ROOT, name), 'utf8');
        const dropped = source.replace(
            /(text: 'Cancel'\n {6}direction: DOWN\n {6}timeout: 20000\n) {6}centerElement: true\n/u,
            '$1',
        );

        expect(dropped).not.toBe(source);
        expect(
            scrollPinProblems(
                `${FLOW_ROOT}/${name}`,
                dropped,
                'Confirmation phrase',
                'Confirmation phrase',
                'Cancel',
                true,
            ),
        ).toEqual(['centered']);
    });
});

/**
 * The paste control's proof, kept after the swipe rules went (qse record "dd274f819 read", item 1): the assert is
 * two-sided (above Preview AND below the pinned header's scroller) and sits directly before the tap on the control.
 */
function pasteProofProblems(source: string): readonly string[] {
    const found = footerAssertIn('recipes/pasteMatchChoose.yaml', source, 'Paste a list', 'Preview');
    const selector =
        found === undefined ? undefined : (found.commands[found.index] as Record<string, unknown>)['assertVisible'];
    const below = isRecord(selector) && isRecord(selector['below']) ? selector['below']['id'] : undefined;
    const next = found?.commands[found.index + 1];

    return [
        ...(found === undefined ? ['assert-above-Preview'] : []),
        ...(below === 'pinnedHeaderScroller' ? [] : ['assert-below-header']),
        ...(isRecord(next) && next['tapOn'] === 'Paste a list' ? [] : ['assert-directly-before-tap']),
    ];
}

describe('iOS pasteMatchChoose keeps its two-sided assert directly before the tap', () => {
    const source = readFileSync(join(REPO_ROOT, FLOW_ROOT, 'recipes', 'pasteMatchChoose.yaml'), 'utf8');

    it('holds all three parts on the real flow', () => {
        expect(pasteProofProblems(source)).toEqual([]);
    });

    it('fails when the below side is dropped', () => {
        const dropped = source.replace('      below:\n          id: pinnedHeaderScroller\n', '');

        expect(dropped).not.toBe(source);
        expect(pasteProofProblems(dropped)).toEqual(['assert-below-header']);
    });

    it('fails when a step sits between the assert and the tap', () => {
        const gap = source.replace("- tapOn: 'Paste a list'", "- takeScreenshot: s\n- tapOn: 'Paste a list'");

        expect(gap).not.toBe(source);
        expect(pasteProofProblems(gap)).toEqual(['assert-directly-before-tap']);
    });
});
