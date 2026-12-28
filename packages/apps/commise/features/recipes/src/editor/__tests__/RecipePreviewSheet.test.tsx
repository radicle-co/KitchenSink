// @vitest-environment jsdom
/**
 * Preview (build spec §7.7 item 4): the real detail page of the draft, in a page-sized sheet, under the banner that
 * says it is a preview. Closing returns to the editor.
 */
import { LocaleProvider } from '@commise/i18n/react';
import { cleanup, fireEvent, render, screen, within, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { CookMarksTestProvider } from '../../__fixtures__/cookMarks.js';
import { makeFilledRecipeFormValues } from '../../__fixtures__/index.js';
import { previewRecipeOf } from '../previewRecipe.js';
import { RecipePreviewSheet } from '../RecipePreviewSheet.js';

afterEach(cleanup);

const recipe = previewRecipeOf({
    values: makeFilledRecipeFormValues({ title: 'Braised lamb' }),
    recipe: undefined,
    now: '2026-10-09T12:00:00.000Z',
});

describe('RecipePreviewSheet', () => {
    it('shows the draft`s detail page under the preview banner', () => {
        render(
            <LocaleProvider locale="en">
                <CookMarksTestProvider>
                    <RecipePreviewSheet open recipe={recipe} onClose={vi.fn()} onDismissed={vi.fn()} />
                </CookMarksTestProvider>
            </LocaleProvider>,
        );

        const dialog = screen.getByRole('dialog');
        expect(within(dialog).getByText('Preview. This is how it looks to others.')).toBeTruthy();
        expect(within(dialog).getByRole('heading', { level: 1, name: 'Braised lamb' })).toBeTruthy();
    });

    /**
     * A-012/E24: the preview is a PAGE from `sm`: the visible height less 2 rem (the page-size sheet's geometry), up to
     * the detail column, and not the picker's 85% dialog. `full` is the picker's size and stays as it was.
     */
    it('is a page-sized sheet: the visible height less 2 rem from sm, up to the detail column', () => {
        render(
            <LocaleProvider locale="en">
                <CookMarksTestProvider>
                    <RecipePreviewSheet open recipe={recipe} onClose={vi.fn()} onDismissed={vi.fn()} />
                </CookMarksTestProvider>
            </LocaleProvider>,
        );

        const classes = screen.getByRole('dialog').className.split(/\s+/u);

        expect(classes).toContain('sm:h-[calc(var(--sheet-visible-height,100dvh)-2rem)]');
        expect(classes).toContain('sm:max-w-6xl');
        expect(classes).not.toContain('sm:h-[calc(var(--sheet-visible-height,100dvh)*0.85)]');
    });

    it('draws the banner as a tinted block', () => {
        render(
            <LocaleProvider locale="en">
                <CookMarksTestProvider>
                    <RecipePreviewSheet open recipe={recipe} onClose={vi.fn()} onDismissed={vi.fn()} />
                </CookMarksTestProvider>
            </LocaleProvider>,
        );

        const banner = screen.getByText('Preview. This is how it looks to others.');

        expect(banner.className).toContain('bg-surface-muted');
        expect(banner.className).toContain('rounded-md');
    });

    it('closes through its close control', () => {
        const onClose = vi.fn();
        render(
            <LocaleProvider locale="en">
                <CookMarksTestProvider>
                    <RecipePreviewSheet open recipe={recipe} onClose={onClose} onDismissed={vi.fn()} />
                </CookMarksTestProvider>
            </LocaleProvider>,
        );

        fireEvent.click(screen.getByRole('button', { name: 'Close preview' }));

        expect(onClose).toHaveBeenCalled();
    });

    it('⛔ says its window has gone once it closes, and not while open', async () => {
        const onDismissed = vi.fn();
        const sheet = (open: boolean) => (
            <LocaleProvider locale="en">
                <CookMarksTestProvider>
                    <RecipePreviewSheet open={open} recipe={recipe} onClose={vi.fn()} onDismissed={onDismissed} />
                </CookMarksTestProvider>
            </LocaleProvider>
        );
        const view = render(sheet(true));

        expect(onDismissed).not.toHaveBeenCalled();

        view.rerender(sheet(false));

        await waitFor(() => {
            expect(onDismissed).toHaveBeenCalled();
        });
    });

    it('renders nothing while closed', () => {
        render(
            <LocaleProvider locale="en">
                <CookMarksTestProvider>
                    <RecipePreviewSheet open={false} recipe={recipe} onClose={vi.fn()} onDismissed={vi.fn()} />
                </CookMarksTestProvider>
            </LocaleProvider>,
        );

        expect(screen.queryByRole('dialog')).toBeNull();
    });
});
