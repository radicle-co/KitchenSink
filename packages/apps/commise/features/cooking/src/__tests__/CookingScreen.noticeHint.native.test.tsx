/**
 * The native load error: Try again is described by the notice's body (`@commise/ui/state-notice`).
 *
 * react-native-web maps an accessibility hint to nothing in the DOM, so this file stands in for `Pressable` and reads
 * the props the button hands it, as `ButtonDescription.native.test.tsx` does.
 */
import { render } from '@commise/ui/testing/tamagui';
import { cleanup } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const seen = vi.hoisted(() => ({ buttons: [] as Record<string, unknown>[] }));

vi.mock('react-native', async (importOriginal) => {
    const actual = await importOriginal<typeof import('react-native')>();
    const { createElement, Fragment } = await import('react');

    return {
        ...actual,
        Pressable: (props: Record<string, unknown>) => {
            seen.buttons.push(props);

            return createElement(Fragment);
        },
    };
});

import { makeCookingWrapper } from '../__fixtures__/makeCookingWrapper.native.js';
import { CookingScreen } from '../CookingScreen.native.js';

afterEach(cleanup);

const { Wrapper } = makeCookingWrapper();

describe('CookingScreen (native): the load error’s actions', () => {
    it('hands the body to Try again as its hint, and none to the way back', () => {
        render(
            <Wrapper>
                <CookingScreen
                    recipeId="r1"
                    read={{ kind: 'failed', offline: false, retry: vi.fn() }}
                    onLeave={vi.fn()}
                    onEdit={vi.fn()}
                    onHome={vi.fn()}
                />
            </Wrapper>,
        );
        const hintOf = (label: string) =>
            seen.buttons.find((props) => props['accessibilityLabel'] === label)?.['accessibilityHint'];

        expect(hintOf('Try again')).toBe('Check your connection, then try again.');
        expect(hintOf('Back to the recipe')).toBeUndefined();
        expect(seen.buttons.some((props) => props['accessibilityLabel'] === 'Back to the recipe')).toBe(true);
    });
});
