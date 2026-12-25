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

import { readFileSync } from 'node:fs';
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
/** The most swipes the tab-bar loop may make (KM12). */
const MAX_TAB_BAR_SWIPES = 8;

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
    const swipeBlocks = (Array.isArray(steps) ? steps : []).flatMap((step: unknown) => {
        const run = isRecord(step) ? step['runFlow'] : undefined;

        return isRecord(run) && JSON.stringify(run).includes('"swipe"') ? [run] : [];
    });
    const loops = swipeBlocks.filter((run) => JSON.stringify(run).includes('"repeat"'));
    const clearance = swipeBlocks.filter((run) => !JSON.stringify(run).includes('"repeat"'));

    it('has one single-swipe block, for a downward step with the tab bar on screen', () => {
        expect(clearance).toHaveLength(1);
        expect(clearance[0]?.['when']).toMatchObject({ visible: { id: 'appTabBar' } });
        expect(JSON.stringify(clearance[0]?.['when'])).toContain("DIRECTION != 'UP'");
    });

    it('swipes once, never in a loop, and asserts the target is still visible afterwards', () => {
        const commands = JSON.stringify(clearance[0]?.['commands']);

        expect(commands).not.toContain('repeat');
        expect(commands.match(/"swipe"/gu)).toHaveLength(1);
        expect(commands).toContain('assertVisible');
        expect(commands).toContain('${TARGET}');
    });

    /**
     * A row clipped under the bar counts as visible, and the one swipe above moves ~10% of the screen, which is not
     * enough when the row starts well below the bar's top (accountErasure on iOS at main: "Erase my data" at
     * [16,817][386,898] against a bar at [0,776][402,874], so the tap opened Discover). Maestro's `above` compares TOP
     * edges, and that row's top is below the bar's top, so `above: appTabBar` reads false for it and a bounded loop of
     * swipes runs until it reads true. The last swipe above then lifts the rest.
     */
    it('first swipes in a bounded loop while the target is not above the tab bar, before the last swipe', () => {
        const [loop] = loops;
        const loopCommands: readonly unknown[] =
            isRecord(loop) && Array.isArray(loop['commands']) ? loop['commands'] : [];
        const first = loopCommands[0];
        const repeat = isRecord(first) && isRecord(first['repeat']) ? first['repeat'] : {};
        const condition = isRecord(repeat['while']) ? repeat['while'] : {};
        const repeated: readonly unknown[] = Array.isArray(repeat['commands']) ? repeat['commands'] : [];
        const loopSwipeAt = repeated.findIndex((c) => isRecord(c) && 'swipe' in c);

        expect(loops).toHaveLength(1);
        expect(loop['when']).toMatchObject({ visible: { id: 'appTabBar' } });
        expect(JSON.stringify(loop['when'])).toContain("DIRECTION != 'UP'");
        expect(typeof repeat['times'], 'times is a number in the file').toBe('number');
        expect(repeat['times']).toBeGreaterThanOrEqual(1);
        expect(repeat['times']).toBeLessThanOrEqual(MAX_TAB_BAR_SWIPES);
        expect(condition['notVisible']).toMatchObject({ text: '${TARGET}', above: { id: 'appTabBar' } });
        expect(JSON.stringify(repeat['commands']).match(/"swipe"/gu)).toHaveLength(1);
        expect(loopSwipeAt, 'the loop swipes').toBeGreaterThanOrEqual(0);
        expect(callsSettleStep(SHARED_STEP_FILE, repeated[loopSwipeAt + 1]), 'the loop settles after its swipe').toBe(
            true,
        );
        expect(swipeBlocks.indexOf(loop)).toBeLessThan(swipeBlocks.indexOf(clearance[0]));
    });

    it('settles straight after the swipe, so the tap that follows is not spent stopping it', () => {
        const commands = clearance[0]?.['commands'];
        const swipeAt = Array.isArray(commands) ? commands.findIndex((c) => isRecord(c) && 'swipe' in c) : -1;
        const next: unknown = Array.isArray(commands) ? commands[swipeAt + 1] : undefined;

        expect(swipeAt).toBeGreaterThanOrEqual(0);
        expect(callsSettleStep(SHARED_STEP_FILE, next)).toBe(true);
    });

    it('anchors nothing to a position, which a top-edge comparison cannot read', () => {
        expect(JSON.stringify(clearance[0])).not.toContain('above');
    });
});
