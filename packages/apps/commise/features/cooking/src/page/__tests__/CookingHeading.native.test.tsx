/**
 * The page's header on native: Exit, the steps button and the Ingredients button, in words that fit the room.
 *
 * Mutation lens: name a place button by words it does not show, keep the Ingredients word where it cannot fit, keep
 * Ingredients beside an ingredients column, or drop the expanded state, and a row fails.
 */
import { render, resolvedStyle } from '@commise/ui/testing/tamagui';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { CookingHeading, type CookingHeadingProps } from '../CookingHeading.native.js';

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

const viewport = vi.hoisted(() => ({ width: 390, height: 844 }));

vi.mock('react-native', async (importOriginal) => {
    const actual = await importOriginal<typeof import('react-native')>();

    return {
        ...actual,
        useWindowDimensions: () => ({ ...actual.useWindowDimensions(), ...viewport }),
    };
});

const sizeWindow = (width: number, height: number): void => {
    Object.assign(viewport, { width, height });
};

afterEach(() => {
    cleanup();
    sizeWindow(390, 844);
});

describe('CookingHeading', () => {
    it('says that the steps list is open', () => {
        const { place } = view();
        render(<CookingHeading {...view({ place: place && { ...place, expanded: true } })} />);

        expect(screen.getByRole('button', { name: 'Step 2 of 6, all steps' }).getAttribute('aria-expanded')).toBe(
            'true',
        );
    });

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

    it('draws only Exit while there is no place to name', () => {
        sizeWindow(390, 844);
        render(<CookingHeading exit={view().exit} />);

        expect(screen.getAllByRole('button')).toHaveLength(1);
    });
});

describe('the header’s room (native)', () => {
    it('pads its sides, and draws the large snug buttons', () => {
        Object.assign(viewport, { fontScale: 2 });
        const { container } = render(<CookingHeading {...view()} />);
        const [exit] = screen.getAllByRole('button');

        expect([...container.querySelectorAll('div')].map((div) => resolvedStyle(div, 'paddingLeft'))).toContain(
            '16px',
        );
        expect([...exit!.querySelectorAll('div')].map((div) => getComputedStyle(div).minHeight)).toContain('64px');
        Object.assign(viewport, { fontScale: 1 });
    });
});
