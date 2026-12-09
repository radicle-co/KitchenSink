/**
 * Native component tests for the field an answer reveals (ADR-0095), rendered through react-native-web under jsdom: what it
 * draws from its `field`, what typing and the Done key report, and the error said above the field as an alert.
 */
import { fireEvent } from '@testing-library/dom';
import { cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { render } from '@commise/ui/testing/tamagui';

import { StatementAnswerField } from '../StatementAnswerField.native.js';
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

const input = () => screen.getByLabelText<HTMLInputElement>(LINK.label);

describe('StatementAnswerField (native)', () => {
    it('draws its label and value', () => {
        renderField({ value: 'https://a.com/x' });

        expect(input().value).toBe('https://a.com/x');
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
        expect(input().getAttribute('maxlength')).toBe('40');
    });

    it('says its error above the field as an alert, and nothing when there is none', () => {
        renderField({ error: 'That is not a web address.' });
        const alert = screen.getByRole('alert');

        expect(alert.textContent).toBe('That is not a web address.');
        expect(alert.compareDocumentPosition(input()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        cleanup();
        renderField();

        expect(screen.queryByRole('alert')).toBeNull();
    });

    it('cannot be used while the change is in flight', () => {
        renderField({}, true);

        expect(input().getAttribute('aria-disabled') === 'true' || input().disabled).toBe(true);
    });

    it('the Done key confirms', () => {
        const { onConfirm } = renderField({ value: 'https://a.com' });

        fireEvent.keyDown(input(), { key: 'Enter' });

        expect(onConfirm).toHaveBeenCalledOnce();
    });
});
