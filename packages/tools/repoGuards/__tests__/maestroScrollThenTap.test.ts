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
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';
import { parseAllDocuments } from 'yaml';

import {
    FLOW_ROOT,
    REPO_ROOT,
    commandLists,
    committedFlowFiles,
    isRecord,
    namesFlow,
    parseFlow,
    textOf,
} from './maestroFlowYaml.js';

const SHARED_STEP = 'common/scrollIntoTapView.yaml';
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

/**
 * The shared step scrolls ONLY when its target is not on screen yet. A target that arrives from off screen comes in at
 * the edge it was scrolled toward, so the centring pass (in the same direction) moves it toward the middle. A target
 * already on screen may sit on the FAR side of the middle, and the same pass then pushes it away: on iOS, with the
 * add-ingredient field still focused, it pushed the row under the keyboard, and the tap typed a letter instead
 * (full local iOS shard 1, 2026-10-18: ingredientGroups typed "P", ingredientRowEditor typed "F"). Leaving an
 * on-screen target where it is is what the bare `scrollUntilVisible` did, which passed there.
 */
describe('the shared step leaves an on-screen target where it is', () => {
    const source = readFileSync(join(REPO_ROOT, FLOW_ROOT, 'recipes', SHARED_STEP), 'utf8');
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
    const source = readFileSync(join(REPO_ROOT, FLOW_ROOT, 'recipes', SHARED_STEP), 'utf8');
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

    it('anchors nothing to a position, which a top-edge comparison cannot read', () => {
        for (const block of clearance) {
            expect(JSON.stringify(block)).not.toContain('above');
        }
    });

    /**
     * The size of the lift, in two modes. The step cannot see where its target sits, so a lift that is too large
     * pushes a
     * target that is already high on the page into the status bar (Home's "See all recipes", iOS default text, run of
     * 2026-12-13: the 18% lift put it at [329,30][386,78] and the tap missed). So the DEFAULT is main's 10% lift,
     * which the
     * 85 callers were proven with, and a caller that knows its own geometry asks for more by passing `TALL_LIFT`. The
     * two
     * modes are two literal blocks, because Maestro reads a swipe's points before it evaluates any `${}` (a templated
     * end
     * fails to parse: Android accountErasure, run of 2026-12-13). On the iOS lane device (402 x 874 pt) the 10% lift
     * (87 pt,
     * which moved the row 76 pt) left accountErasure's "Erase my data" row 46 pt under the bar (run of 2026-12-11),
     * so that
     * caller needs at least 122 pt of move plus a margin: a swipe of at least 18% of the screen height. Both lifts go
     * up
     * (the start lies below the end), and both ends lie below the pinned header band (above 20%) and above the bottom
     * edge (under 95%).
     */
    const liftOf = (mode: 'default' | 'tall') => {
        const commands = blockFor(mode)[0]?.['commands'];
        const swipe = Array.isArray(commands)
            ? commands.find((command) => isRecord(command) && 'swipe' in command)
            : undefined;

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

/** The rule names the step breaks for the pinned header, empty when it holds them all. Pure. */
function headerProblems(source: string): readonly string[] {
    const blocks = topLevelBlocks(source);
    const header = blocks.filter((block) => JSON.stringify(block['when'] ?? {}).includes(HEADER_ID));
    const block = header[0];
    const problems: string[] = [];

    if (header.length !== 1 || block === undefined) {
        return ALL_HEADER_RULES;
    }

    const when = isRecord(block['when']) ? block['when'] : {};
    const visible = isRecord(when['visible']) ? when['visible'] : {};
    const notVisible = isRecord(when['notVisible']) ? when['notVisible'] : {};
    const below = isRecord(notVisible['below']) ? notVisible['below'] : {};
    const commands = Array.isArray(block['commands']) ? (block['commands'] as unknown[]) : [];
    const swipes = commands.filter((command) => isRecord(command) && 'swipe' in command);
    const ys = swipeYs(isRecord(swipes[0]) ? swipes[0]['swipe'] : undefined);
    const last = commands.at(-1);
    const assertion = isRecord(last) && isRecord(last['assertVisible']) ? last['assertVisible'] : undefined;
    const assertionBelow = isRecord(assertion?.['below']) ? assertion['below'] : {};
    const label = typeof assertion?.['label'] === 'string' ? assertion['label'] : '';

    if (blocks.at(-1) !== block) {
        problems.push('header-block-last');
    }

    if (visible['id'] !== HEADER_ID) {
        problems.push('when-visible-scroller');
    }

    if (notVisible['text'] !== '${TARGET}' || below['id'] !== HEADER_ID) {
        problems.push('when-not-below-scroller');
    }

    for (const direction of ['UP', 'DOWN'] as const) {
        if (!gateOpens(when, direction)) {
            problems.push(`closed-for-${direction}`);
        }
    }

    const nestedInTargetBranch = blocks.some((other) => {
        const otherWhen = isRecord(other['when']) ? other['when'] : {};
        const gated = isRecord(otherWhen['notVisible']) ? otherWhen['notVisible'] : {};

        return (
            other !== block &&
            typeof gated['text'] === 'string' &&
            gated['below'] === undefined &&
            JSON.stringify(other['commands']).includes(HEADER_ID)
        );
    });

    if (
        nestedInTargetBranch ||
        JSON.stringify(commands.filter((c) => isRecord(c) && 'runFlow' in c)).includes(HEADER_ID)
    ) {
        problems.push('not-inside-a-target-branch');
    }

    if (swipes.length !== 1) {
        problems.push('one-swipe');
    } else if (ys === undefined || ys.end <= ys.start) {
        problems.push('swipe-moves-down');
    }

    if (
        assertion === undefined ||
        assertion['optional'] === true ||
        assertion['text'] !== '${TARGET}' ||
        assertionBelow['id'] !== HEADER_ID ||
        !label.includes('${TARGET}') ||
        !label.includes(HEADER_ID)
    ) {
        problems.push('final-assert-names-target-and-scroller');
    }

    return problems;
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

/**
 * Whether app source (not a test) declares a testID, as `testID="id"`. Reads the index, so an untracked file cannot
 * satisfy it.
 */
function declaredInAppSource(id: string): boolean {
    const found = spawnSync('git', ['grep', '-l', '-F', `testID="${id}"`, '--', 'packages/apps/commise'], {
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
    ];

    it('accepts the good step', () => {
        expect(headerProblems(GOOD_STEP)).toEqual([]);
    });

    it.each(MUTANTS)('refuses %s', (_name, mutant, rule) => {
        expect(headerProblems(mutant)).toEqual([rule]);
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
 * AE3 (iOS `recipes/pasteMatchChoose`, largest text): "Paste a list" sits below the empty-ingredients message, behind
 * the
 * editor's pinned Preview/Publish footer. Maestro's `above` compares TOP edges, so the check is a floor: the flow
 * scrolls to
 * the control, takes one fixed swipe inside the scroller's visible band, and ends with a two-sided assert, clear of the
 * footer (`above` its "Preview") and not under the pinned header. Each rule is a pure function over the flow source, so
 * it is proven on a good fixture and on one mutant per rule, and then applied to the real flow.
 */
const FOOTER_LABEL = 'Preview';
const CONTROL = 'Paste a list';

/**
 * The "+ Add a group" button, laid out directly below the control in the section's foot
 * (`RecipeIngredientsFields.native`),
 * so its top is the control's bottom plus a gap. At the iOS largest text (run of 2026-12-13, pasteMatchChoose after
 * "Add 2 ingredients") the add-field hint sits at y 811 and Preview at y 679, with the control and this button below
 * the
 * hint, under the footer. The hint itself is NOT the anchor: it is drawn ABOVE the control, so it says nothing about
 * whether the control is clear.
 */
const BELOW_CONTROL = 'Add a group';

/** The add field's hint, drawn above the control: never the anchor. */
const ADD_FIELD_HINT = 'Type the amount first, then pick the food. For example: 2 tbsp olive oil.';

/** The scroller's visible band at the largest text, as a percentage of the screen height (header 18%, footer 78%). */
const BAND = { top: 18, bottom: 78 } as const;

const FOOTER_RULES = [
    'scroll-before-swipe',
    'one-swipe-in-band',
    'swipe-moves-content-up',
    'swipe-gated-on-footer',
    'final-assert-two-sided',
    'assert-directly-before-tap',
    'label-names-footer',
] as const;

type FooterRule = (typeof FOOTER_RULES)[number];

/** The flow's top-level steps. Pure. */
const stepsOf = (source: string): readonly unknown[] => {
    const steps = parseAllDocuments(source).at(-1)?.toJS() as unknown;

    return Array.isArray(steps) ? steps : [];
};

const commandOf = (step: unknown, name: string): unknown => (isRecord(step) ? step[name] : undefined);

/** Which footer rules a flow source breaks. A flow with no tap on the control breaks all of them. Pure. */
function footerProblems(source: string): readonly FooterRule[] {
    const steps = stepsOf(source);
    const tapAt = steps.findIndex((step) => commandOf(step, 'tapOn') === CONTROL);

    if (tapAt < 1) {
        return FOOTER_RULES;
    }

    const before = steps.slice(0, tapAt);
    const last = before.at(-1);
    const assertion = commandOf(last, 'assertVisible');
    const swipes = before.flatMap((step, index) => {
        const bare = commandOf(step, 'swipe');
        const run = commandOf(step, 'runFlow');
        const inner = isRecord(run) && Array.isArray(run['commands']) ? run['commands'] : [];
        const nested = inner.map((command) => commandOf(command, 'swipe')).filter((swipe) => swipe !== undefined);

        if (bare !== undefined) {
            return [{ swipe: bare, index, gate: undefined as unknown, alone: false }];
        }

        return nested.map((swipe) => ({
            swipe,
            index,
            gate: isRecord(run) ? run['when'] : undefined,
            alone: inner.length === 1,
        }));
    });
    const ys = swipes.length === 1 ? swipeYs(swipes[0]?.swipe) : undefined;
    const scrollAt = before.findIndex((step) => commandOf(step, 'scrollUntilVisible') !== undefined);
    const swipeAt = swipes[0]?.index ?? -1;
    const own = isRecord(assertion) ? assertion : {};
    const above = isRecord(own['above']) ? own['above']['text'] : undefined;
    const below = isRecord(own['below']) ? own['below']['id'] : undefined;
    const label = typeof own['label'] === 'string' ? own['label'] : '';
    const broken: FooterRule[] = [];

    if (scrollAt < 0 || swipeAt < scrollAt) {
        broken.push('scroll-before-swipe');
    }

    if (
        ys === undefined ||
        [ys.start, ys.end].some((y) => y < BAND.top || y > BAND.bottom) ||
        Math.abs(ys.start - ys.end) < 8
    ) {
        broken.push('one-swipe-in-band');
    }

    if (ys === undefined || ys.start <= ys.end) {
        broken.push('swipe-moves-content-up');
    }

    if (own['text'] !== CONTROL || above !== FOOTER_LABEL || below !== HEADER_ID || own['optional'] === true) {
        broken.push('final-assert-two-sided');
    }

    const gate = swipes[0]?.gate;
    const notVisible = isRecord(gate) ? gate['notVisible'] : undefined;
    const gateAbove = isRecord(notVisible) ? notVisible['above'] : undefined;
    const exactShape =
        isRecord(gate) &&
        Object.keys(gate).join() === 'notVisible' &&
        isRecord(notVisible) &&
        Object.keys(notVisible).join() === 'text,above' &&
        isRecord(gateAbove) &&
        Object.keys(gateAbove).join() === 'text';

    if (
        !exactShape ||
        notVisible['text'] !== BELOW_CONTROL ||
        gateAbove['text'] !== FOOTER_LABEL ||
        swipes[0]?.alone !== true
    ) {
        broken.push('swipe-gated-on-footer');
    }

    if (assertion === undefined) {
        broken.push('assert-directly-before-tap');
    }

    if (!label.includes(FOOTER_LABEL) || !label.includes(HEADER_ID)) {
        broken.push('label-names-footer');
    }

    return broken;
}

const GOOD_FLOW = `appId: x
---
- scrollUntilVisible:
      element: 'Paste a list'
      direction: DOWN
- runFlow:
      when:
          notVisible:
              text: 'Add a group'
              above:
                  text: 'Preview'
      commands:
          - swipe:
                start: 50%,70%
                end: 50%,58%
- assertVisible:
      text: 'Paste a list'
      above:
          text: 'Preview'
      below:
          id: pinnedHeaderScroller
      label: 'Paste a list is above the footer Preview and below pinnedHeaderScroller'
- tapOn: 'Paste a list'
`;

const FOOTER_MUTANTS: ReadonlyArray<readonly [FooterRule, string, string]> = [
    ['scroll-before-swipe', "- scrollUntilVisible:\n      element: 'Paste a list'\n      direction: DOWN\n", ''],
    ['one-swipe-in-band', 'start: 50%,70%', 'start: 50%,95%'],
    [
        'swipe-moves-content-up',
        'start: 50%,70%\n                end: 50%,58%',
        'start: 50%,58%\n                end: 50%,70%',
    ],
    [
        'swipe-gated-on-footer',
        "          notVisible:\n              text: 'Add a group",
        "          visible:\n              text: 'Add a group",
    ],
    ['swipe-gated-on-footer', "text: 'Add a group'\n              above", "text: 'Paste a list'\n              above"],
    [
        'swipe-gated-on-footer',
        "text: 'Add a group'\n              above",
        `text: '${ADD_FIELD_HINT}'\n              above`,
    ],
    [
        'swipe-gated-on-footer',
        '                end: 50%,58%\n',
        '                end: 50%,58%\n          - tapOn: other\n',
    ],
    [
        'swipe-gated-on-footer',
        "      when:\n          notVisible:\n              text: 'Add a group'\n              above:\n                  text: 'Preview'\n",
        '',
    ],
    ['final-assert-two-sided', "      above:\n          text: 'Preview'\n", ''],
    [
        'label-names-footer',
        "label: 'Paste a list is above the footer Preview and below pinnedHeaderScroller'",
        "label: 'visible'",
    ],
];

describe('the footer rules, on a good flow and on one mutant per rule', () => {
    it('hold on the good fixture', () => {
        expect(footerProblems(GOOD_FLOW)).toEqual([]);
    });

    it.each(FOOTER_MUTANTS)('%s is the only rule a mutant of it breaks', (rule, from, to) => {
        expect(GOOD_FLOW).toContain(from);
        expect(footerProblems(GOOD_FLOW.replace(from, to))).toEqual([rule]);
    });

    it('a two-sided assert with the header side dropped breaks the two-sided rule', () => {
        const noHeader = GOOD_FLOW.replace('      below:\n          id: pinnedHeaderScroller\n', '');

        expect(footerProblems(noHeader)).toContain('final-assert-two-sided');
    });

    it('a flow with no tap on the control breaks every rule', () => {
        expect(footerProblems('appId: x\n---\n- tapOn: other\n')).toEqual(FOOTER_RULES);
    });
});

describe('iOS pasteMatchChoose clears the editor’s pinned footer', () => {
    const source = readFileSync(join(REPO_ROOT, FLOW_ROOT, 'recipes', 'pasteMatchChoose.yaml'), 'utf8');
    const problems = footerProblems(source);

    it.each(FOOTER_RULES)('holds the rule %s', (rule) => {
        expect(problems).not.toContain(rule);
    });
});
