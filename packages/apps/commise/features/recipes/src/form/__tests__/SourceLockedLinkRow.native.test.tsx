/**
 * `SourceLockedLinkRow` (native): a web page that is the recipe's confirmed source (ADR-0089, ADR-0100): the site as a link
 * that opens in the browser through the injected `onOpen`, the address, the reason, and a link to ask us. No field, no button.
 */
import { fireEvent } from '@testing-library/dom';
import { cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { render } from '@commise/ui/testing/tamagui';
import { editorMessages } from '../../editor/messages.js';
import { SourceLockedLinkRow } from '../SourceLockedLinkRow.native.js';

const m = editorMessages.en.source;
const URL = 'https://www.allrecipes.com/recipe/1/soup/';
const HELP = 'https://help.example/support?recipe=rec_1';

afterEach(cleanup);

describe('SourceLockedLinkRow (native)', () => {
    it('opens the site in the browser, and draws the address and the reason with no field and no button', () => {
        const onOpen = vi.fn();
        render(<SourceLockedLinkRow site="allrecipes.com" url={URL} onOpen={onOpen} />);

        fireEvent.click(screen.getByRole('link', { name: 'allrecipes.com, opens in your browser' }));

        expect(onOpen).toHaveBeenCalledWith(URL);
        expect(screen.getByText(URL)).toBeTruthy();
        expect(screen.getByText(m.locked)).toBeTruthy();
        expect(screen.queryByRole('textbox')).toBeNull();
        expect(screen.queryByRole('button')).toBeNull();
    });

    it('opens the support page when an address is set, and draws no ask link when none is', () => {
        const onOpen = vi.fn();
        const { rerender } = render(
            <SourceLockedLinkRow site="allrecipes.com" url={URL} askHref={HELP} onOpen={onOpen} />,
        );

        fireEvent.click(screen.getByRole('link', { name: m.askChangeNative }));
        expect(onOpen).toHaveBeenCalledWith(HELP);

        rerender(<SourceLockedLinkRow site="allrecipes.com" url={URL} onOpen={onOpen} />);

        expect(screen.queryByRole('link', { name: m.askChangeNative })).toBeNull();
    });
});
