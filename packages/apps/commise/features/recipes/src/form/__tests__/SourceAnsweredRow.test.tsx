// @vitest-environment jsdom
/**
 * `SourceAnsweredRow` (web): an answer stored but not confirmed yet (ADR-0100): the answer, its citation when there is one,
 * the warning that publishing locks it, and the one control that changes it.
 */
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { editorMessages } from '../../editor/messages.js';
import { SourceAnsweredRow } from '../SourceAnsweredRow.js';

const m = editorMessages.en.source;

afterEach(cleanup);

describe('SourceAnsweredRow (web)', () => {
    it('draws the answer, its citation, the warning, and a control that asks to change it', async () => {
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
        await userEvent.click(screen.getByRole('button', { name: m.changeAnswer }));
        expect(onChangeAnswer).toHaveBeenCalledOnce();
        expect(screen.queryByRole('link')).toBeNull();
    });

    it('draws no citation line when there is none', () => {
        const { container } = render(<SourceAnsweredRow answer="From another person" onChangeAnswer={vi.fn()} />);

        expect(container.textContent).toBe(`${m.label}From another person${m.lockWarning}${m.changeAnswer}`);
    });
});
