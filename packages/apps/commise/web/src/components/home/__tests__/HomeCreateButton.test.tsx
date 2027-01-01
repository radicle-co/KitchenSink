import type { ScrollHostApi } from '@commise/ui/scroll-host';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const facts = vi.hoisted(() => ({ libraryYields: false, dishOpen: true, low: true, atTop: true, pageHeight: 3000 }));

vi.mock('@commise/features-cooking/home', async (importOriginal) => ({
    createButtonAway: (await importOriginal<typeof import('@commise/features-cooking/home')>()).createButtonAway,
    useDishOpen: () => facts.dishOpen,
}));
vi.mock('@commise/features-recipes/widget', () => ({ useHomeCreateEntryYields: () => facts.libraryYields }));
vi.mock('@commise/features-recipes', () => ({
    RecipeCreateButton: ({ yielded }: { readonly yielded: boolean }) =>
        yielded ? null : <button type="button">New recipe</button>,
}));
vi.mock('@commise/ui/media-query', () => ({ useMediaQuery: () => facts.low }));
vi.mock('@commise/ui/scroll-host', () => ({ useScrollHost: () => ({ atTop: facts.atTop }) as ScrollHostApi }));

const { HomeCreateButton } = await import('../HomeCreateButton');

const button = (): HTMLElement | null => screen.queryByRole('button', { name: 'New recipe' });

const draw = (): void => {
    vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockImplementation(() => facts.pageHeight);
    render(<HomeCreateButton onCreateRecipe={() => {}} />);
};

describe('HomeCreateButton (web, D4)', () => {
    afterEach(() => {
        cleanup();
        vi.restoreAllMocks();
        Object.assign(facts, { libraryYields: false, dishOpen: true, low: true, atTop: true, pageHeight: 3000 });
    });

    it('is away at rest on a low window while a dish is open', () => {
        draw();

        expect(button()).toBeNull();
    });

    it.each([
        ['no dish is open', { dishOpen: false }],
        ['the window is not low', { low: false }],
        ['the cook has scrolled', { atTop: false }],
        ['the page fits in the window', { pageHeight: 100 }],
    ])('shows when %s', (_case, change) => {
        Object.assign(facts, change);
        draw();

        expect(button()).not.toBeNull();
    });

    it('measures again when the window changes size', () => {
        facts.pageHeight = 100;
        draw();
        facts.pageHeight = 3000;

        act(() => {
            window.dispatchEvent(new Event('resize'));
        });

        expect(button()).toBeNull();
    });

    it('still steps aside where the library says so', () => {
        Object.assign(facts, { libraryYields: true, dishOpen: false });
        draw();

        expect(button()).toBeNull();
    });
});
