/**
 * The dock and its two buttons on web.
 *
 * Mutation lens: swap the two buttons, drop a name, keep a press while disabled, paint the wrong ground, or lose the foot's
 * id, and a row fails.
 */
import { surfaceToneClass } from '@commise/ui/surface-tone';
import { createFocusRequestStore, FocusRequestProvider } from '@commise/ui/focus-request';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { COOKING_FOOT_ID } from '../../CookingFootInsets.js';
import { COOKING_FORWARD_FOCUS_ID } from '../../cookingFocusIds.js';
import { CookingDock } from '../CookingDock.js';
import { CookingDockActions } from '../CookingDockActions.js';

const foot = vi.hoisted(() => ({ ref: vi.fn() }));

vi.mock('../../CookingFootInsets.js', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../CookingFootInsets.js')>()),
    useFootRef: () => foot.ref,
}));

const sizeWindow = (width: number, height: number): void => {
    Object.assign(window, { innerWidth: width, innerHeight: height });
    act(() => {
        window.dispatchEvent(new Event('resize'));
    });
};

afterEach(() => {
    cleanup();
    sizeWindow(1024, 768);
});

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
        fireEvent.click(back);
        fireEvent.click(next);
        expect(props.quiet.onPress).toHaveBeenCalledTimes(1);
        expect(props.primary.onPress).toHaveBeenCalledTimes(1);
    });

    it('presses nothing while disabled', () => {
        const props = pair({ disabled: true });
        render(<CookingDockActions {...props} />);

        fireEvent.click(screen.getByRole('button', { name: 'Next step' }));
        fireEvent.click(screen.getByRole('button', { name: 'Back to step 1' }));

        expect(props.primary.onPress).not.toHaveBeenCalled();
        expect(props.quiet.onPress).not.toHaveBeenCalled();
    });

    it('draws the glyphs only where the pair still stands in one row', () => {
        sizeWindow(390, 844);
        const { container, rerender } = render(<CookingDockActions {...pair()} />);

        expect(container.querySelectorAll('svg')).toHaveLength(2);

        // A window of 200 has no room for the two words and their glyphs.
        sizeWindow(200, 568);
        rerender(<CookingDockActions {...pair()} />);

        expect(container.querySelectorAll('svg')).toHaveLength(0);
    });

    it('shows the short words where the full ones have no row, as its name', () => {
        sizeWindow(150, 568);
        render(
            <CookingDockActions
                quiet={pair().quiet}
                primary={{ label: 'Back to the recipe', shortLabel: 'Back to recipe', onPress: vi.fn() }}
            />,
        );

        expect(screen.getByRole('button', { name: 'Back to recipe' }).textContent).toBe('Back to recipe');
    });

    it('gives the button for the step forward the focus the store asks for', () => {
        const store = createFocusRequestStore();
        render(
            <FocusRequestProvider store={store}>
                <CookingDockActions {...pair()} />
            </FocusRequestProvider>,
        );

        act(() => {
            store.request(COOKING_FORWARD_FOCUS_ID);
        });

        expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Next step' }));
    });
});

describe('CookingDock', () => {
    it('is the foot of the page, on the surface it is handed, around its children', () => {
        const { container } = render(
            <CookingDock ground="paperRaised">
                <p>section</p>
            </CookingDock>,
        );
        const foot = container.querySelector(`#${COOKING_FOOT_ID}`);

        expect(foot?.textContent).toBe('section');
        // The tone's own class states the fill, the focus ring and the press fill together.
        expect(foot?.className).toContain(surfaceToneClass('paperRaised'));
    });

    it('is one row on every sideways page, whatever the text size, as on native', () => {
        const { container } = render(<CookingDock ground="paperRaised">x</CookingDock>);

        expect(container.querySelector(`#${COOKING_FOOT_ID}`)?.firstElementChild?.className).toContain(
            '[@media(min-width:640px)_and_(max-height:416px)]:flex-row',
        );
    });

    it('keeps the pair of buttons at least 340 wide sideways', () => {
        render(<CookingDockActions {...pair()} />);

        expect(screen.getByRole('navigation').className).toContain(
            '[@media(min-width:640px)_and_(max-height:416px)]:min-w-[340px]',
        );
    });

    it('hands the foot it draws to the snackbar’s measure', () => {
        const { container } = render(<CookingDock ground="paperRaised">x</CookingDock>);

        expect(foot.ref).toHaveBeenCalledWith(container.querySelector(`#${COOKING_FOOT_ID}`));
    });

    it('is raised paper while nothing rings', () => {
        const { container } = render(<CookingDock ground="paperRaised">x</CookingDock>);

        expect(container.querySelector(`#${COOKING_FOOT_ID}`)?.className).toContain('bg-paper-raised');
    });
});

describe('the dock’s edge', () => {
    it('casts its shadow up, with the raised card’s line on top', () => {
        const { container } = render(<CookingDock ground="paperRaised">x</CookingDock>);
        const classes = container.querySelector(`#${COOKING_FOOT_ID}`)?.className.split(' ');

        expect(classes).toEqual(expect.arrayContaining(['shadow-up', 'border-t', 'border-raised-edge']));
        expect(classes).not.toContain('shadow-lg');
    });
});

describe('the dock and its pair', () => {
    it('stands above a scroller, which is positioned', () => {
        const { container } = render(<CookingDock ground="paperRaised">x</CookingDock>);

        expect(container.firstElementChild?.className.split(' ')).toContain('relative');
    });

    it('never squeezes the forward label: its box keeps its own width, and takes its own row', () => {
        render(<CookingDockActions {...pair()} />);
        const box =
            (screen.getByRole('button', { name: 'Next step' }).parentElement ?? document.body).parentElement ??
            document.body;

        expect(box.className).toBe('flex max-w-full shrink-0 grow basis-auto flex-col');
        expect(box.parentElement?.className).toContain('min-[1024px]:min-[62rem]:col-start-2');
    });

    it('draws both at the large snug size', () => {
        render(<CookingDockActions {...pair()} />);

        for (const button of screen.getAllByRole('button')) {
            expect(button.className).toContain('min-h-[max(52px,1.5rem+16px)]');
        }
    });
});
