/**
 * Native component tests for `ImportWizardLeave`, rendered through react-native-web under jsdom. Mirrors
 * `ImportWizardLeave.test.tsx`.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, screen } from '@testing-library/react';
import { fireEvent } from '@testing-library/dom';

vi.mock('react-native', async (importOriginal) => {
    const actual = await importOriginal<typeof import('react-native')>();

    return { ...actual, AccessibilityInfo: { ...actual.AccessibilityInfo, sendAccessibilityEvent: vi.fn() } };
});

// Explicit `.native.js` — tsc and the native config's resolver both map it to the `.native.tsx` leaf.
import { ImportWizardLeave } from '../ImportWizardLeave.native.js';
import { importMessages } from '../messages.js';
import { describeNativeFooter } from '@commise/ui/testing/dialog-actions-footer-native';
import { render, renderWithTamagui } from '@commise/ui/testing/tamagui';

import { RECIPE_FOOTERS } from '../../__tests__/sheetFooterFit.js';

const l = importMessages.en.leave;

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

describe('ImportWizardLeave (native)', () => {
    it('says what happens to every recipe, then Keep reviewing or Save and leave', () => {
        const onKeepReviewing = vi.fn();
        const onConfirm = vi.fn();
        render(
            <ImportWizardLeave
                open
                reviewed={14}
                total={309}
                resumeAt={15}
                onKeepReviewing={onKeepReviewing}
                onConfirm={onConfirm}
            />,
        );

        expect(screen.getByText(l.title)).toBeTruthy();
        expect(screen.getByText('You reviewed 14 of 309 recipes.')).toBeTruthy();
        expect(screen.getByText('The other 295 are saved now.')).toBeTruthy();
        expect(
            screen.getByText(
                'Matched foods and the usual defaults are set, and each default keeps its Default tag. Every other line is saved as written, with no food, for you to choose later.',
            ),
        ).toBeTruthy();
        expect(
            screen.getByText('They wait under “To review” in My recipes, and you can pick up at recipe 15.'),
        ).toBeTruthy();

        fireEvent.click(screen.getByRole('button', { name: l.keep }));
        fireEvent.click(screen.getByRole('button', { name: l.confirm }));

        expect(onKeepReviewing).toHaveBeenCalledTimes(1);
        expect(onConfirm).toHaveBeenCalledTimes(1);
    });

    // U11: stacked with the PRIMARY LAST, nearest the thumb; Save and leave used to come first, at the top.
    it('stacks Keep reviewing then Save and leave, the primary last', () => {
        render(
            <ImportWizardLeave
                open
                reviewed={14}
                total={309}
                resumeAt={15}
                onKeepReviewing={vi.fn()}
                onConfirm={vi.fn()}
            />,
        );

        const keep = screen.getByRole('button', { name: l.keep });
        const confirm = screen.getByRole('button', { name: l.confirm });

        expect(keep.compareDocumentPosition(confirm) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it('renders nothing while closed', () => {
        render(
            <ImportWizardLeave
                open={false}
                reviewed={14}
                total={309}
                resumeAt={15}
                onKeepReviewing={vi.fn()}
                onConfirm={vi.fn()}
            />,
        );

        expect(screen.queryByText(l.title)).toBeNull();
    });

    // CL-394 (designer D77): leaving the wizard stops the action just taken until the cook chooses, so from 600 dp
    // it is a centred dialog 448 dp wide; on a phone it is a bottom sheet.
    it('is a centred dialog 448 dp wide from 600 dp, and a bottom sheet below it', () => {
        const props = {
            open: true,
            reviewed: 14,
            total: 309,
            resumeAt: 15,
            onKeepReviewing: vi.fn(),
            onConfirm: vi.fn(),
        };
        windowWidth(834);
        render(<ImportWizardLeave {...props} />);
        const dialog = screen.getByText(l.title).closest('[role="dialog"]');

        expect(dialog === null ? undefined : getComputedStyle(dialog).maxWidth).toBe('448px');
        cleanup();

        windowWidth(390);
        render(<ImportWizardLeave {...props} />);
        const phone = screen.getByText(l.title).closest('[role="dialog"]');

        expect(phone === null ? undefined : getComputedStyle(phone).maxWidth).not.toBe('448px');
    });
});

describeNativeFooter({
    name: 'ImportWizardLeave',
    layout: RECIPE_FOOTERS.importWizardLeave,
    order: [l.keep, l.confirm],
    renderAt: (textScale) => {
        renderWithTamagui(
            <ImportWizardLeave
                open
                reviewed={14}
                total={309}
                resumeAt={15}
                onKeepReviewing={vi.fn()}
                onConfirm={vi.fn()}
            />,
            'light',
            textScale,
        );
    },
});
