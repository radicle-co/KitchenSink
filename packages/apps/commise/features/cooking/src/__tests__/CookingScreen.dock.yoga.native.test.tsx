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
import { View } from 'tamagui';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { CookingTimerDock } from '../CookingTimerDock.native.js';
import { CookingDock } from '../page/CookingDock.native.js';
import { CookingDockActions } from '../page/CookingDockActions.native.js';

const env = vi.hoisted(() => ({ width: 390, height: 844, fontScale: 1 }));

vi.mock('react-native', async (importOriginal) => {
    const actual = await importOriginal<typeof import('react-native')>();

    return {
        ...actual,
        useWindowDimensions: () => ({ ...actual.useWindowDimensions(), ...env }),
    };
});

afterEach(() => {
    cleanup();
    Object.assign(env, { width: 390, height: 844, fontScale: 1 });
});

/** The dock with a timer section, its one row a plain box: a real row clamps its figure, which the helper lacks. */
const layOutDock = (window: typeof env) => {
    Object.assign(env, window);
    renderWithTamagui(
        <CookingDock ground="paperRaised">
            <CookingTimerDock>
                <View testID="row" height={48} />
            </CookingTimerDock>
            <CookingDockActions
                quiet={{ label: 'Back', accessibilityLabel: 'Back to step 1', icon: 'chevronLeft', onPress: vi.fn() }}
                primary={{ label: 'Next step', accessibilityLabel: 'Next step, step 3', onPress: vi.fn() }}
                disabled={false}
            />
        </CookingDock>,
        'light',
        window.fontScale,
    );

    return layOutPage(screen.getByTestId('cooking-foot'), { width: env.width });
};

describe('the dock in the Yoga engine', () => {
    it('starts a timer row 16 from each edge of a phone upright', () => {
        const row = layOutDock({ width: 390, height: 844, fontScale: 1 })(screen.getByTestId('row'));

        expect({ left: row.left, right: row.left + row.width }).toEqual({ left: 16, right: 374 });
    });

    it('stands the timer section beside Back and Next step on a phone sideways', () => {
        const boxOf = layOutDock({ width: 844, height: 390, fontScale: 1 });
        const row = boxOf(screen.getByTestId('row'));
        const pair = boxOf(screen.getByRole('navigation'));

        expect(pair.left).toBeGreaterThanOrEqual(row.left + row.width);
        expect(pair.top).toBeLessThan(row.top + row.height);
        expect(pair.left + pair.width).toBeLessThanOrEqual(844);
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
