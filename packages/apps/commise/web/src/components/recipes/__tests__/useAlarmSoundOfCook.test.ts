// @vitest-environment jsdom
/**
 * With Web Locks, the web's alarm sound plays only under the signed-in cook's own lock (KTD9a).
 */
import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useAlarmSoundOfCook } from '@/components/recipes/useAlarmSoundOfCook';

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('useAlarmSoundOfCook', () => {
    it("asks for the cook's alarm lock when a timer rings (mutant: no lock, or one name for every cook)", () => {
        const request = vi.fn(() => Promise.resolve());
        vi.stubGlobal('navigator', { locks: { request } });
        // As Clerk answers: nothing yet, then the cook.
        const { result, rerender } = renderHook(({ cook }: { cook?: string }) => useAlarmSoundOfCook(cook), {
            initialProps: {},
        });
        rerender({ cook: 'user_1' });

        result.current.play();

        expect(request).toHaveBeenCalledWith('cook.v2.alarm.user_1', expect.anything(), expect.any(Function));
    });

    it('keeps one sound while the cook stays, so the one a tap unlocked is the one that rings', () => {
        const { result, rerender } = renderHook(({ cook }: { cook?: string }) => useAlarmSoundOfCook(cook), {
            initialProps: { cook: 'user_1' },
        });
        const first = result.current;

        rerender({ cook: 'user_1' });
        expect(result.current).toBe(first);

        rerender({ cook: 'user_2' });
        expect(result.current).not.toBe(first);
    });

    it('adds no page listener while it renders (mutant: each sound watches the page itself)', () => {
        vi.stubGlobal('navigator', { locks: { request: vi.fn(() => Promise.resolve()) } });
        const listen = vi.spyOn(document, 'addEventListener');
        const { rerender } = renderHook(({ cook }: { cook?: string }) => useAlarmSoundOfCook(cook), {
            initialProps: { cook: 'user_1' },
            reactStrictMode: true,
        });

        rerender({ cook: 'user_2' });

        expect(listen.mock.calls.filter(([type]) => type === 'visibilitychange')).toEqual([]);
        listen.mockRestore();
    });
});
