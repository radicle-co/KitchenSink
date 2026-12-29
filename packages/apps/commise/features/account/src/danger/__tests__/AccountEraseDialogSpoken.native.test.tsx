// @vitest-environment jsdom
/**
 * What iOS is told after a refused press, when the failure and the locked sentence arrive in one drawing: the failure
 * first and at once, then the sentence, queued behind it. `Platform.OS` and the announce call are doubled because
 * react-native-web has no announcement channel.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup } from '@testing-library/react';
import { render } from '@commise/ui/testing/tamagui';
import { AccessibilityInfo } from 'react-native';

import { AccountEraseDialog } from '../AccountEraseDialog.native.js';
import { makeCancel, makeConfirm, makeFailure } from '../__fixtures__/index.js';
import { accountDangerMessages } from '../messages.js';

vi.mock('react-native', async (importOriginal) => {
    const actual = await importOriginal<typeof import('react-native')>();

    return {
        ...actual,
        Platform: { ...actual.Platform, OS: 'ios' },
        AccessibilityInfo: { ...actual.AccessibilityInfo, announceForAccessibilityWithOptions: vi.fn() },
    };
});

const { erase } = accountDangerMessages.en;
const announce = vi.mocked(AccessibilityInfo.announceForAccessibilityWithOptions);

afterEach(() => {
    cleanup();
    announce.mockClear();
});

const props = {
    open: true,
    children: null,
    confirm: makeConfirm({ disabled: false }),
    cancel: makeCancel(),
    alert: { line: '', occurrence: 0 },
    announcement: '',
    phrase: 'ERASE MY DATA',
    onPhraseChange: () => undefined,
};

describe('the erase dialog on iOS — a refused press that locks the choice', () => {
    it('says nothing when it opens', () => {
        render(<AccountEraseDialog {...props} />);

        expect(announce).not.toHaveBeenCalled();
    });

    it('says the failure at once, then the sentence behind it', () => {
        const { rerender } = render(<AccountEraseDialog {...props} />);

        rerender(
            <AccountEraseDialog {...props} {...makeFailure(erase.errorUnfinished)} announcement={erase.donateLocked} />,
        );

        expect(announce.mock.calls).toEqual([
            [erase.errorUnfinished, { queue: false }],
            [erase.donateLocked, { queue: true }],
        ]);
    });

    it('queues the sentence behind the failure when "recipes ready" was said before the press', () => {
        const { rerender } = render(<AccountEraseDialog {...props} />);
        rerender(<AccountEraseDialog {...props} announcement={erase.recipesReady} />);
        // The press empties the line, so the sentence does not replace the region's own older text.
        rerender(<AccountEraseDialog {...props} announcement="" />);
        announce.mockClear();

        rerender(
            <AccountEraseDialog {...props} {...makeFailure(erase.errorUnfinished)} announcement={erase.donateLocked} />,
        );

        expect(announce.mock.calls).toEqual([
            [erase.errorUnfinished, { queue: false }],
            [erase.donateLocked, { queue: true }],
        ]);
    });

    it('says a second failure in the same words again', () => {
        const { rerender } = render(<AccountEraseDialog {...props} />);
        rerender(<AccountEraseDialog {...props} {...makeFailure(erase.errorUnfinished)} />);
        announce.mockClear();

        rerender(
            <AccountEraseDialog
                {...props}
                errorLine={erase.errorUnfinished}
                alert={{ line: erase.errorUnfinished, occurrence: 2 }}
            />,
        );

        expect(announce.mock.calls).toEqual([[erase.errorUnfinished, { queue: false }]]);
    });
});
