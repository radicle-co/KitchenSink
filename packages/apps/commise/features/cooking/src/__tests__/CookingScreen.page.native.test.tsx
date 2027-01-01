/**
 * The native session on the Page look (`specs/008-cooking-mode/plan.md` section 11): where the screen reader goes after a move, what the page shows of
 * the steps, and the one button for the step forward.
 *
 * Mutation lens: leave the screen reader on the button, move it on opening or on a tick, rename Next step once every line
 * is ticked, or lose the coming step, and a row fails.
 */
import { pillOf } from '@commise/ui/testing/button-pill';
import { render, resolvedStyle } from '@commise/ui/testing/tamagui';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { RecipeStatus } from '@kitchensink/recipe-core';
import { AccessibilityInfo } from 'react-native';
import type { FC } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { makeCookingRecipe } from '../__fixtures__/makeCookingRecipe.js';
import { makeCookingWrapper } from '../__fixtures__/makeCookingWrapper.native.js';
import { settle } from '../__fixtures__/settleKept.js';
import { CookingScreen } from '../CookingScreen.native.js';
import { DONE_SETTLE_MS } from '../doneSettle.js';

// The casts in the two doubles below: each forwards every prop to the component it stands for, and neither React
// Native's nor Tamagui's prop types can be written for a component that forwards any prop.
//
/** A phone upright, unless a test sets another window. */
const windowSize = vi.hoisted(() => ({ width: 390, height: 844 }));

// react-native-web has no screen-reader focus event, and it drops `accessible`: the View and the Pressable put it on
// the node instead. A Pressable is one element unless it says `accessible={false}`.
vi.mock('react-native', async (importOriginal) => {
    const actual = await importOriginal<typeof import('react-native')>();
    const { createElement, forwardRef } = await import('react');
    const recording = (base: unknown, isOne: (accessible: unknown) => boolean) =>
        forwardRef<unknown, Record<string, unknown>>((props, ref) =>
            createElement(base as FC<Record<string, unknown>>, {
                ...props,
                ref,
                ...(isOne(props['accessible']) ? { dataSet: { accessible: 'true' } } : {}),
            }),
        );

    return {
        ...actual,
        View: recording(actual.View, (accessible) => accessible === true),
        Pressable: recording(actual.Pressable, (accessible) => accessible !== false),
        AccessibilityInfo: { ...actual.AccessibilityInfo, sendAccessibilityEvent: vi.fn() },
        // A phone upright: the swipe leaves the screen edges to the system, so it needs a width.
        useWindowDimensions: () => ({ ...actual.useWindowDimensions(), ...windowSize }),
    };
});

// Tamagui's web build draws its stacks without React Native's View, so they record the prop themselves. The copied
// `staticConfig` lets a `styled()` of one build from the real component.
vi.mock('tamagui', async (importOriginal) => {
    const actual = await importOriginal<typeof import('tamagui')>();
    const { createElement, forwardRef } = await import('react');
    const recording = <Stack extends object>(base: Stack): Stack =>
        Object.assign(
            forwardRef<unknown, Record<string, unknown>>((props, ref) =>
                createElement(base as unknown as FC<Record<string, unknown>>, {
                    ...props,
                    ref,
                    ...(props['accessible'] === true ? { 'data-accessible': 'true' } : {}),
                }),
            ),
            { staticConfig: (base as { staticConfig?: unknown }).staticConfig },
        ) as unknown as Stack;

    return {
        ...actual,
        View: recording(actual.View),
        XStack: recording(actual.XStack),
        YStack: recording(actual.YStack),
    };
});

const { Wrapper } = makeCookingWrapper();

const STEPS = [
    { stepNumber: 1, instruction: 'Chop the onion.' },
    { stepNumber: 2, instruction: 'Add the butter. Stir well.' },
    { stepNumber: 3, instruction: 'Roast the meat. Baste it.' },
];

