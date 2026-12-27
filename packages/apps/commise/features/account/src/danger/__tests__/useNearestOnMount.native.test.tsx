/**
 * An element shows itself once when it mounts, if it is hidden (a refused erase's error line, which the cook must see
 * without a scroll): it sends the reveal host one `nearest` request on mount and releases it on unmount. A re-render
 * sends nothing more, so a footer that moves around it does not scroll the dialog a second time.
 */
import { cleanup } from '@testing-library/react';
import { type FC, type ReactNode } from 'react';
import { View } from 'react-native';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { FieldRevealContext, type FieldRevealer } from '@commise/ui/field-reveal';
import { render } from '@commise/ui/testing/tamagui';

import { useNearestOnMount } from '../useNearestOnMount.native.js';

afterEach(cleanup);

/** A host whose revealer is a spy, and the release it hands back. */
function hosted() {
    const release = vi.fn();
    const revealer = vi.fn<FieldRevealer>(() => release);
    const Host: FC<{ readonly children: ReactNode }> = ({ children }) => (
        <FieldRevealContext.Provider value={revealer}>{children}</FieldRevealContext.Provider>
    );

    return { release, revealer, Host };
}

/** An element that spreads the hook's node onto its box. */
const Line: FC = () => {
    const node = useNearestOnMount();

    return <View ref={node} testID="line" />;
};

describe('useNearestOnMount', () => {
    it('sends one nearest request carrying the element’s own node when it mounts', () => {
        const { revealer, Host } = hosted();
        const { getByTestId } = render(
            <Host>
                <Line />
            </Host>,
        );

        expect(revealer).toHaveBeenCalledExactlyOnceWith({ kind: 'nearest', field: getByTestId('line') });
    });

    it('asks once, however often the element re-renders', () => {
        const { revealer, Host } = hosted();
        const { rerender } = render(
            <Host>
                <Line />
            </Host>,
        );

        rerender(
            <Host>
                <Line />
            </Host>,
        );
        rerender(
            <Host>
                <Line />
            </Host>,
        );

        expect(revealer).toHaveBeenCalledTimes(1);
    });

    it('releases the request when the element unmounts', () => {
        const { release, revealer, Host } = hosted();
        const { unmount } = render(
            <Host>
                <Line />
            </Host>,
        );

        expect(release).not.toHaveBeenCalled();

        unmount();

        expect(revealer).toHaveBeenCalledTimes(1);
        expect(release).toHaveBeenCalledTimes(1);
    });
});
