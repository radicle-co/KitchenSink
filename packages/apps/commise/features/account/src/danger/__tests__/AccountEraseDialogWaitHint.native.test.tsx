/**
 * The waiting reason is the confirm button's description (`accessibilityHint`). react-native-web maps a hint to nothing
 * in the DOM, so `Pressable` is stood in for and its props are read, as `ButtonDescription.native.test.tsx` does.
 */
import { cleanup } from '@testing-library/react';
import { render } from '@commise/ui/testing/tamagui';
import { afterEach, describe, expect, it, vi } from 'vitest';

const seen = vi.hoisted(() => ({ buttons: [] as Record<string, unknown>[] }));

vi.mock('react-native', async (importOriginal) => {
    const actual = await importOriginal<typeof import('react-native')>();
    const { createElement } = await import('react');

    return {
        ...actual,
        Pressable: (props: Record<string, unknown>) => {
            seen.buttons.push(props);

            return createElement(actual.View, null);
        },
    };
});

import { makeCompleteElection } from '../__fixtures__/index.js';
import { AccountEraseDialog } from '../AccountEraseDialog.native.js';

afterEach(() => {
    cleanup();
    seen.buttons = [];
});

const noop = () => undefined;

const hintOfConfirm = (waitsForRecipes: boolean): unknown => {
    render(
        <AccountEraseDialog
            open
            election={makeCompleteElection()}
            canConfirm={false}
            waitsForRecipes={waitsForRecipes}
            waitEnded={false}
            selectedRecipeIds={[]}
            onToggleRecipe={noop}
            phrase=""
            onPhraseChange={noop}
            onConfirm={noop}
            onCancel={noop}
        />,
    );

    return seen.buttons.filter((props) => props['accessibilityLabel'] === 'Erase my data').at(-1)?.[
        'accessibilityHint'
    ];
};

describe('AccountEraseDialog (native) — the description of the waiting button', () => {
    it('is the waiting reason while it waits', () => {
        expect(hintOfConfirm(true)).toBe('You can erase your data once your recipes have loaded.');
    });

    it('is absent otherwise', () => {
        expect(hintOfConfirm(false)).toBeUndefined();
    });
});
