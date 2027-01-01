/** A phone is pressed with a finger. */
import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { usePressWord } from '../usePressWord.native.js';

describe('usePressWord (native)', () => {
    it('says tap', () => {
        expect(renderHook(() => usePressWord()).result.current).toBe('tap');
    });
});
