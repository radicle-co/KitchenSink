// @vitest-environment jsdom
/**
 * `SourceOwnRow` (web): a confirmed "I wrote this" (ADR-0100). Its one command is fixed by the row: it asks to change the
 * answer, never to pick a sheet. The orchestrator, not the row, says which sheet that opens.
 */
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { editorMessages } from '../../editor/messages.js';
import { SourceOwnRow } from '../SourceOwnRow.js';

const m = editorMessages.en.source;
const HELP = 'https://help.example/support?recipe=rec_1';

afterEach(cleanup);

describe('SourceOwnRow (web)', () => {
    it('draws the label and the answer, one button that asks to change it, and no locked line', async () => {
        const onChangeAnswer = vi.fn();
        render(<SourceOwnRow answer="I wrote this" askHref={HELP} onChangeAnswer={onChangeAnswer} />);

        expect(screen.getByText(m.label)).toBeTruthy();
        expect(screen.getByText('I wrote this')).toBeTruthy();
        expect(screen.queryByText(m.locked)).toBeNull();
        await userEvent.click(screen.getByRole('button', { name: m.changeOwn }));
        expect(onChangeAnswer).toHaveBeenCalledOnce();
    });

    it('links to ask us in a new tab when a support address is set, and draws no link when none is', () => {
        const { rerender } = render(<SourceOwnRow answer="I wrote this" askHref={HELP} onChangeAnswer={vi.fn()} />);
        const link = screen.getByRole('link', { name: m.askOtherWeb });

        expect(link.getAttribute('href')).toBe(HELP);
        expect(link.getAttribute('target')).toBe('_blank');
        expect(link.getAttribute('rel')).toContain('noopener');

        rerender(<SourceOwnRow answer="I wrote this" onChangeAnswer={vi.fn()} />);

        expect(screen.queryByRole('link')).toBeNull();
    });
});
