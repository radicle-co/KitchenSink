import { render } from '@commise/ui/testing/tamagui';
import { act, cleanup, renderHook, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const facts = vi.hoisted(() => ({ libraryYields: false, dishOpen: true, low: true, atTop: true }));

vi.mock('@commise/features-cooking/home', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@commise/features-cooking/home')>()),
    useDishOpen: () => facts.dishOpen,
}));
vi.mock('@commise/features-recipes/widget', () => ({ useHomeCreateEntryYields: () => facts.libraryYields }));
vi.mock('@commise/features-recipes', () => ({
    RecipeCreateButton: ({ yielded }: { readonly yielded: boolean }) =>
        yielded ? null : <button type="button">New recipe</button>,
}));
vi.mock('@commise/ui/short-window', () => ({ isShortWindow: () => facts.low }));
vi.mock('@commise/ui/scroll-host', () => ({ useScrollHost: () => ({ atTop: facts.atTop }) }));

const { HomeCreateButton, PageScrollsContext, usePageScrolls } =
    await import('../../../src/components/home/HomeCreateButton.js');

const button = (): HTMLElement | null => screen.queryByRole('button', { name: 'New recipe' });

const draw = (pageScrolls = true): void => {
    render(
        <PageScrollsContext value={pageScrolls}>
            <HomeCreateButton onCreateRecipe={() => {}} />
        </PageScrollsContext>,
    );
};

const layout = (height: number) => ({ nativeEvent: { layout: { x: 0, y: 0, width: 390, height } } });

describe('HomeCreateButton (mobile, D4)', () => {
    afterEach(() => {
        cleanup();
        Object.assign(facts, { libraryYields: false, dishOpen: true, low: true, atTop: true });
    });

    it('is away at rest on a low window while a dish is open', () => {
        draw();

        expect(button()).toBeNull();
    });

    it.each([
        ['no dish is open', { dishOpen: false }],
        ['the window is not low', { low: false }],
        ['the cook has scrolled', { atTop: false }],
    ])('shows when %s', (_case, change) => {
        Object.assign(facts, change);
        draw();

        expect(button()).not.toBeNull();
    });

    it('shows when the page fits the scroller', () => {
        draw(false);

        expect(button()).not.toBeNull();
    });

    it('still steps aside where the library says so', () => {
        Object.assign(facts, { libraryYields: true, dishOpen: false });
        draw();

        expect(button()).toBeNull();
    });

    it('says the page scrolls until both heights are known, then compares them', () => {
        const { result } = renderHook(() => usePageScrolls());

        expect(result.current.scrolls).toBe(true);

        act(() => {
            result.current.measure.onContentSizeChange(390, 500);
        });
        expect(result.current.scrolls).toBe(true);

        act(() => {
            result.current.measure.onLayout(layout(700));
        });
        expect(result.current.scrolls).toBe(false);

        act(() => {
            result.current.measure.onContentSizeChange(390, 900);
        });
        expect(result.current.scrolls).toBe(true);
    });
});
