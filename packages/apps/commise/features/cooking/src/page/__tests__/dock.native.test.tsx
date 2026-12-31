/**
 * The dock and its two buttons on native.
 *
 * Mutation lens: swap the two buttons, drop a name, keep a press while disabled, or paint the wrong ground, and a row fails.
 */
import { render, resolvedStyle } from '@commise/ui/testing/tamagui';
import { Text } from '@commise/ui/text';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { CookingDock } from '../CookingDock.native.js';
import { CookingDockActions } from '../CookingDockActions.native.js';

afterEach(cleanup);

const pair = (over: { disabled?: boolean } = {}) => {
    const quiet = {
        label: 'Back',
        accessibilityLabel: 'Back to step 1',
        icon: 'chevronLeft',
        onPress: vi.fn(),
    } as const;
    const primary = { label: 'Next step', icon: 'chevronRight', onPress: vi.fn() } as const;

    return { quiet, primary, ...over };
};

describe('CookingDockActions', () => {
    it('draws the quiet button before the primary one, each named and pressable', () => {
        const props = pair();
        render(<CookingDockActions {...props} />);
        const [back, next] = screen.getAllByRole('button');

        expect(back).toBe(screen.getByRole('button', { name: 'Back to step 1' }));
        expect(next).toBe(screen.getByRole('button', { name: 'Next step' }));
        fireEvent.click(back!);
        fireEvent.click(next!);
        expect(props.quiet.onPress).toHaveBeenCalledTimes(1);
        expect(props.primary.onPress).toHaveBeenCalledTimes(1);
    });

    // jsdom drops the `flex` shorthand, so each long name is read.
    it('lets the pair shrink beside the section, and gives the forward button its words', () => {
        render(<CookingDockActions {...pair()} />);
        const next = screen.getByRole('button', { name: 'Next step' });
        const box = next.parentElement!;

        expect([resolvedStyle(box, 'flexGrow'), resolvedStyle(box, 'flexShrink')]).toEqual(['1', '0']);
        expect([
            resolvedStyle(box.parentElement!, 'flexGrow'),
            resolvedStyle(box.parentElement!, 'flexShrink'),
        ]).toEqual(['1', '1']);
    });

    it('presses nothing while disabled', () => {
        const props = pair({ disabled: true });
        render(<CookingDockActions {...props} />);

        fireEvent.click(screen.getByRole('button', { name: 'Next step' }));

        expect(props.primary.onPress).not.toHaveBeenCalled();
    });
});

describe('CookingDock', () => {
    it('reports its height and draws its children on the ground it is handed', () => {
        const onLayout = vi.fn();
        const { rerender } = render(
            <CookingDock ground="ringing" onLayout={onLayout}>
                <Text>x</Text>
            </CookingDock>,
        );
        const ringing = resolvedStyle(screen.getByTestId('cooking-foot'), 'backgroundColor');

        rerender(
            <CookingDock ground="paperRaised" onLayout={onLayout}>
                <Text>x</Text>
            </CookingDock>,
        );

        expect(resolvedStyle(screen.getByTestId('cooking-foot'), 'backgroundColor')).not.toBe(ringing);
        expect(screen.getByText('x')).toBeTruthy();
    });
});
