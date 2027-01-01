/**
 * The native dock in the real Yoga engine (`specs/008-cooking-mode/plan.md` section 11): where a timer row and the two buttons stand, on a phone
 * upright, a phone sideways and a narrow phone with large text.
 *
 * Mutation lens: draw the timer rows outside the dock's frame, give the timer dock a side space of its own, stack the
 * section above the buttons sideways, or let one of two buttons run past the edge, and a row fails.
 */
import { renderWithTamagui } from '@commise/ui/testing/tamagui';
import { layOutPage } from '@commise/ui/testing/yoga-page-layout';
import { cleanup, screen, within } from '@testing-library/react';
import type { FC } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { makeCookingWrapper } from '../__fixtures__/makeCookingWrapper.native.js';
import { cookingDockElement } from '../cookingDockElement.js';
import { makeRunning } from '../timerSection/__fixtures__/makeSectionTimers.js';
import type { FinishQuestionProps } from '../timerSection/sectionProps.js';
import { createFocusRequestStore } from '@commise/ui/focus-request';
import { useTimerSection } from '../timerSection/useTimerSection.js';
import { createTimerStore } from '../timer/timerStore.js';
import { View } from 'tamagui';

import { DockOpenFoot } from '../page/DockOpenFoot.native.js';
import { DockOpenRow } from '../page/DockOpenRow.native.js';
import { DockOpenSection } from '../page/DockOpenSection.native.js';
import { DockSurface } from '../page/DockSurface.native.js';

const env = vi.hoisted(() => ({ width: 390, height: 844, fontScale: 1 }));

vi.mock('react-native', async (importOriginal) => {
    const actual = await importOriginal<typeof import('react-native')>();

    return {
        ...actual,
        useWindowDimensions: () => ({ ...actual.useWindowDimensions(), ...env }),
    };
});

// The Yoga helper cannot lay out the real bar (an absolute line, `alignContent`), so a box stands for it. It takes the
// side space the section gives the bar, so the place of the bar on the page is still the section's and the dock's.
vi.mock('../timerSection/TimerBar.native.js', async () => {
    const { View } = await import('tamagui');

    return {
        TimerBar: ({ edges }: { readonly edges: { readonly side: number } }) => (
            <View testID="bar-row" height={48} marginHorizontal={edges.side} />
        ),
    };
});

afterEach(() => {
    cleanup();
    Object.assign(env, { width: 390, height: 844, fontScale: 1 });
});

const focus = createFocusRequestStore();

/** The session screen's dock, with the real closed section over one running timer. */
const Dock: FC = () => {
    const room = { width: env.width, height: env.height, scale: env.fontScale };
    const section = useTimerSection({
        recipeId: 'r1',
        recipeOf: () => undefined,
        language: 'en',
        locale: 'en-US',
        press: 'tap',
        room,
        focus,
        focusAfterGone: () => undefined,
        step: { stepIndex: 0, lines: [], timerSeconds: undefined, stepDigest: 'd' },
    });

    return cookingDockElement(
        {
            section,
            space: {
                room,
                ...(asked === undefined
                    ? {}
                    : {
                          question: {
                              words: asked.words,
                              back: asked.back.label,
                              stop: asked.stop.label,
                              keep: asked.keep.label,
                          },
                      }),
            },
            layout: undefined,
            question: asked,
            actions: {
                quiet: { label: 'Back', accessibilityLabel: 'Back to step 1', icon: 'chevronLeft', onPress: vi.fn() },
                primary: { label: 'Next step', accessibilityLabel: 'Next step, step 3', onPress: vi.fn() },
            },
        },
        undefined,
    );
};

/** The Finish question of the next dock, where a row asks it. */
let asked: FinishQuestionProps | undefined;

const layOutDock = (window: typeof env, timers = [makeRunning()]) => {
    Object.assign(env, window);
    const { Wrapper } = makeCookingWrapper(createTimerStore({ timers, undo: [] }));
    renderWithTamagui(
        <Wrapper>
            <Dock />
        </Wrapper>,
        'light',
        window.fontScale,
    );

    return layOutPage(screen.getByTestId('cooking-foot'), { width: env.width });
};

