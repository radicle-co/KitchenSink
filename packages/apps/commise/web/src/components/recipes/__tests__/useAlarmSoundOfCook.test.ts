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
        const { result } = renderHook(() => useAlarmSoundOfCook('user_1'));

        result.current.play();

        expect(request).toHaveBeenCalledWith('cook.v2.alarm.user_1', expect.anything(), expect.any(Function));
    });
});
