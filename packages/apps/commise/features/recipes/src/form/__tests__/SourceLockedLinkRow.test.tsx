// @vitest-environment jsdom
/**
 * `SourceLockedLinkRow` (web): a web page that is the recipe's confirmed source (ADR-0089, ADR-0100): the site as a link
 * that opens in a new tab, the address, the reason it cannot change, and a link to ask us. No field and no button.
 */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { editorMessages } from '../../editor/messages.js';
import { SourceLockedLinkRow } from '../SourceLockedLinkRow.js';

const m = editorMessages.en.source;
const URL = 'https://www.allrecipes.com/recipe/1/soup/';
const HELP = 'https://help.example/support?recipe=rec_1';

afterEach(cleanup);

describe('SourceLockedLinkRow (web)', () => {
    it('draws the site as an outside link, the address and the reason, with no field and no button', () => {
        render(<SourceLockedLinkRow site="allrecipes.com" url={URL} />);

        const link = screen.getByRole('link', { name: 'allrecipes.com (opens in a new tab)' });

        expect(link.getAttribute('href')).toBe(URL);
        expect(link.getAttribute('target')).toBe('_blank');
        expect(link.getAttribute('rel')).toContain('noopener');
        expect(link.getAttribute('rel')).toContain('nofollow');
        expect(screen.getByText(URL)).toBeTruthy();
        expect(screen.getByText(m.locked)).toBeTruthy();
        expect(screen.queryByRole('textbox')).toBeNull();
        expect(screen.queryByRole('button')).toBeNull();
    });

    it('links to ask us when a support address is set, and only then', () => {
        const { rerender } = render(<SourceLockedLinkRow site="allrecipes.com" url={URL} askHref={HELP} />);

        expect(screen.getByRole('link', { name: m.askChangeWeb }).getAttribute('href')).toBe(HELP);

        rerender(<SourceLockedLinkRow site="allrecipes.com" url={URL} />);

        expect(screen.queryByRole('link', { name: m.askChangeWeb })).toBeNull();
    });
});
