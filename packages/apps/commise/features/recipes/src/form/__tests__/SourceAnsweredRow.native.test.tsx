/**
 * `SourceAnsweredRow` (native): an answer stored but not confirmed yet (ADR-0100): the answer, its citation when there is one,
 * the warning that publishing locks it, and the one control that changes it.
 */
import { fireEvent } from '@testing-library/dom';
import { cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { render } from '@commise/ui/testing/tamagui';
import { editorMessages } from '../../editor/messages.js';
import { SourceAnsweredRow } from '../SourceAnsweredRow.native.js';

const m = editorMessages.en.source;

afterEach(cleanup);

describe('SourceAnsweredRow (native)', () => {
    it('draws the answer, its citation, the warning, and a control that asks to change it', () => {
        const onChangeAnswer = vi.fn();
        render(
            <SourceAnsweredRow
                answer="From a cookbook or magazine"
                citation="The Sunday Roast Book"
                onChangeAnswer={onChangeAnswer}
            />,
        );

        expect(screen.getByText(m.label)).toBeTruthy();
        expect(screen.getByText('From a cookbook or magazine')).toBeTruthy();
        expect(screen.getByText('The Sunday Roast Book')).toBeTruthy();
        expect(screen.getByText(m.lockWarning)).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: m.changeAnswer }));
        expect(onChangeAnswer).toHaveBeenCalledOnce();
        expect(screen.queryByRole('link')).toBeNull();
    });

    it('draws no citation when it is empty: the lines are the label, the answer, the warning and the control', () => {
        const { container } = render(
            <SourceAnsweredRow answer="From another person" citation="" onChangeAnswer={vi.fn()} />,
        );

        expect(container.textContent).toBe(`${m.label}From another person${m.lockWarning}${m.changeAnswer}`);
    });
});
