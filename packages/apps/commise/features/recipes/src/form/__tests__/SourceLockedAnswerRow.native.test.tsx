/**
 * `SourceLockedAnswerRow` (native): a confirmed answer that is not a web page (ADR-0100): the answer when this app can word
 * it, its citation, the reason and a link to ask us. After a downgrade the answer is announced and takes screen-reader focus.
 */
import { vi } from 'vitest';

const focus = vi.hoisted(() => ({ moved: vi.fn() }));

vi.mock('react-native', async (importOriginal) => {
    const actual = await importOriginal<typeof import('react-native')>();

    return { ...actual, AccessibilityInfo: { ...actual.AccessibilityInfo, sendAccessibilityEvent: focus.moved } };
});

import { fireEvent } from '@testing-library/dom';
import { cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { render } from '@commise/ui/testing/tamagui';
import { editorMessages } from '../../editor/messages.js';
import { SourceLockedAnswerRow } from '../SourceLockedAnswerRow.native.js';

const m = editorMessages.en.source;
const HELP = 'https://help.example/support?recipe=rec_1';

afterEach(cleanup);

describe('SourceLockedAnswerRow (native)', () => {
    it('draws the answer, the citation and the reason, with no field, no button and no outside link', () => {
        render(
            <SourceLockedAnswerRow
                answer="From a paid website"
                citation="Sam’s Kitchen"
                onOpen={vi.fn()}
                focusSignal={0}
            />,
        );

        expect(screen.getByText(m.label)).toBeTruthy();
        expect(screen.getByText('From a paid website')).toBeTruthy();
        expect(screen.getByText('Sam’s Kitchen')).toBeTruthy();
        expect(screen.getByText(m.locked)).toBeTruthy();
        expect(screen.queryByRole('link')).toBeNull();
        expect(screen.queryByRole('textbox')).toBeNull();
        expect(screen.queryByRole('button')).toBeNull();
    });

    it('draws no answer line when this app cannot word the answer', () => {
        render(<SourceLockedAnswerRow onOpen={vi.fn()} focusSignal={0} />);

        expect(screen.getByText(m.locked)).toBeTruthy();
        expect(screen.queryByText(/From a/u)).toBeNull();
        // Only the label and the reason: no empty line for the missing answer or citation.
        expect([...document.querySelectorAll('[name="CommiseText"]')].map((text) => text.textContent)).toEqual([
            m.label,
            m.locked,
        ]);
    });

    it('opens the support page through onOpen when an address is set', () => {
        const onOpen = vi.fn();
        render(<SourceLockedAnswerRow answer="From another person" askHref={HELP} onOpen={onOpen} focusSignal={0} />);

        fireEvent.click(screen.getByRole('link', { name: m.askChangeNative }));

        expect(onOpen).toHaveBeenCalledWith(HELP);
    });

    it('moves screen-reader focus to the answer when its signal advances, and not before', () => {
        const props = { answer: 'From a cookbook or magazine', onOpen: vi.fn() };
        const { rerender } = render(<SourceLockedAnswerRow {...props} focusSignal={0} />);

        expect(focus.moved).not.toHaveBeenCalled();

        rerender(<SourceLockedAnswerRow {...props} focusSignal={1} />);

        expect(focus.moved).toHaveBeenCalledTimes(1);
        expect(focus.moved.mock.calls[0]?.[1]).toBe('focus');
        expect(focus.moved.mock.calls[0]?.[0]).toBe(screen.getByText('From a cookbook or magazine'));
    });
});
