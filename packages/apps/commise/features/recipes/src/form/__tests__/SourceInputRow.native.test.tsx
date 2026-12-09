/**
 * `SourceInputRow` (native): the Source field itself (ADR-0089), rendered through react-native-web. React Native has no
 * `aria-describedby`, so the field is given its status, warning and error as its accessibility hint. Its two buttons are
 * fixed: Remove clears the link, and "say where it is from" asks for the first answer.
 */
import { fireEvent } from '@testing-library/dom';
import { cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { recordedTextInput, recordedTextInputs } from '@commise/ui/testing/record-text-inputs';
import { render } from '@commise/ui/testing/tamagui';
import { SOURCE_LINK_INPUT_MAX_LENGTH } from '@kitchensink/recipe-core';

// react-native-web drops `accessibilityHint`, so the field is wrapped to record the accessibility props a screen reader is
// actually given (`recordedTextInput`).
vi.mock('@commise/ui/text-input', async (importOriginal) => {
    const { recordingTextInputModule } = await import('@commise/ui/testing/record-text-inputs');

    return recordingTextInputModule(await importOriginal<typeof import('@commise/ui/text-input')>());
});

import { editorMessages } from '../../editor/messages.js';
import { sourceFieldId } from '../fieldIds.js';
import { SourceInputRow } from '../SourceInputRow.native.js';

const m = editorMessages.en.source;
const URL = 'https://www.allrecipes.com/recipe/1/soup/';

afterEach(() => {
    cleanup();
    recordedTextInputs.clear();
});

function renderInput(view: Partial<Parameters<typeof SourceInputRow>[0]['view']> = {}) {
    const handlers = { onChange: vi.fn(), onTouched: vi.fn(), onRemove: vi.fn(), onSayWhere: vi.fn() };

    render(<SourceInputRow view={{ kind: 'field', text: '', status: m.hint, ...view }} {...handlers} />);

    return handlers;
}

describe('SourceInputRow (native)', () => {
    it('is a labelled web-address field that reports typing and caps how much it takes', () => {
        const { onChange, onTouched } = renderInput();
        const field = screen.getByRole<HTMLInputElement>('textbox', { name: m.label });

        fireEvent.change(field, { target: { value: URL } });

        expect(onChange).toHaveBeenCalledWith(URL);
        fireEvent.keyDown(field, { key: 'Enter' });
        expect(onTouched).toHaveBeenCalled();
        expect(field.maxLength).toBe(SOURCE_LINK_INPUT_MAX_LENGTH);
        expect(recordedTextInput(sourceFieldId).accessibilityHint).toBe(m.hint);
    });

    it('draws Remove only when there is text, and it removes', () => {
        renderInput();

        expect(screen.queryByRole('button', { name: m.remove })).toBeNull();
        cleanup();

        const { onRemove } = renderInput({ text: URL, removeLabel: m.remove });
        fireEvent.click(screen.getByRole('button', { name: m.remove }));

        expect(onRemove).toHaveBeenCalledOnce();
    });

    it('its "say where it is from" button asks to say it, once', () => {
        const { onSayWhere } = renderInput();

        fireEvent.click(screen.getByRole('button', { name: m.sayWhere }));

        expect(onSayWhere).toHaveBeenCalledOnce();
    });

    it('draws the paste note, the warning and the error, and gives the field its warning and error as its hint', () => {
        renderInput({ text: URL, pastedNote: m.fromPaste, warning: m.lockWarning, error: m.invalid });

        expect(screen.getByText(m.fromPaste, { selector: 'div,span' })).toBeTruthy();
        expect(screen.getByText(m.lockWarning)).toBeTruthy();
        expect(screen.getByText(m.invalid)).toBeTruthy();
        expect(recordedTextInput(sourceFieldId).accessibilityHint).toContain(m.fromPaste);
        expect(recordedTextInput(sourceFieldId).accessibilityHint).toContain(m.lockWarning);
        expect(recordedTextInput(sourceFieldId).accessibilityHint).toContain(m.invalid);
    });

    it('turns autocorrect off for a web address', () => {
        renderInput();

        expect(recordedTextInput(sourceFieldId).autoCorrect).toBe(false);
    });

    it('draws only "say where it is from" while there is no Remove to offer', () => {
        renderInput({ text: URL });

        expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual([m.sayWhere]);
    });

    it('draws no empty text for a note, warning or error it does not have', () => {
        renderInput({ text: URL });

        const texts = [...document.querySelectorAll('[name="CommiseText"]')];

        expect(texts.length).toBeGreaterThan(0);
        expect(texts.filter((text) => text.textContent === '')).toEqual([]);
    });

    it('speaks the status, the paste note and the warning to the screen reader as separate words', () => {
        renderInput({ text: URL, pastedNote: m.fromPaste, warning: m.lockWarning });

        expect(recordedTextInput(sourceFieldId).accessibilityHint).toBe([m.hint, m.fromPaste, m.lockWarning].join(' '));
    });
});
