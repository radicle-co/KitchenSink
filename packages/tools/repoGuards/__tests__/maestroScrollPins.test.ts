/**
 * The scroll pins: a scroll before an assert `above` an element names that element, the pin table of the flows that
 * need one, and the paste proof of `pasteMatchChoose`.
 */

import { readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
    FLOW_ROOT,
    callsSettleStep,
    REPO_ROOT,
    SETTLE_STEP,
    commandLists,
    committedFlowFiles,
    isRecord,
    parseFlow,
    textOf,
    AT,
    flow,
} from './maestroFlowYaml.js';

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
 * Why: a scroll that must clear pinned chrome names that chrome in its own selector (AE3 and the erase dialog, iOS
 * 2026-12-13 and 2026-12-14). `scrollUntilVisible` stops when the element first counts as visible, and iOS counts one
 * drawn under the pinned footer as visible, so a bare scroll leaves the target under the chrome and the assert that
 * follows fails. Maestro's `above` compares TOP edges, so a flow that asserts a target `above` a footer scrolls to an
 * element whose `above` names the same footer: the scroll then keeps going until that element clears it.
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
function unclearedScrolls(file: string, source: string): readonly string[] {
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
                "          text: 'Confirmation phrase'\n          above:\n              id: 'dialogFooter'\n",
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
        chrome: 'dialogFooter',
        centred: true,
    },
    {
        name: 'accountErasure.yaml',
        target: 'Confirmation phrase',
        scrollTo: 'Confirmation phrase',
        chrome: 'dialogFooter',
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

describe.each<[name: string, longWaits: number]>([
    ['accountDangerZone.yaml', 1],
    ['accountErasure.yaml', 2],
])('%s centres the phrase field', (name, longWaits) => {
    it('keeps every long wait at 40 s', () => {
        const source = readFileSync(join(REPO_ROOT, FLOW_ROOT, name), 'utf8');

        expect(source.match(/timeout: 40000\n/gu)).toHaveLength(longWaits);
    });

    it('fails when centerElement is dropped from the scroll', () => {
        const source = readFileSync(join(REPO_ROOT, FLOW_ROOT, name), 'utf8');
        const dropped = source.replace(
            /(id: 'dialogFooter'\n {6}direction: DOWN\n {6}timeout: \d+\n) {6}centerElement: true\n/u,
            '$1',
        );

        expect(dropped).not.toBe(source);
        expect(
            scrollPinProblems(
                `${FLOW_ROOT}/${name}`,
                dropped,
                'Confirmation phrase',
                'Confirmation phrase',
                'dialogFooter',
                true,
            ),
        ).toEqual(['centered']);
    });
});

/**
 * The paste control's proof, kept after the swipe rules went: the assert is two-sided (above Preview AND below the
 * pinned header's scroller) and sits directly before the tap on the control.
 */
function pasteProofProblems(source: string): readonly string[] {
    const found = footerAssertIn('recipes/pasteMatchChoose.yaml', source, 'Paste a list', 'Preview');
    const step = found?.commands[found.index];
    const selector = isRecord(step) ? step['assertVisible'] : undefined;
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
