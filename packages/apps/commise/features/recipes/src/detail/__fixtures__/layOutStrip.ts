/** The layout step of a test of the native photo strip, which draws no slide before it knows its width. */
import { resizeObserver as observer } from '@commise/ui/testing/resize-observer';
import { act, screen } from '@testing-library/react';
import { vi } from 'vitest';

/**
 * Lay the native photo strip out at `width`, so it draws its slides: the carousel's container is the node labelled
 * "Recipe photos". The caller runs on fake timers.
 *
 * @sideEffect Sets the container's width and runs the pending timers.
 */
export function layOutStrip(width: number): void {
    const container = screen.getByLabelText('Recipe photos');

    Object.defineProperty(container, 'offsetWidth', { value: width, configurable: true });
    act(() => {
        observer.callback?.(
            [...observer.observed].map((target) => ({ target }) as unknown as ResizeObserverEntry),
            {} as ResizeObserver,
        );
    });
    act(() => {
        vi.runOnlyPendingTimers();
    });
}
