/**
 * The one way an app-moved focus is made (plan 0014, RT1): the screen-reader cursor moves, then the nearest scroller host
 * is told to keep the node above the snackbar.
 *
 * Mutation lens: send `clear` without moving, move without sending it, or keep the request after the sender unmounts.
 */
import { renderHook, render } from '@testing-library/react';
import { createElement, createRef, type FC, type ReactNode } from 'react';
import { AccessibilityInfo, View } from 'react-native';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { FieldRevealContext, type FieldRevealer } from '../../fieldReveal/fieldRevealContext.js';
import { useMoveFocus } from '../useMoveFocus.native.js';
import { useScreenReaderFocusOnMount } from '../useScreenReaderFocusOnMount.native.js';
import { useScreenReaderFocusOnSignal } from '../useScreenReaderFocusOnSignal.native.js';

const release = vi.fn();
const reveal = vi.fn<FieldRevealer>(() => release);
const wrapper: FC<{ readonly children: ReactNode }> = ({ children }) =>
    createElement(FieldRevealContext.Provider, { value: reveal }, children);

/** A mounted host node, as a sender's ref holds it. */
function hostNode(): View {
    const ref = createRef<View>();

    render(<View ref={ref} />);

    if (ref.current === null) {
        throw new Error('The node did not mount.');
    }

    return ref.current;
}

afterEach(() => {
    vi.clearAllMocks();
});

const OnMount: FC = () => <View ref={useScreenReaderFocusOnMount()} />;
const OnSignal: FC<{ readonly signal: number }> = ({ signal }) => <View ref={useScreenReaderFocusOnSignal(signal)} />;

describe('useMoveFocus', () => {
    it('moves the cursor, then asks the host to keep the node clear, and releases it on unmount', () => {
        const move = vi.spyOn(AccessibilityInfo, 'sendAccessibilityEvent');
        const { result, unmount } = renderHook(() => useMoveFocus(), { wrapper });

        const node = hostNode();

        result.current(node);

        expect(move).toHaveBeenCalledBefore(reveal);
        expect(reveal).toHaveBeenCalledExactlyOnceWith({ kind: 'clear', field: node });
        expect(release).not.toHaveBeenCalled();

        unmount();

        expect(release).toHaveBeenCalledOnce();
    });

    it('asks for nothing with no node', () => {
        const { result } = renderHook(() => useMoveFocus(), { wrapper });

        result.current(null);

        expect(reveal).not.toHaveBeenCalled();
    });

    it('is what a mount uses, once', () => {
        const { rerender } = render(<OnMount />, { wrapper });
        rerender(<OnMount />);

        expect(reveal).toHaveBeenCalledOnce();
    });

    it('is what a signal uses, on a change and not on mount', () => {
        const { rerender } = render(<OnSignal signal={0} />, { wrapper });

        expect(reveal).not.toHaveBeenCalled();

        rerender(<OnSignal signal={1} />);

        expect(reveal).toHaveBeenCalledOnce();
    });
});
