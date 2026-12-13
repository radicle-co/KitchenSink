// @vitest-environment jsdom
/**
 * Component tests for the web field an answer reveals (ADR-0095): what it draws from its `field`, what typing and the
 * Enter key report, and how a refused Confirm puts the cook back in it.
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { StatementAnswerField } from '../StatementAnswerField.js';
import type { StatementFieldView } from '../sourceStatementSheetModel.js';

afterEach(cleanup);

const LINK: StatementFieldView = {
    kind: 'link',
    label: 'Link to the page',
    value: '',
    error: undefined,
    focusRequested: false,
    inputMode: 'url',
    autoCapitalize: 'none',
    autoCorrect: false,
};

function renderField(over: Partial<StatementFieldView> = {}, busy = false) {
    const handlers = { dispatch: vi.fn(), onConfirm: vi.fn() };

    render(<StatementAnswerField field={{ ...LINK, ...over }} busy={busy} {...handlers} />);

    return handlers;
}

const input = () => screen.getByRole<HTMLInputElement>('textbox', { name: LINK.label });

describe('StatementAnswerField (web)', () => {
    it('draws its label and value, and the keyboard its data asks for', () => {
        renderField({ value: 'https://a.com/x' });

        expect(input().value).toBe('https://a.com/x');
        expect(input().getAttribute('inputmode')).toBe('url');
        expect(input().getAttribute('autocapitalize')).toBe('none');
        expect(input().getAttribute('autocorrect')).toBe('off');
    });

    it('typing reports the text under the field’s own kind', () => {
        const { dispatch } = renderField();

        fireEvent.change(input(), { target: { value: 'https://a.com' } });

        expect(dispatch).toHaveBeenCalledWith({ type: 'link', text: 'https://a.com' });
    });

    it('a book title reports as a book title, and takes the citation bound', () => {
        const { dispatch } = renderField({
            kind: 'bookTitle',
            inputMode: 'text',
            maxLength: 40,
            autoCorrect: undefined,
        });

        fireEvent.change(input(), { target: { value: 'Joy' } });

        expect(dispatch).toHaveBeenCalledWith({ type: 'bookTitle', text: 'Joy' });
        expect(input().maxLength).toBe(40);
    });

    it('draws its error and ties it to the field', () => {
        renderField({ error: 'That is not a web address.' });

        expect(input().getAttribute('aria-invalid')).toBe('true');
        expect(document.getElementById(input().getAttribute('aria-describedby') ?? '')?.textContent).toBe(
            'That is not a web address.',
        );
    });

    it('draws no error line when there is no error', () => {
        const { container } = render(
            <StatementAnswerField field={LINK} busy={false} dispatch={vi.fn()} onConfirm={vi.fn()} />,
        );

        expect(container.querySelectorAll('p')).toHaveLength(0);
    });

    it('is not invalid and names no description when there is no error', () => {
        renderField();

        expect(input().getAttribute('aria-invalid')).not.toBe('true');
        expect(input().getAttribute('aria-describedby')).toBeNull();
    });

    it('cannot be used while the change is in flight', () => {
        renderField({}, true);

        expect(input().disabled).toBe(true);
    });

    it('the Enter key confirms', async () => {
        const { onConfirm } = renderField({ value: 'https://a.com' });

        await userEvent.type(input(), '{Enter}');

        expect(onConfirm).toHaveBeenCalledOnce();
    });

    it('without a focus request the cook is not moved, and no focus is reported taken', () => {
        const { dispatch } = renderField({ error: 'That is not a web address.', focusRequested: false });

        expect(document.activeElement).not.toBe(input());
        expect(dispatch).not.toHaveBeenCalledWith({ type: 'focusHandled' });
    });

    it('a refused Confirm puts the cook back in the field, and says the focus was taken', () => {
        const { dispatch } = renderField({ error: 'That is not a web address.', focusRequested: true });

        expect(document.activeElement).toBe(input());
        expect(dispatch).toHaveBeenCalledWith({ type: 'focusHandled' });
    });
});
