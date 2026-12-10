/**
 * Component tests for the native `PublishOpenChoicesSheet`: publishing with lines that have no food yet is allowed (R23),
 * and the sheet says what happens (`docs/design/uiRefreshWorkshop5/redesignCanvas/ingredientMatching.md`): the open
 * lines are saved as written and do not count toward nutrition, a line still being checked is saved as written too, and
 * nutrition then reads "4 of 9 counted". Choose now and Publish anyway are the two ways on; closing does neither.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, screen } from '@testing-library/react';
import { fireEvent } from '@testing-library/dom';

// Explicit `.native.js` — tsc and the native config's resolver both map it to the `.native.tsx` leaf.
import { PublishOpenChoicesSheet } from '../PublishOpenChoicesSheet.native.js';
import { describeNativeFooter } from '@commise/ui/testing/dialog-actions-footer-native';
import { render, renderWithTamagui } from '@commise/ui/testing/tamagui';

import { RECIPE_FOOTERS } from '../../__tests__/sheetFooterFit.js';

afterEach(() => {
    cleanup();
    Reflect.deleteProperty(document.documentElement, 'clientWidth');
});

/** Resize the window: react-native-web's `Dimensions` reads the root element's width on a resize event. */
function windowWidth(width: number): void {
    Object.defineProperty(document.documentElement, 'clientWidth', { value: width, configurable: true });
    act(() => {
        window.dispatchEvent(new Event('resize'));
    });
}

const FACTS = {
    openNames: ['Milk', 'day-old bread', 'salt', 'Grandma’s spice mix'],
    checkingNames: ['Heavy cream'],
    counted: 4,
    total: 9,
} as const;

function renderSheet(facts: Parameters<typeof PublishOpenChoicesSheet>[0]['facts'] = FACTS, open = true) {
    const handlers = { onChooseNow: vi.fn(), onPublishAnyway: vi.fn(), onOpenChange: vi.fn() };

    render(<PublishOpenChoicesSheet open={open} facts={facts} {...handlers} />);

    return handlers;
}

describe('PublishOpenChoicesSheet (native)', () => {
    it('is titled with how many ingredients have no food yet', () => {
        renderSheet();

        expect(screen.getByRole('heading', { name: '4 ingredients have no food yet' })).toBeTruthy();
    });

    it('names the open lines, says they are saved as written, and that they do not count toward nutrition', () => {
        renderSheet();

        expect(
            screen.getByText(
                /We’ll save Milk, day-old bread, salt, and Grandma’s spice mix as written\. They don’t count toward nutrition/,
            ),
        ).toBeTruthy();
    });

    it('names a line still being checked', () => {
        renderSheet();

        expect(
            screen.getByText('We’re still checking Heavy cream. If you publish now, it is saved as written too.'),
        ).toBeTruthy();
    });

    it('with nothing being checked, says nothing about checking', () => {
        renderSheet({ ...FACTS, checkingNames: [] });

        expect(screen.queryByText(/being checked/)).toBeNull();
    });

    it('says how many lines count toward nutrition', () => {
        renderSheet();

        expect(
            screen.getByText('You can choose later from each ingredient’s menu. Nutrition reads “4 of 9 counted”.'),
        ).toBeTruthy();
    });

    it('Choose now goes back to choose, and does not publish', () => {
        const { onChooseNow, onPublishAnyway } = renderSheet();

        fireEvent.click(screen.getByRole('button', { name: 'Choose now' }));

        expect(onChooseNow).toHaveBeenCalledTimes(1);
        expect(onPublishAnyway).not.toHaveBeenCalled();
    });

    it('Publish anyway publishes', () => {
        const { onChooseNow, onPublishAnyway } = renderSheet();

        fireEvent.click(screen.getByRole('button', { name: 'Publish anyway' }));

        expect(onPublishAnyway).toHaveBeenCalledTimes(1);
        expect(onChooseNow).not.toHaveBeenCalled();
    });

    it('Close only closes', () => {
        const { onOpenChange, onPublishAnyway, onChooseNow } = renderSheet();

        fireEvent.click(screen.getByRole('button', { name: 'Close' }));

        expect(onOpenChange).toHaveBeenCalledWith(false);
        expect(onPublishAnyway).not.toHaveBeenCalled();
        expect(onChooseNow).not.toHaveBeenCalled();
    });

    it('closed, it shows nothing', () => {
        renderSheet(FACTS, false);

        expect(screen.queryByRole('heading', { name: '4 ingredients have no food yet' })).toBeNull();
    });

    // Rewritten for C2 (TEST-CHANGE, qse): the old fixed `column` is `DialogActions` now. At a phone width the pair
    // stacks with the primary last in source order; the layout and the order are proved by `describeNativeFooter`
    // below.
    it('is DialogActions: Choose now then Publish anyway in the tree, the primary last', () => {
        renderSheet();

        const chooseNow = screen.getByRole('button', { name: 'Choose now' });
        const publish = screen.getByRole('button', { name: 'Publish anyway' });

        expect(chooseNow.compareDocumentPosition(publish) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    // CL-394 (designer D77): this ask stops the action just taken until the cook chooses, so from 600 dp it is a
    // centred dialog 448 dp wide; on a phone it is a bottom sheet.
    it('is a centred dialog 448 dp wide from 600 dp, and a bottom sheet below it', () => {
        windowWidth(834);
        renderSheet();
        const dialog = screen
            .getByRole('heading', { name: '4 ingredients have no food yet' })
            .closest('[role="dialog"]');

        expect(dialog === null ? undefined : getComputedStyle(dialog).maxWidth).toBe('448px');
        cleanup();

        windowWidth(390);
        renderSheet();
        const phone = screen
            .getByRole('heading', { name: '4 ingredients have no food yet' })
            .closest('[role="dialog"]');

        expect(phone === null ? undefined : getComputedStyle(phone).maxWidth).not.toBe('448px');
    });
});

describeNativeFooter({
    name: 'PublishOpenChoicesSheet',
    layout: RECIPE_FOOTERS.publishOpenChoices,
    order: ['Choose now', 'Publish anyway'],
    renderAt: (textScale) => {
        renderWithTamagui(
            <PublishOpenChoicesSheet
                open
                facts={FACTS}
                onChooseNow={vi.fn()}
                onPublishAnyway={vi.fn()}
                onOpenChange={vi.fn()}
            />,
            'light',
            textScale,
        );
    },
});