const screenOf = (visit: string, steps: NonNullable<Parameters<typeof makeCookingRecipe>[0]>['steps'] = STEPS) => {
    const recipe = makeCookingRecipe({ id: 'page', status: RecipeStatus.PUBLISHED, steps });

    return (
        <CookingScreen
            key={visit}
            read={{ kind: 'ready', recipe, viewerIsOwner: false }}
            recipeId="page"
            onLeave={vi.fn()}
            onEdit={vi.fn()}
            onHome={vi.fn()}
        />
    );
};

const open = async () => {
    const view = render(screenOf('first'), { wrapper: Wrapper });
    await settle();
    await settle();

    return {
        // The same providers, so the kept session is read again by a new screen.
        reopen: async () => {
            view.rerender(screenOf('again'));
            await settle();
            await settle();
        },
    };
};

const press = async (name: string | RegExp) => {
    await settle(() => {
        fireEvent.click(screen.getByRole('button', { name }));
    });
};

/** A finger drag to the left that starts on `on`, through react-native-web's own responder system. */
const dragLeft = async (on: HTMLElement): Promise<void> => {
    const at = (pageX: number) => ({ identifier: 0, pageX, pageY: 300, clientX: pageX, clientY: 300, target: on });

    await settle(() => fireEvent.touchStart(on, { touches: [at(330)], changedTouches: [at(330)], timeStamp: 1 }));
    await settle(() => fireEvent.touchMove(on, { touches: [at(60)], changedTouches: [at(60)], timeStamp: 2 }));
    await settle(() => fireEvent.touchEnd(on, { touches: [], changedTouches: [at(60)], timeStamp: 3 }));
};

/** Words without the break marks the native fit adds. */
const plain = (words: string): string => words.replaceAll('\u00ad', '');

/** The words of each node the screen reader was sent to since the last clear. */
const spoken = () =>
    vi
        .mocked(AccessibilityInfo.sendAccessibilityEvent)
        .mock.calls.map(([node]) => plain(node instanceof HTMLElement ? node.textContent : ''));

afterEach(() => {
    cleanup();
    Object.assign(windowSize, { width: 390, height: 844 });
    vi.useRealTimers();
    vi.mocked(AccessibilityInfo.sendAccessibilityEvent).mockClear();
});

describe('the screen reader after a move', () => {
    it('is not moved when cooking opens', async () => {
        await open();

        expect(spoken()).toEqual([]);
    });

    it('goes to the new step’s words after Next step and Back', async () => {
        await open();

        await press(/^Next step/u);
        expect(spoken().at(-1)).toContain('Add the butter.');
        // The focus move says the step: a polite region with the same words would say it twice.
        const polite = Array.from(document.querySelectorAll('[aria-live="polite"]'), (node) => node.textContent);
        expect(polite.join(' ')).not.toContain('Add the butter.');

        await press(/^Back to step 1/u);
        expect(spoken().at(-1)).toContain('Chop the onion.');
    });
});

describe('a move the cook did not make', () => {
    it('is not made by a tick', async () => {
        await open();
        await press(/^Next step/u);
        vi.mocked(AccessibilityInfo.sendAccessibilityEvent).mockClear();
        await settle(() => {
            fireEvent.click(screen.getByRole('checkbox', { name: 'Add the butter.' }));
        });

        expect(spoken()).toEqual([]);
    });

    it('is not made by a kept session that opens on step 3 with a ticked line', async () => {
        const { reopen } = await open();
        await press(/^Next step/u);
        await press(/^Next step/u);
        await settle(() => {
            fireEvent.click(screen.getByRole('checkbox', { name: 'Baste it.' }));
        });
        vi.mocked(AccessibilityInfo.sendAccessibilityEvent).mockClear();
        await reopen();

        expect(screen.getByRole('checkbox', { name: 'Baste it.' }).getAttribute('aria-checked')).toBe('true');
        expect(spoken()).toEqual([]);
    });

    it('is sent to Done’s title once after Finish', async () => {
        await open();
        await press(/^Next step/u);
        await press(/^Next step/u);
        vi.mocked(AccessibilityInfo.sendAccessibilityEvent).mockClear();
        await press('Finish');

        expect(spoken()).toEqual(['All 3 steps done']);
    });

    it('goes to step 1’s words after Cook it again, from a session finished on step 3', async () => {
        await open();
        await press(/^Next step/u);
        await press(/^Next step/u);
        vi.useFakeTimers();
        await press('Finish');
        await settle(() => vi.advanceTimersByTime(DONE_SETTLE_MS + 50));
        await press('Cook it again');

        expect(spoken().at(-1)).toContain('Chop the onion.');
    });
});

