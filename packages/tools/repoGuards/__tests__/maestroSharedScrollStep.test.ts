/**
 * The shared scroll step `common/scrollIntoTapView.yaml`: it leaves an on-screen target where it is, settles every
 * swipe, lifts the target clear of the tab bar, and clears the editor's pinned action bar and pinned header. Rules and
 * one mutant each.
 */

import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
    FLOW_ROOT,
    REPO_ROOT,
    SHARED_STEP,
    SHARED_STEP_FILE,
    callsSettleStep,
    commandLists,
    isRecord,
    parseFlow,
} from './maestroFlowYaml.js';

/** The `runFlow` blocks at the top level of a flow source, in order. Pure. */
const topLevelBlocks = (source: string): ReadonlyArray<Record<string, unknown>> => {
    const steps = parseFlow(SHARED_STEP_FILE, source).at(-1);

    return (Array.isArray(steps) ? steps : []).flatMap((step: unknown) => {
        const run = isRecord(step) ? step['runFlow'] : undefined;

        return isRecord(run) ? [run] : [];
    });
};

/** The flows (paths under the flow root) that may pass `TALL_LIFT`. Closed: a new caller is a reviewed change. */
const TALL_LIFT_CALLERS = ['accountErasure.yaml'] as const;

/** The default tab-bar lift, in percent of the screen height: main's value, which every caller was proven with. */
const MAIN_LIFT_PERCENT = 10;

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
    const blocks = topLevelBlocks(source).filter((run) => Array.isArray(run['commands']));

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
function unsettledSwipes(file: string, source: string): readonly string[] {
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

    it('holds on the real step, in all four blocks', () => {
        expect(source.match(/- swipe:/gu)).toHaveLength(4);
        expect(unsettledSwipes(SHARED_STEP_FILE, source)).toEqual([]);
    });

    it.each([
        ['the default lift', '50%, 70%', '50%, 60%'],
        ['the tall lift', '50%, 70%', '50%, 52%'],
        ['the pinned-bar swipe', '50%, 65%', '50%, 35%'],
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
    const clearance = topLevelBlocks(source).filter((run) => {
        const when = run['when'];
        const visible = isRecord(when) ? when['visible'] : undefined;

        return isRecord(visible) && visible['id'] === 'appTabBar';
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
     * a target that is already high on the page into the status bar (Home's "See all recipes", iOS default text: the
     * 18% lift put it at [329,30][386,78] and the tap missed). So the DEFAULT is the 10% lift every caller was proven
     * with, and a caller that knows its own geometry asks for more by passing `TALL_LIFT`. The two modes are two
     * literal blocks, because Maestro reads a swipe's points before it evaluates any `${}` (a templated end fails to
     * parse: Android accountErasure). On the iOS lane device (402 x 874 pt) the 10% lift (87 pt, which moved the row 76
     * pt) left accountErasure's "Erase my data" row 46 pt under the bar, so that caller needs at least 122 pt of move
     * plus a margin: a swipe of at least 18% of the screen height. Both lifts go up (the start lies below the end), and
     * both ends lie below the pinned header band (above 20%) and above the bottom edge (under 95%).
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

/** The testID of the editor's pinned-header scroller, which a screen carries to opt in to the header clearance. */
const HEADER_ID = 'pinnedHeaderScroller';

type Direction = 'UP' | 'DOWN';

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
 * The rule names the step breaks for the pinned header, empty when it holds them all. Each rule is proven on a good
 * fixture and on one mutant. Pure.
 */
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

    walk(parseFlow(SHARED_STEP_FILE, source).at(-1));

    return [...new Set(ids)];
}

/** Git by absolute path, so a writable directory on PATH cannot stand in for it (Linux and macOS both ship it here). */
const GIT = '/usr/bin/git';

/**
 * Whether app source (not a test) declares a testID, as `testID="id"`. Reads the index, so an untracked file cannot
 * satisfy it.
 *
 * @sideEffect Runs `git grep` over the repository index.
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

/** The testID of the editor's action bar while it is pinned under the scroller. */
const BAR_ID = 'pinnedActionBar';

/**
 * The step's pinned-bar block, in the one shape that clears the bar: on iOS, downward, with the bar on screen; then only
 * for a target INSIDE the scroller (Publish and Preview sit in the bar itself); then only when the target is not above
 * the bar. It makes one swipe up, settles it, and asserts the target is above the bar.
 */
const BAR_BLOCK = {
    when: { platform: 'iOS', true: "${DIRECTION != 'UP'}", visible: { id: BAR_ID } },
    commands: [
        {
            runFlow: {
                when: { visible: { text: '${TARGET}', childOf: { id: HEADER_ID } } },
                commands: [
                    {
                        runFlow: {
                            when: { notVisible: { text: '${TARGET}', above: { id: BAR_ID } } },
                            commands: [
                                { swipe: { start: '50%, 65%', end: '50%, 35%', duration: 500 } },
                                { runFlow: 'settleAfterScroll.yaml' },
                                {
                                    assertVisible: {
                                        label: `scrollIntoTapView: \${TARGET} is under the pinned action bar (${BAR_ID})`,
                                        text: '${TARGET}',
                                        above: { id: BAR_ID },
                                    },
                                },
                            ],
                        },
                    },
                ],
            },
        },
    ],
};

/**
 * XCUITest also counts a target visible while the editor's pinned action bar covers it, so the tap lands on the bar
 * (pastePublishOpenChoices on an iPad, 2026-12-27: "Add step" at y 1121 to 1165 under a bar whose top is near 1084).
 */
describe('the shared step clears the editor’s pinned action bar', () => {
    const blocks = topLevelBlocks(readFileSync(join(REPO_ROOT, SHARED_STEP_FILE), 'utf8'));

    it('has the one pinned-bar block, whole', () => {
        expect(blocks.filter((block) => JSON.stringify(block).includes(BAR_ID))).toEqual([BAR_BLOCK]);
    });

    it('runs it straight before the header block, which repairs a lift that went too far', () => {
        expect(JSON.stringify(blocks.at(-2))).toContain(BAR_ID);
    });
});

/**
 * The fixture that proves the header block (`recipes/scrollStepHeaderClear.yaml`): a row that has left the screen is
 * "not below the scroller" too, so the precondition asserts the row is on screen first, and then that it is not below
 * the scroller's top. Both come directly before the step call, in that order.
 */
describe('scrollStepHeaderClear asserts its row is on screen, then under the header, before it calls the step', () => {
    const file = `${FLOW_ROOT}/recipes/scrollStepHeaderClear.yaml`;
    const source = readFileSync(join(REPO_ROOT, file), 'utf8');

    /** The two steps right before the LAST call of the shared step in the fixture, in order: the header call. */
    const beforeTheCall = (text: string): readonly unknown[] => {
        for (const document of parseFlow(file, text)) {
            for (const commands of commandLists(document)) {
                const call = commands.findLastIndex(
                    (step) => isRecord(step) && JSON.stringify(step['runFlow'] ?? null).includes(SHARED_STEP),
                );

                if (call >= 2) {
                    return commands.slice(call - 2, call);
                }
            }
        }

        return [];
    };

    it('asserts the row visible, then not below the scroller, directly before the call', () => {
        const [first, second] = beforeTheCall(source);

        expect(first).toMatchObject({ assertVisible: { text: '2 cups milk' } });
        expect(second).toMatchObject({
            assertNotVisible: { text: '2 cups milk', below: { id: 'pinnedHeaderScroller' } },
        });
    });

    it('refuses the fixture without the visible assert', () => {
        const without = source.replace(/- assertVisible:\n {6}text: '2 cups milk'\n {6}label: [^\n]*\n/u, '');

        expect(without).not.toBe(source);
        expect(beforeTheCall(without)[0]).not.toMatchObject({ assertVisible: { text: '2 cups milk' } });
    });
});
