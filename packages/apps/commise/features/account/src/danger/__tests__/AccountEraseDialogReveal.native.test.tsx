/**
 * The erase dialog's phrase field and the field reveal: with the keyboard up, the pinned footer can cut the field's
 * bottom edge unless the field asks to be held in view. The dialog's body hosts the reveal (`DialogBody`, tested in
 * `@commise/ui`), so the field must ask it while focused. The body is replaced here by one that provides a spy
 * revealer, because the request is the field's whole part: a field that never asks leaves the body with nothing to hold
 * in view.
 */
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { render } from '@commise/ui/testing/tamagui';

const spy = vi.hoisted(() => ({
    release: vi.fn<() => void>(),
    revealer: vi.fn<(request: { readonly kind: string; readonly field: unknown }) => () => void>(),
}));

vi.mock('@commise/ui/dialog-frame', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@commise/ui/dialog-frame')>();
    const { FieldRevealContext: Context } = await import('@commise/ui/field-reveal');

    return {
        ...actual,
        DialogBody: ({ children }: { readonly children: ReactNode }) => (
            <Context.Provider value={spy.revealer}>{children}</Context.Provider>
        ),
    };
});

import { AccountEraseDialog } from '../AccountEraseDialog.native.js';
import { EraseDonateList } from '../EraseDonateList.native.js';
import { makeCancel, makeConfirm, makeDonatableRecipe } from '../__fixtures__/index.js';

afterEach(() => {
    cleanup();
    spy.release.mockReset();
    spy.revealer.mockReset();
});

function renderDialog(): void {
    spy.revealer.mockImplementation(() => spy.release);
    render(
        <AccountEraseDialog
            open
            // A recipe checkbox comes first, so the modal's focus trap does not land on the phrase field when it opens.
            children={
                <EraseDonateList recipes={[makeDonatableRecipe()]} selectedRecipeIds={[]} onToggleRecipe={vi.fn()} />
            }
            confirm={makeConfirm()}
            cancel={makeCancel()}
            alert={{ line: '', occurrence: 0 }}
            announcement=""
            phrase=""
            onPhraseChange={vi.fn()}
        />,
    );
}

const phraseField = (): HTMLElement => screen.getByRole('textbox', { name: 'Confirmation phrase' });

describe('AccountEraseDialog (native) — the phrase field asks the reveal host', () => {
    it('sends nothing before the field is focused', () => {
        renderDialog();

        expect(spy.revealer).not.toHaveBeenCalled();
    });

    it('sends one focus request carrying its own node when the field gains focus', () => {
        renderDialog();

        act(() => {
            fireEvent.focus(phraseField());
        });

        expect(spy.revealer).toHaveBeenCalledTimes(1);
        const request = spy.revealer.mock.calls[0]?.[0];
        expect(request.kind).toBe('focus');
        expect(request.field).toBe(phraseField());
    });

    it('lets go when the field blurs', () => {
        renderDialog();
        act(() => {
            fireEvent.focus(phraseField());
        });

        act(() => {
            fireEvent.blur(phraseField());
        });

        expect(spy.release).toHaveBeenCalledTimes(1);
    });
});