describe('the page', () => {
    // A step opens at its first line because it is a new scroller.
    it('draws a new step in a new scroller', async () => {
        await open();
        const first = screen.getByTestId('cooking-step-column');

        await press(/^Next step/u);

        expect(screen.getByTestId('cooking-step-column')).not.toBe(first);
    });

    // A new page would mount the dock again, so its height would read 0 and a shown Undo could fall.
    it('keeps its dock when Finish draws Done', async () => {
        await open();
        await press(/^Next step/u);
        await press(/^Next step/u);
        const dock = screen.getByRole('navigation');

        await press('Finish');

        expect(screen.getByRole('navigation')).toBe(dock);
    });

    it('shows the coming step under the current one', async () => {
        await open();

        expect(screen.getAllByText(/Then step\s2/u).length).toBeGreaterThan(0);
        expect(plain(screen.getByRole('region', { name: 'Step\u00a01 of 3' }).textContent)).toContain(
            'Chop the onion.',
        );
    });

    it('keeps the name Next step when every line of the step is ticked', async () => {
        await open();
        await press(/^Next step/u);
        await settle(() => {
            fireEvent.click(screen.getByRole('checkbox', { name: 'Add the butter.' }));
        });
        await settle(() => {
            fireEvent.click(screen.getByRole('checkbox', { name: 'Stir well.' }));
        });

        const nav = within(screen.getByRole('navigation'));

        expect(nav.getByRole('button', { name: 'Next step, step 3' }).textContent).toBe('Next step');
        // Both rows stay: a tick moves nothing.
        expect(screen.getAllByRole('checkbox')).toHaveLength(2);
    });

    it('lays the calm ground over the whole width behind the Done dock', async () => {
        Object.assign(windowSize, { width: 1280, height: 800 });
        await open();
        await press(/^Next step/u);
        await press(/^Next step/u);
        await press('Finish');

        const groundOf = (testId: string) => getComputedStyle(screen.getByTestId(testId)).backgroundColor;

        expect(groundOf('cooking-beyond-dock')).toBe(groundOf('cooking-behind-dock'));
    });

    it('ends with the last words under the last step and one Finish button', async () => {
        await open();
        await press(/^Next step/u);
        await press(/^Next step/u);

        expect(screen.getAllByText('This is the last step.').length).toBeGreaterThan(0);
        expect(within(screen.getByRole('navigation')).getByRole('button', { name: 'Finish' })).toBeTruthy();
    });

    it('ends with Cook it again, quiet, before a filled Back to the recipe', async () => {
        await open();
        await press(/^Next step/u);
        await press(/^Next step/u);
        await press('Finish');

        const [again, back] = within(screen.getByRole('navigation')).getAllByRole('button');

        if (again === undefined || back === undefined) {
            throw new Error('Done draws two buttons');
        }

        expect([again.textContent, back.textContent]).toEqual(['Cook it again', 'Back to the recipe']);
        expect(getComputedStyle(pillOf(again)).backgroundColor).not.toBe(
            getComputedStyle(pillOf(back)).backgroundColor,
        );
    });

    // The header and the dock stand outside the swipe area, so a finger that slides on them moves no step.
    it.each([
        ['the header', () => screen.getByRole('button', { name: 'Exit cooking mode' })],
        ['the dock', () => screen.getByRole('navigation')],
    ])('does not move on a drag that starts on %s', async (_name, on) => {
        await open();
        await press(/^Next step/u);

        await dragLeft(on());

        expect(screen.getByRole('region', { name: 'Step\u00a02 of 3' })).toBeTruthy();
    });

    it('moves on a drag that starts on the step', async () => {
        await open();
        await press(/^Next step/u);

        await dragLeft(screen.getByRole('region', { name: 'Step\u00a02 of 3' }));

        expect(screen.getByRole('region', { name: 'Step\u00a03 of 3' })).toBeTruthy();
    });

    it('draws the coming step as words, never a control', async () => {
        await open();

        expect(screen.queryByRole('checkbox')).toBeNull();
        expect(screen.getAllByRole('button').map((button) => button.getAttribute('aria-label'))).toEqual([
            'Exit cooking mode',
            'Back to the recipe',
            'Next step, step 2',
        ]);
    });
});

