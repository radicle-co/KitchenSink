/**
 * The top inset a PAGE pads (`docs/design/offlineNotice.md` §7): the device's, or none while a notice above the page holds
 * it. A window over the page starts at the top of the screen, so it keeps the device's.
 */
import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { OverlayDepthContext } from '../../overlay/overlayDepthContext.js';
import { PageTopTakenContext } from '../../syncNotice/pageTopContext.js';
import { usePageTopInset } from '../usePageTopInset.native.js';

vi.mock('react-native-safe-area-context', () => ({
    useSafeAreaInsets: () => ({ top: 47, right: 0, bottom: 34, left: 0 }),
}));

describe('usePageTopInset', () => {
    it.each([
        ['nothing above the page', false, 0, 47],
        ['a notice above the page', true, 0, 0],
        ['a window over the page, a notice above it', true, 1, 47],
    ])('%s', (_case, taken, depth, expected) => {
        const wrapper = ({ children }: { readonly children: ReactNode }) => (
            <PageTopTakenContext value={taken}>
                <OverlayDepthContext value={depth}>{children}</OverlayDepthContext>
            </PageTopTakenContext>
        );

        expect(renderHook(() => usePageTopInset(), { wrapper }).result.current).toBe(expected);
    });
});
