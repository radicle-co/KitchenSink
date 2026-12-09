// @vitest-environment jsdom
/**
 * `SourceInputRow` (web): the Source field itself (ADR-0089): empty, filled, from a paste, with a warning or an error. Its two
 * buttons are fixed: Remove clears the link, and "say where it is from" asks for the first answer.
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { editorMessages } from '../../editor/messages.js';
import { SourceInputRow } from '../SourceInputRow.js';

const m = editorMessages.en.source;
const URL = 'https://www.allrecipes.com/recipe/1/soup/';

afterEach(cleanup);

function renderInput(view: Partial<Parameters<typeof SourceInputRow>[0]['view']> = {}) {
    const handlers = { onChange: vi.fn(), onTouched: vi.fn(), onRemove: vi.fn(), onSayWhere: vi.fn() };

    render(<SourceInputRow view={{ kind: 'field', text: '', status: m.hint, ...view }} {...handlers} />);

    return handlers;
}

const field = () => screen.getByRole<HTMLInputElement>('textbox', { name: m.label });

describe('SourceInputRow (web)', () => {
    it('is a labelled web-address field that reports typing and leaving it', () => {
        const { onChange, onTouched } = renderInput();

        fireEvent.change(field(), { target: { value: URL } });
        fireEvent.blur(field());

        expect(field().getAttribute('inputmode')).toBe('url');
        expect(onChange).toHaveBeenCalledWith(URL);
        expect(onTouched).toHaveBeenCalled();
    });

    it('the Enter key says the cook is done typing, without leaving the field', async () => {
        const { onTouched } = renderInput();

        await userEvent.type(field(), '{Enter}');

        expect(onTouched).toHaveBeenCalled();
        expect(document.activeElement).toBe(field());
    });

    it('draws Remove only when there is text, and it removes', async () => {
        const empty = renderInput();

        expect(screen.queryByRole('button', { name: m.remove })).toBeNull();
        cleanup();

        const filled = renderInput({ text: URL, removeLabel: m.remove });
        await userEvent.click(screen.getByRole('button', { name: m.remove }));

        expect(filled.onRemove).toHaveBeenCalledOnce();
        expect(empty.onRemove).not.toHaveBeenCalled();
    });

    it('its "say where it is from" button asks to say it, once', async () => {
        const { onSayWhere } = renderInput();

        await userEvent.click(screen.getByRole('button', { name: m.sayWhere }));

        expect(onSayWhere).toHaveBeenCalledOnce();
    });

    it('draws the paste note, the warning and the error when it has them, the error tied to the field', () => {
        renderInput({ text: URL, pastedNote: m.fromPaste, warning: m.lockWarning, error: m.invalid });

        expect(screen.getByText(m.fromPaste)).toBeTruthy();
        expect(screen.getByText(m.lockWarning)).toBeTruthy();
        expect(screen.getByText(m.invalid)).toBeTruthy();
        expect(field().getAttribute('aria-invalid')).toBe('true');
        const described = (field().getAttribute('aria-describedby') ?? '')
            .split(' ')
            .map((id) => document.getElementById(id)?.textContent);

        expect(described).toEqual(expect.arrayContaining([m.fromPaste, m.lockWarning, m.invalid]));
    });

    it('draws no empty paragraph for a note, warning or error it does not have, and names no missing description', () => {
        renderInput({ text: URL });

        expect([...document.querySelectorAll('p')].filter((p) => p.textContent === '')).toEqual([]);
        const described = (field().getAttribute('aria-describedby') ?? '').split(' ').filter((id) => id !== '');

        expect(described.map((id) => document.getElementById(id)?.textContent)).not.toContain(undefined);
        expect(described.map((id) => document.getElementById(id)?.textContent)).not.toContain('');
    });
});