describe('what a screen reader can reach on the page', () => {
    /** The nodes around `node` that are one accessibility element, so they hide it. */
    const hiding = (node: Element): readonly Element[] => {
        const found: Element[] = [];

        for (let parent = node.parentElement; parent !== null; parent = parent.parentElement) {
            if (parent.getAttribute('data-accessible') === 'true') {
                found.push(parent);
            }
        }

        return found;
    };

    it('stays so with the timer section open (KTD14)', async () => {
        const steps = [
            { stepNumber: 1, instruction: 'Roast for 20 min.', timerSeconds: 1200 },
            { stepNumber: 2, instruction: 'Add the butter. Stir well.', timerSeconds: 300 },
        ];
        render(screenOf('reach-open', steps), { wrapper: makeCookingWrapper().Wrapper });
        await settle();
        await settle();
        await press('Start 20 min');
        await press(/^Next step/u);

        await press(/Open\.$/u);

        expect(screen.getByRole('button', { name: 'Close' })).toBeTruthy();

        for (const control of [
            ...screen.getAllByRole('checkbox'),
            screen.getByRole('button', { name: 'Start 5 min' }),
        ]) {
            expect(hiding(control)).toEqual([]);
        }
    });

    it('is the step’s words, each tick box and the timer’s Start, with no element around them', async () => {
        const steps = [
            { stepNumber: 1, instruction: 'Roast for 20 min.', timerSeconds: 1200 },
            { stepNumber: 2, instruction: 'Add the butter. Stir well.' },
        ];
        render(screenOf('reach', steps), { wrapper: Wrapper });
        await settle();
        await settle();

        const words = screen.getByLabelText('Roast for 20 min.');
        expect(words.getAttribute('data-accessible')).toBe('true');
        expect(hiding(words)).toEqual([]);
        expect(hiding(screen.getByRole('button', { name: 'Start 20 min' }))).toEqual([]);

        await press(/^Next step/u);

        for (const box of screen.getAllByRole('checkbox')) {
            expect(hiding(box)).toEqual([]);
        }
    });
});

// The rule ends a step that has no timer. Where Start or the started line stands, it is the divider (R31).
describe('the rule under the step', () => {
    const TIMED = [
        { stepNumber: 1, instruction: 'Chop the onion.' },
        { stepNumber: 2, instruction: 'Roast for 40 min.', timerSeconds: 2400 },
    ];
    const rules = () =>
        [...screen.getByRole('region', { name: /^Step\s/u }).querySelectorAll<HTMLElement>('[aria-hidden]')].filter(
            (node) => resolvedStyle(node, 'height') === '1px',
        ).length;

    it('stands on a step with no timer, and not where Start or the started line stands', async () => {
        render(screenOf('first', TIMED), { wrapper: Wrapper });
        await settle();
        await settle();
        expect(rules()).toBe(1);

        await press(/^Next step/u);
        expect(rules()).toBe(0);

        await press(/^Start \d/u);
        expect(rules()).toBe(0);
    });
});
