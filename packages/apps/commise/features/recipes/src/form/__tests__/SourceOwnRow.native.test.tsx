/**
 * `SourceOwnRow` (native): a confirmed "I wrote this" (ADR-0100). Its one command is fixed by the row; the other-source help
 * link opens through the injected `onOpen`, because React Native has no declarative link.
 */
import { fireEvent } from '@testing-library/dom';
import { cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { render } from '@commise/ui/testing/tamagui';
import { editorMessages } from '../../editor/messages.js';
import { SourceOwnRow } from '../SourceOwnRow.native.js';

const m = editorMessages.en.source;
const HELP = 'https://help.example/support?recipe=rec_1';

afterEach(cleanup);

describe('SourceOwnRow (native)', () => {
    it('draws the label and the answer, one button that asks to change it, and no locked line', () => {
        const onChangeAnswer = vi.fn();
        render(<SourceOwnRow answer="I wrote this" askHref={HELP} onOpen={vi.fn()} onChangeAnswer={onChangeAnswer} />);

        expect(screen.getByText(m.label)).toBeTruthy();
        expect(screen.getByText('I wrote this')).toBeTruthy();
        expect(screen.queryByText(m.locked)).toBeNull();
        fireEvent.click(screen.getByRole('button', { name: m.changeOwn }));
        expect(onChangeAnswer).toHaveBeenCalledOnce();
    });

    it('opens the support page through onOpen in its own words, and draws no link when no address is set', () => {
        const onOpen = vi.fn();
        const { rerender } = render(
            <SourceOwnRow answer="I wrote this" askHref={HELP} onOpen={onOpen} onChangeAnswer={vi.fn()} />,
        );

        fireEvent.click(screen.getByRole('link', { name: m.askOtherNative }));
        expect(onOpen).toHaveBeenCalledWith(HELP);

        rerender(<SourceOwnRow answer="I wrote this" onOpen={onOpen} onChangeAnswer={vi.fn()} />);

        expect(screen.queryByRole('link')).toBeNull();
    });
});
