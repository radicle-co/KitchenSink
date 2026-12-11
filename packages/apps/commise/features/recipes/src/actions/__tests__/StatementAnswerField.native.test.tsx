/**
 * Native component tests for the field an answer reveals (ADR-0095), rendered through react-native-web under jsdom: what it
 * draws from its `field`, what typing and the Done key report, and the error said above the field as an alert.
 */
import { fireEvent } from '@testing-library/dom';
import { cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { recordedTextInputs } from '@commise/ui/testing/record-text-inputs';
import { nativeTokens } from '@commise/ui/native';
import { render, renderedRoot, resolvedStyle } from '@commise/ui/testing/tamagui';

// react-native-web drops `accessibilityHint`, so the field is wrapped to record what a screen reader is given.
vi.mock('@commise/ui/text-input', async (importOriginal) => {
    const { recordingTextInputModule } = await import('@commise/ui/testing/record-text-inputs');

    return recordingTextInputModule(await importOriginal<typeof import('@commise/ui/text-input')>());
});

import { StatementAnswerField } from '../StatementAnswerField.native.js';
import type { StatementFieldView } from '../sourceStatementSheetModel.js';

afterEach(() => {
    cleanup();
    recordedTextInputs.clear();
});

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

const theField = () => {
    const recorded = [...recordedTextInputs.values()].at(0);

    if (recorded === undefined) {
        throw new Error('no text input rendered');
    }

    return recorded;
};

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

        expect(input().readOnly).toBe(true);
    });

    it('the Done key confirms', () => {
        const { onConfirm } = renderField({ value: 'https://a.com' });

        fireEvent.keyDown(input(), { key: 'Enter' });

        expect(onConfirm).toHaveBeenCalledOnce();
    });

    it('a field that asked for focus says once, and does nothing else, that it took it', () => {
        const { dispatch } = renderField({ error: 'That is not a web address.', focusRequested: true });

        expect(dispatch.mock.calls).toEqual([[{ type: 'focusHandled' }]]);
    });

    it('a field that asked for nothing reports no focus taken', () => {
        const { dispatch } = renderField();

        expect(dispatch).not.toHaveBeenCalled();
    });

    it('draws the danger edge only when there is an error', () => {
        renderField({ error: 'That is not a web address.' });
        const withError = resolvedStyle(input(), 'borderTopColor');
        cleanup();
        renderField();

        expect(resolvedStyle(input(), 'borderTopColor')).not.toBe(withError);
    });

    it('gives the screen reader the error as the field’s hint, and no hint without an error', () => {
        renderField({ error: 'That is not a web address.' });

        expect(theField().accessibilityHint).toContain('That is not a web address.');
        cleanup();
        recordedTextInputs.clear();
        renderField();

        expect(theField().accessibilityHint ?? '').not.toContain('That is not a web address.');
    });

    it('a link field switches autocorrect off, and a field that says nothing leaves the keyboard’s own', () => {
        renderField();

        expect(theField().autoCorrect).toBe(false);
        cleanup();
        recordedTextInputs.clear();
        renderField({ kind: 'bookTitle', inputMode: 'text', autoCorrect: undefined });

        expect(theField().autoCorrect).toBeUndefined();
    });

    it('stacks its label, live region and input space-1 apart', () => {
        const { container } = render(
            <StatementAnswerField field={LINK} busy={false} dispatch={vi.fn()} onConfirm={vi.fn()} />,
        );

        expect(resolvedStyle(renderedRoot(container), 'gap')).toBe(`${String(nativeTokens.spacing[1])}px`);
    });
});
