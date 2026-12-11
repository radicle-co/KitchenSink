// @vitest-environment jsdom
/**
 * `SourceLockedAnswerRow` (web): a confirmed answer that is not a web page (ADR-0100): the answer when this app can word it,
 * its citation, the reason, and a link to ask us. After a downgrade the answer takes focus (SC 2.4.3).
 */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { editorMessages } from '../../editor/messages.js';
import { SourceLockedAnswerRow } from '../SourceLockedAnswerRow.js';

const m = editorMessages.en.source;
const HELP = 'https://help.example/support?recipe=rec_1';

afterEach(cleanup);

describe('SourceLockedAnswerRow (web)', () => {
    it('draws the answer, the citation as plain text and the reason, with no field, no button and no outside link', () => {
        render(<SourceLockedAnswerRow answer="From a paid website" citation="Sam’s Kitchen" focusSignal={0} />);

        expect(screen.getByText(m.label)).toBeTruthy();
        expect(screen.getByText('From a paid website')).toBeTruthy();
        expect(screen.getByText('Sam’s Kitchen')).toBeTruthy();
        expect(screen.getByText(m.locked)).toBeTruthy();
        expect(screen.queryByRole('link')).toBeNull();
        expect(screen.queryByRole('textbox')).toBeNull();
        expect(screen.queryByRole('button')).toBeNull();
    });

    it('draws no answer line when this app cannot word the answer, and no citation line when there is none', () => {
        const { container } = render(<SourceLockedAnswerRow focusSignal={0} />);

        expect(container.textContent).toBe(`${m.label}${m.locked}`);
        expect(container.querySelector('[tabindex]')).toBeNull();
    });

    it('links to ask us in a new tab when a support address is set', () => {
        render(<SourceLockedAnswerRow answer="From another person" askHref={HELP} focusSignal={0} />);

        const link = screen.getByRole('link', { name: m.askChangeWeb });

        expect(link.getAttribute('href')).toBe(HELP);
        expect(link.getAttribute('target')).toBe('_blank');
    });

    it('takes focus when its signal advances, and not before', () => {
        const { rerender } = render(<SourceLockedAnswerRow answer="From a cookbook or magazine" focusSignal={0} />);

        expect(document.activeElement).toBe(document.body);

        rerender(<SourceLockedAnswerRow answer="From a cookbook or magazine" focusSignal={1} />);

        expect(document.activeElement?.textContent).toBe('From a cookbook or magazine');
        // A focus target only: out of the tab order (a positive tabindex jumps the page's order, SC 2.4.3).
        expect(document.activeElement?.getAttribute('tabindex')).toBe('-1');
    });
});
