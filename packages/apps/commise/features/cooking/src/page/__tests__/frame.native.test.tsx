/**
 * The page, its reading area and its ingredients column on native.
 *
 * Mutation lens: lose the busy state, drop the column's name, or lose a child, and a row fails.
 */
import { render, resolvedStyle } from '@commise/ui/testing/tamagui';
import { Text } from '@commise/ui/text';
import { cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { CookingBody } from '../CookingBody.native.js';
import { CookingAside } from '../CookingAside.native.js';
import { CookingPage } from '../CookingPage.native.js';
import { CookingReading } from '../CookingReading.js';

// jsdom measures no window: this one is a desktop until a row says other.
const viewport = vi.hoisted(() => ({ width: 1280, height: 800 }));

vi.mock('react-native', async (importOriginal) => {
    const actual = await importOriginal<typeof import('react-native')>();

    return {
        ...actual,
        useWindowDimensions: () => ({ ...actual.useWindowDimensions(), ...viewport }),
    };
});

afterEach(() => {
    cleanup();
    Object.assign(viewport, { width: 1280, height: 800 });
});

describe('CookingPage (native)', () => {
    it('is the main region around its children, busy while the recipe loads', () => {
        render(
            <CookingPage busy>
                <Text>body</Text>
            </CookingPage>,
        );
        const main = screen.getByRole('main');

        expect(main.textContent).toBe('body');
        expect(main.getAttribute('aria-busy')).toBe('true');
    });
});

describe('CookingReading (native)', () => {
    it('scrolls its areas', () => {
        const { container } = render(
            <CookingReading label="Step 2 of 6">
                <Text>words</Text>
            </CookingReading>,
        );

        expect(container.textContent).toBe('words');
        expect([...container.querySelectorAll('div')].some((div) => getComputedStyle(div).overflowY === 'auto')).toBe(
            true,
        );
    });
});

describe('CookingAside (native)', () => {
    it('is a named column around its children', () => {
        render(
            <CookingAside label="Ingredients" scrollerLabel="Ingredient list">
                <Text>flour</Text>
            </CookingAside>,
        );

        expect(screen.getByRole('complementary', { name: 'Ingredients' }).textContent).toBe('flour');
    });
});

describe('CookingBody (native)', () => {
    it('stands the recipe column beside the rest on a desktop, with space above the step', () => {
        render(
            <CookingBody>
                <Text>step</Text>
                <Text>ingredients</Text>
            </CookingBody>,
        );
        const column = screen.getByText('step').closest('[data-testid="cooking-step-column"]') ?? document.body;

        expect(resolvedStyle(column.parentElement ?? document.body, 'flexDirection')).toBe('row');
        expect(resolvedStyle(column, 'width')).toBe('704px');
        expect(resolvedStyle(column, 'paddingTop')).toBe('20px');
        expect(screen.getByText('ingredients').closest('[data-testid="cooking-step-column"]')).toBeNull();
    });

    it.each([
        ['a phone is a column with no fixed width', 390, 844, 'column', ''],
        ['a phone sideways is a row at 62%', 844, 390, 'row', '62%'],
    ])('%s', (_name, width, height, direction, columnWidth) => {
        Object.assign(viewport, { width, height });
        render(
            <CookingBody>
                <Text>step</Text>
            </CookingBody>,
        );
        const column = screen.getByTestId('cooking-step-column');

        expect(resolvedStyle(column.parentElement ?? document.body, 'flexDirection')).toBe(direction);
        expect(column.style.width || resolvedStyle(column, 'width').replace('auto', '')).toBe(columnWidth);
    });
});
