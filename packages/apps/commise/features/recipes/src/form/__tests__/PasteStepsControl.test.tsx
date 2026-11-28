// @vitest-environment jsdom
/**
 * Component tests for the web Paste steps control (`docs/design/uiOverhaul/buildSpec.md` §7.6, §7.12): a ghost button
 * that opens a sheet with a labelled field, a live count in the primary "Add {n} steps" (disabled at 0), and Cancel. On
 * add the sheet closes and the split steps go up through `onAdd`. The splitting itself is `splitPastedSteps`'s, pinned
 * in `pasteSteps.test.ts`.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { dialogActionRowOnlyClass } from '@commise/ui/dialog-actions';
import { expectWebFooter, rowSlotOf } from '@commise/ui/testing/dialog-actions-footer';

import { RECIPE_FOOTERS } from '../../__tests__/sheetFooterFit.js';
import { editorMessages } from '../../editor/messages.js';
import { PasteStepsControl } from '../PasteStepsControl.js';

const s = editorMessages.en.steps;

afterEach(cleanup);

const open = async (user: ReturnType<typeof userEvent.setup>): Promise<HTMLElement> => {
    await user.click(screen.getByRole('button', { name: s.paste }));

    return screen.getByRole('dialog', { name: s.pasteTitle });
};

const paste = (dialog: HTMLElement, text: string): void => {
    fireEvent.change(within(dialog).getByRole('textbox', { name: s.pasteLabel }), { target: { value: text } });
};

describe('PasteStepsControl (web)', () => {
    it('is a "Paste steps" button that opens nothing until pressed', () => {
        render(<PasteStepsControl onAdd={vi.fn()} />);

        expect(screen.getByRole('button', { name: s.paste })).toBeTruthy();
        expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('opens a sheet titled "Paste steps" with a labelled field and its hint', async () => {
        const user = userEvent.setup();
        render(<PasteStepsControl onAdd={vi.fn()} />);

        const dialog = await open(user);
        const field = within(dialog).getByRole('textbox', { name: s.pasteLabel });

        expect(field.getAttribute('aria-describedby')?.split(' ')).toContain(within(dialog).getByText(s.pasteHint).id);
    });

    it('starts at "Add 0 steps", disabled', async () => {
        const user = userEvent.setup();
        render(<PasteStepsControl onAdd={vi.fn()} />);

        const dialog = await open(user);
        const add = within(dialog).getByRole<HTMLButtonElement>('button', { name: 'Add 0 steps' });

        expect(add.disabled || add.getAttribute('aria-disabled') === 'true').toBe(true);
    });

    it('counts the steps live, in the right plural', async () => {
        const user = userEvent.setup();
        render(<PasteStepsControl onAdd={vi.fn()} />);
        const dialog = await open(user);

        paste(dialog, 'Boil the water.');
        expect(within(dialog).getByRole('button', { name: 'Add 1 step' })).toBeTruthy();

        paste(dialog, '1. Boil.\n2. Drain.\n3. Serve.');
        expect(within(dialog).getByRole('button', { name: 'Add 3 steps' })).toBeTruthy();
    });

    // Below the footer's row threshold the primary fills the sheet and Cancel is hidden (the sheet's × closes it);
    // from it, a ghost Cancel sits beside a content-width primary. The threshold is the footer container's width
    // (SF13).
    it('fills the primary, and Cancel shows only where the footer is a row (the container, not the window)', async () => {
        const user = userEvent.setup();
        render(<PasteStepsControl onAdd={vi.fn()} />);
        const dialog = await open(user);

        const add = within(dialog).getByRole('button', { name: 'Add 0 steps' });
        const cancel = within(dialog).getByRole('button', { name: s.pasteCancel });

        expect(add.className.split(' ')).toContain('w-full');
        expect(rowSlotOf(cancel).className).toBe(dialogActionRowOnlyClass(RECIPE_FOOTERS.pasteSteps.sideBySideFrom));
    });

    it('lays Cancel then Add out as DialogActions, Cancel shown only in a row', async () => {
        const user = userEvent.setup();
        render(<PasteStepsControl onAdd={vi.fn()} />);
        const dialog = await open(user);
        const cancel = within(dialog).getByRole('button', { name: s.pasteCancel });

        expectWebFooter(cancel, RECIPE_FOOTERS.pasteSteps, [s.pasteCancel, 'Add 0 steps']);
        // SF14: the slot holds only the Button's own root, so `shares` still splits the row.
        expect(rowSlotOf(cancel).children).toHaveLength(1);
        expect(cancel.parentElement).toBe(rowSlotOf(cancel).firstElementChild);
    });

    it('adds the split steps and closes the sheet', async () => {
        const user = userEvent.setup();
        const onAdd = vi.fn();
        render(<PasteStepsControl onAdd={onAdd} />);
        const dialog = await open(user);

        paste(dialog, 'Boil.\n\nDrain.');
        await user.click(within(dialog).getByRole('button', { name: 'Add 2 steps' }));

        expect(onAdd).toHaveBeenCalledWith(['Boil.', 'Drain.']);
        expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('Cancel closes without adding, and the next open starts empty', async () => {
        const user = userEvent.setup();
        const onAdd = vi.fn();
        render(<PasteStepsControl onAdd={onAdd} />);
        const dialog = await open(user);

        paste(dialog, 'Boil.');
        await user.click(within(dialog).getByRole('button', { name: s.pasteCancel }));

        expect(onAdd).not.toHaveBeenCalled();
        expect(screen.queryByRole('dialog', { name: s.pasteTitle })).toBeNull();

        const again = await open(user);
        expect(within(again).getByRole<HTMLTextAreaElement>('textbox', { name: s.pasteLabel }).value).toBe('');
    });
});

describe('PasteStepsControl (web): a pasted link (ADR-0089)', () => {
    const LINK = 'https://www.allrecipes.com/recipe/1/soup/';

    it('a link line is not a step: the count leaves it out and it goes up through onSource', async () => {
        const user = userEvent.setup();
        const onAdd = vi.fn();
        const onSource = vi.fn();
        render(<PasteStepsControl onAdd={onAdd} onSource={onSource} offersSource />);
        const dialog = await open(user);

        paste(dialog, `Boil.\n\nDrain.\n${LINK}`);
        await user.click(within(dialog).getByRole('button', { name: 'Add 2 steps' }));

        expect(onAdd).toHaveBeenCalledWith(['Boil.', 'Drain.']);
        expect(onSource).toHaveBeenCalledWith(expect.objectContaining({ link: { url: LINK, site: 'allrecipes.com' } }));
    });

    it('says a link can be pasted too, only while the Source can be set', async () => {
        const user = userEvent.setup();
        const { unmount } = render(<PasteStepsControl onAdd={vi.fn()} offersSource />);

        expect(within(await open(user)).getByText(`${s.pasteHint} ${s.pasteLinkHint}`)).toBeTruthy();

        unmount();
        render(<PasteStepsControl onAdd={vi.fn()} />);

        expect(within(await open(user)).queryByText(/Paste its link/u)).toBeNull();
    });
});

describe('PasteStepsControl (web): link-only and focus (ADR-0089)', () => {
    const LINK = 'https://www.allrecipes.com/recipe/1/soup/';

    it('a paste that is only a link keeps Add off and says what to do instead', async () => {
        const user = userEvent.setup();
        render(<PasteStepsControl onAdd={vi.fn()} onSource={vi.fn()} offersSource />);
        const dialog = await open(user);

        paste(dialog, LINK);

        const add = within(dialog).getByRole<HTMLButtonElement>('button', { name: 'Add 0 steps' });

        expect(add.disabled || add.getAttribute('aria-disabled') === 'true').toBe(true);
        expect(within(dialog).getByText(editorMessages.en.source.linkOnly)).toBeTruthy();
    });

    it('asks its button for focus, and says when it took it (the notice’s Remove sends the cook back here)', () => {
        const onFocusHandled = vi.fn();
        render(<PasteStepsControl onAdd={vi.fn()} focusRequested onFocusHandled={onFocusHandled} />);

        expect(document.activeElement).toBe(screen.getByRole('button', { name: s.paste }));
        expect(onFocusHandled).toHaveBeenCalledTimes(1);
    });
});
