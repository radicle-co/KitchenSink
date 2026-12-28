/**
 * An element shows itself once, when it first reports its layout, if it is hidden (a refused erase's error line, which
 * the cook must see without a scroll). It waits for that report because Android runs the host's scroll before it mounts
 * the new content in the same batch, so a request sent at mount meets the old, shorter content. It sends the reveal
 * host one `nearest` request at the first report and releases it on unmount. Later reports and re-renders send
 * nothing more, so a footer that moves around it does not scroll the dialog a second time. These rows prove WHEN the
 * request goes; only a phone proves the native order.
 */
import { act, cleanup } from '@testing-library/react';
import { type FC, type ReactNode } from 'react';
import { View } from 'react-native';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { FieldRevealContext, type FieldRevealer } from '@commise/ui/field-reveal';
import { reportHeightOf } from '@commise/ui/testing/layout-report';
import { render } from '@commise/ui/testing/tamagui';

import { useNearestOnFirstLayout } from '../useNearestOnFirstLayout.native.js';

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

/** An element that spreads the hook's node and layout handler onto its box. */
const Line: FC = () => {
    const line = useNearestOnFirstLayout();

    return <View {...line} testID="line" />;
};

/** Mount the line in a host, and report a layout for it as the device does. */
function mounted() {
    const hostFor = hosted();
    const rendered = render(
        <hostFor.Host>
            <Line />
        </hostFor.Host>,
    );

    const report = (height = 40): void => {
        act(() => {
            reportHeightOf(rendered.getByTestId('line'), height);
        });
    };

    return { ...hostFor, ...rendered, report };
}

describe('useNearestOnFirstLayout', () => {
    it('L1: sends nothing while the element is mounted and has not reported its layout', () => {
        const { revealer } = mounted();

        expect(revealer).not.toHaveBeenCalled();
    });

    it('L2: sends one nearest request carrying the element’s own node at its first layout report', () => {
        const { getByTestId, report, revealer } = mounted();

        report();

        expect(revealer).toHaveBeenCalledExactlyOnceWith({ kind: 'nearest', field: getByTestId('line') });
    });

    it('L3: asks once, however often the element reports again or re-renders', () => {
        const { Host, rerender, report, revealer } = mounted();

        report();
        report(60);
        rerender(
            <Host>
                <Line />
            </Host>,
        );
        report(80);

        expect(revealer).toHaveBeenCalledTimes(1);
    });

    it('L4: sends no request when it unmounts before its first report, and releases it when it unmounts after', () => {
        const before = mounted();

        before.unmount();

        expect(before.revealer).not.toHaveBeenCalled();
        expect(before.release).not.toHaveBeenCalled();

        const after = mounted();

        after.report();

        expect(after.release).not.toHaveBeenCalled();

        after.unmount();

        expect(after.revealer).toHaveBeenCalledTimes(1);
        expect(after.release).toHaveBeenCalledTimes(1);
    });
});
