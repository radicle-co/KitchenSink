/**
 * The dock and its two buttons on web.
 *
 * Mutation lens: swap the two buttons, drop a name, keep a press while disabled, paint the wrong ground, or lose the foot's
 * id, and a row fails.
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { COOKING_FOOT_ID } from '../../CookingFootInsets.js';
import { CookingDock } from '../CookingDock.js';
import { CookingDockActions } from '../CookingDockActions.js';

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

    it('presses nothing while disabled', () => {
        const props = pair({ disabled: true });
        render(<CookingDockActions {...props} />);

        fireEvent.click(screen.getByRole('button', { name: 'Next step' }));

        expect(props.primary.onPress).not.toHaveBeenCalled();
    });
});

describe('CookingDock', () => {
    it('is the foot of the page, on the ground it is handed, around its children', () => {
        const { container } = render(
            <CookingDock ground="ringing">
                <p>section</p>
            </CookingDock>,
        );
        const foot = container.querySelector(`#${COOKING_FOOT_ID}`);

        expect(foot?.textContent).toBe('section');
        expect(foot?.className).toContain('bg-ringing');
    });

    it('is one row on every sideways page, whatever the text size, as on native', () => {
        const { container } = render(<CookingDock ground="paperRaised">x</CookingDock>);

        expect(container.querySelector(`#${COOKING_FOOT_ID}`)?.className).toContain(
            '[@media(min-width:640px)_and_(max-height:416px)]:flex-row',
        );
    });

    it('is raised paper while nothing rings', () => {
        const { container } = render(<CookingDock ground="paperRaised">x</CookingDock>);

        expect(container.querySelector(`#${COOKING_FOOT_ID}`)?.className).toContain('bg-paper-raised');
    });
});
