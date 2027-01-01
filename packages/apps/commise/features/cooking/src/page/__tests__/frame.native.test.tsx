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
import { CookingReading } from '../CookingReading.native.js';
import { ComingBelow } from '../ComingBelow.native.js';
import { ComingBeside } from '../ComingBeside.native.js';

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
        expect(resolvedStyle(screen.getByText('flour').parentElement ?? document.body, 'paddingTop')).toBe('32px');
    });
});

describe('the row of the page (native)', () => {
    const page = () =>
        render(
            <CookingBody>
                <CookingReading label="Step 2 of 6">
                    <Text>step</Text>
                    <ComingBelow>
                        <Text>below</Text>
                    </ComingBelow>
                </CookingReading>
                <ComingBeside label="Coming steps">
                    <Text>beside</Text>
                </ComingBeside>
            </CookingBody>,
        );
    const column = () => screen.getByTestId('cooking-step-column');

    it.each([
        ['a phone is a column with no fixed width', 390, 844, 'column', '', 'below'],
        ['a phone sideways is a row at 62%, the coming steps beside', 844, 390, 'row', '62%', 'beside'],
        ['a desktop keeps the recipe column, the coming steps under the step', 1280, 800, 'row', '704px', 'below'],
    ])('%s', (_name, width, height, direction, columnWidth, coming) => {
        Object.assign(viewport, { width, height });
        page();

        expect(resolvedStyle(column().parentElement ?? document.body, 'flexDirection')).toBe(direction);
        expect(column().style.width || resolvedStyle(column(), 'width').replace('auto', '')).toBe(columnWidth);
        expect(screen.queryByText('below') === null).toBe(coming !== 'below');
        expect(screen.queryByText('beside') === null).toBe(coming !== 'beside');
    });

    it('leaves the space above the step inside the scroller', () => {
        page();

        expect(resolvedStyle(screen.getByText('step').parentElement ?? document.body, 'paddingTop')).toBe('20px');
        // The box fills the scroller, so a calm ground after the step reaches the dock.
        expect(resolvedStyle(screen.getByText('step').parentElement ?? document.body, 'flexGrow')).toBe('1');
    });
});
