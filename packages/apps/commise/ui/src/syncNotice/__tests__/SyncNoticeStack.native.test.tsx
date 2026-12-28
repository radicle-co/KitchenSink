/**
 * SyncNoticeStack (native): the in-flow column both notices sit in, ABOVE the navigator.
 *
 * ⛔ IT OWNS THE TOP INSET WHILE ANYTHING SHOWS (`offlineNotice.md` §7). The notice is the topmost element, and a card
 * drawn under the status bar drops out of the accessibility hierarchy. While nothing shows it takes no space at all,
 * so the screens below keep the inset they pad themselves.
 */
import { cleanup, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { render } from '../../testing/tamaguiTesting.native.js';
import { SyncNoticeStack } from '../SyncNoticeStack.native.js';

vi.mock('react-native-safe-area-context', () => ({
    useSafeAreaInsets: () => ({ top: 47, bottom: 34, left: 0, right: 0 }),
}));

afterEach(cleanup);

function column(): HTMLElement {
    const parent = screen.getByText('card').parentElement;

    if (parent === null) {
        throw new Error('the stack rendered no column');
    }

    return parent;
}

describe('SyncNoticeStack (native)', () => {
    it('⛔ tells the host its height at each layout, so the page`s keyboard room can count it', () => {
        const onHeightChange = vi.fn();
        render(
            <SyncNoticeStack active onHeightChange={onHeightChange}>
                <p>card</p>
            </SyncNoticeStack>,
        );
        const handler: unknown = Reflect.get(column(), '__reactLayoutHandler');

        if (typeof handler !== 'function') {
            throw new Error('the column carries no layout handler');
        }

        Reflect.apply(handler, undefined, [{ nativeEvent: { layout: { x: 0, y: 0, width: 390, height: 107 } } }]);

        expect(onHeightChange).toHaveBeenLastCalledWith(107);
    });

    // React Native's keyboard box reads the page's offset inside the page's own layout event, which comes in the same pass as
    // this column's: a height reported only from `onLayout` would reach it one keyboard event late.
    it('⛔ tells the host its height as it commits, before any layout event', async () => {
        const height = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(107);
        const onHeightChange = vi.fn();
        const stack = (active: boolean) => (
            <SyncNoticeStack active={active} onHeightChange={onHeightChange}>
                <p>card</p>
            </SyncNoticeStack>
        );
        const view = render(stack(true));

        // react-native-web answers `measure` on a timer; React Native answers it in the same tick.
        await waitFor(() => {
            expect(onHeightChange).toHaveBeenLastCalledWith(107);
        });

        height.mockReturnValue(0);
        view.rerender(stack(false));

        await waitFor(() => {
            expect(onHeightChange).toHaveBeenLastCalledWith(0);
        });
        height.mockRestore();
    });

    it('⛔ pads the top by the device inset while a notice shows', () => {
        render(
            <SyncNoticeStack active>
                <p>card</p>
            </SyncNoticeStack>,
        );

        expect(getComputedStyle(column()).paddingTop).toBe('47px');
        // The one gap between the last notice and the screen below, which adds no top inset of its own meanwhile.
        expect(getComputedStyle(column()).paddingBottom).toBe('var(--t-space-2)');
    });

    it('⛔ takes no space while nothing shows', () => {
        render(
            <SyncNoticeStack active={false}>
                <p>card</p>
            </SyncNoticeStack>,
        );

        expect(getComputedStyle(column()).paddingTop).toBe('0px');
        expect(getComputedStyle(column()).paddingBottom).toBe('0px');
    });
});
