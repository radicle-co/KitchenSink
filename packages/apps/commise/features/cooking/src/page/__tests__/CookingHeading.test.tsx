/**
 * The page's header on web: Exit, the steps button and the Ingredients button, in words that fit the room.
 *
 * Mutation lens: name a place button by words it does not show, keep the Ingredients word where it cannot fit, keep
 * Ingredients beside an ingredients column, or drop the expanded state, and a row fails.
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { CookingHeading, type CookingHeadingProps } from '../CookingHeading.js';

const view = (over: Partial<CookingHeadingProps> = {}): CookingHeadingProps => ({
    exit: { label: 'Exit', name: 'Exit cooking mode', onPress: vi.fn() },
    place: {
        labels: ['Step 2 of 6', '2 of 6'],
        names: ['Step 2 of 6, all steps', '2 of 6, all steps'],
        expanded: false,
        onPress: vi.fn(),
    },
    ingredients: { label: 'Ingredients', expanded: false, onPress: vi.fn() },
    ...over,
});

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

describe('CookingHeading', () => {
    it('names each button and reports its press', () => {
        sizeWindow(390, 844);
        const props = view();
        render(<CookingHeading {...props} />);

        fireEvent.click(screen.getByRole('button', { name: 'Exit cooking mode' }));
        fireEvent.click(screen.getByRole('button', { name: 'Step 2 of 6, all steps' }));
        const ingredients = screen.getByRole('button', { name: 'Ingredients' });
        fireEvent.click(ingredients);

        expect(props.exit.onPress).toHaveBeenCalledTimes(1);
        expect(props.place?.onPress).toHaveBeenCalledTimes(1);
        expect(props.ingredients?.onPress).toHaveBeenCalledTimes(1);
        expect(ingredients.getAttribute('aria-expanded')).toBe('false');
        expect(ingredients.textContent).toBe('Ingredients');
    });

    it('shows the short place with its own name, and signs alone, where the words do not fit', () => {
        sizeWindow(240, 568);
        render(<CookingHeading {...view()} />);

        expect(screen.getByRole('button', { name: '2 of 6, all steps' }).textContent).toBe('2 of 6');
        expect(screen.getByRole('button', { name: 'Ingredients' }).textContent).toBe('');
        expect(screen.getByRole('button', { name: 'Exit cooking mode' }).textContent).toBe('');
    });

    it('says Exit in words and drops Ingredients beside an ingredients column', () => {
        sizeWindow(1280, 800);
        render(<CookingHeading {...view()} />);

        expect(screen.getByRole('button', { name: 'Exit cooking mode' }).textContent).toBe('Exit');
        expect(screen.queryByRole('button', { name: 'Ingredients' })).toBeNull();
    });

    it('says that the steps list is open', () => {
        sizeWindow(390, 844);
        const { place } = view();
        render(<CookingHeading {...view({ place: place && { ...place, expanded: true } })} />);

        expect(screen.getByRole('button', { name: 'Step 2 of 6, all steps' }).getAttribute('aria-expanded')).toBe(
            'true',
        );
    });

    it('draws only Exit while there is no place to name', () => {
        sizeWindow(390, 844);
        render(<CookingHeading exit={view().exit} />);

        expect(screen.getAllByRole('button')).toHaveLength(1);
    });
});

describe('the header’s buttons', () => {
    it('are the large snug size', () => {
        render(<CookingHeading {...view()} />);

        for (const button of screen.getAllByRole('button')) {
            expect(button.className).toContain('min-h-[max(52px,1.5rem+16px)]');
        }
    });
});