describe('the dock in the Yoga engine', () => {
    it('starts the timer row 16 from each edge of a phone upright', () => {
        const row = layOutDock({ width: 390, height: 844, fontScale: 1 })(screen.getByTestId('bar-row'));

        expect({ left: row.left, right: row.left + row.width }).toEqual({ left: 16, right: 374 });
    });

    it('stands the timer section beside Back and Next step on a phone sideways', () => {
        const boxOf = layOutDock({ width: 844, height: 390, fontScale: 1 });
        const row = boxOf(screen.getByTestId('bar-row'));
        const pair = boxOf(screen.getByRole('navigation'));

        expect(pair.left).toBeGreaterThanOrEqual(row.left + row.width);
        expect(pair.top).toBeLessThan(row.top + row.height);
        expect(pair.left + pair.width).toBeLessThanOrEqual(844);
    });

    it('keeps an open section no higher than the dock, with the buttons 32 beside it at the bottom', () => {
        Object.assign(env, { width: 844, height: 390 });
        renderWithTamagui(
            <DockSurface ground="paperRaised" maxHeight={226}>
                <DockOpenRow>
                    <DockOpenSection width={420}>
                        <View testID="rows" height={307} flexShrink={1} />
                    </DockOpenSection>
                    <DockOpenFoot>
                        <View testID="pair" height={52} />
                    </DockOpenFoot>
                </DockOpenRow>
            </DockSurface>,
            'light',
        );
        const boxOf = layOutPage(screen.getByTestId('cooking-foot'), { width: env.width });
        const section = boxOf(screen.getByTestId('cooking-open-section'));
        const rows = boxOf(screen.getByTestId('rows'));
        const pair = boxOf(screen.getByTestId('pair'));
        const dock = boxOf(screen.getByTestId('cooking-foot'));

        expect(dock.height).toBeLessThanOrEqual(226);
        expect(rows.top + rows.height).toBeLessThanOrEqual(dock.top + dock.height);
        expect(pair.left - (section.left + section.width)).toBe(32);
        expect(dock.top + dock.height - (pair.top + pair.height)).toBe(12);
    });

    it('starts Back 24 from the edge of a sideways phone with no timer', () => {
        const boxOf = layOutDock({ width: 844, height: 390, fontScale: 1 }, []);

        expect(boxOf(screen.getByRole('navigation')).left).toBe(24);
    });

    it.each([
        [844, 390, 424, 340],
        [1280, 800, 640, 512],
    ])('gives the closed bar its width beside the buttons at %i by %i', (width, height, bar, pair) => {
        const boxOf = layOutDock({ width, height, fontScale: 1 });

        expect(boxOf(screen.getByTestId('bar-row')).width).toBe(bar);
        expect(boxOf(screen.getByRole('navigation')).width).toBe(pair);
    });

    it.each([
        [844, 390, 424, 340],
        [1280, 800, 640, 512],
    ])('leaves the bar its width beside the Finish question at %i by %i', (width, height, bar, question) => {
        const words = 'One timer still running: the roast in the oven, with twelve minutes left on it';
        const answer = (label: string) => ({ label, onPress: vi.fn() });
        asked = { words, back: answer('Back'), stop: answer('Stop it'), keep: answer('Keep it running') };
        const boxOf = layOutDock({ width, height, fontScale: 1 });
        asked = undefined;

        expect(boxOf(screen.getByTestId('bar-row')).width).toBe(bar);
        expect(boxOf(screen.getByTestId('finish-question')).width).toBe(question);
    });

    it('fills the rows of the Finish question on a 320 phone at 200% text (D219)', () => {
        const answer = (label: string) => ({ label, onPress: vi.fn() });
        asked = {
            words: '1 timer still running',
            back: answer('Back'),
            stop: answer('Stop it'),
            keep: answer('Keep it'),
        };
        const boxOf = layOutDock({ width: 320, height: 568, fontScale: 2 });
        asked = undefined;

        const question = boxOf(screen.getByTestId('finish-question'));
        const [back, stop, keep] = ['Back', 'Stop it', 'Keep it'].map((name) =>
            boxOf(screen.getByRole('button', { name })),
        );

        expect(back!.width).toBe(question.width);
        expect(stop!.top).toBe(keep!.top);
        expect(stop!.left).toBe(question.left);
        expect(keep!.left + keep!.width).toBe(question.left + question.width);
    });

    it('keeps both buttons whole inside a 320 phone at 125% text', () => {
        const boxOf = layOutDock({ width: 320, height: 568, fontScale: 1.25 });
        const buttons = within(screen.getByRole('navigation')).getAllByRole('button');

        expect(buttons).toHaveLength(2);

        for (const button of buttons) {
            const box = boxOf(button);

            expect(box.width).toBeGreaterThan(0);
            expect(box.left).toBeGreaterThanOrEqual(0);
            expect(box.left + box.width).toBeLessThanOrEqual(320);
        }
    });
});
