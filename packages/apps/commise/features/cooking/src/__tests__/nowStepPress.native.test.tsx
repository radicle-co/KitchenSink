/**
 * A held tickable line shrinks, like every house control.
 *
 * Mutation lens: draw the row as a bare pressable, and the row fails.
 */
import { PRESS_SCALE } from '@commise/ui/press-scale';
import { pressScaleOf, render } from '@commise/ui/testing/tamagui';
import { cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-native', async (importOriginal) => {
    const actual = await importOriginal<typeof import('react-native')>();
    const { pressedPressable } = await import('@commise/ui/testing/pressed-pressable');

    return { ...actual, Pressable: pressedPressable(actual, () => true) };
});

import { NowStepLine } from '../page/NowStepLine.native.js';

afterEach(cleanup);

describe('a held tickable line', () => {
    it('shrinks, still a checkbox with its state', () => {
        render(
            <NowStepLine
                line={{ text: 'Stir.', current: true, focus: false, ticked: true, time: undefined }}
                stepCount={4}
                onToggle={vi.fn()}
            />,
        );

        const row = screen.getByRole('checkbox', { name: 'Stir.' });

        expect(pressScaleOf(row)).toBe(String(PRESS_SCALE));
        expect(row.getAttribute('aria-checked')).toBe('true');
    });
});
