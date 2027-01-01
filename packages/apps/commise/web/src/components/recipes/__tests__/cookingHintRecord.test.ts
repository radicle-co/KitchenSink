import { afterEach, describe, expect, it, vi } from 'vitest';

import { webCookingHintRecord } from '@/components/recipes/cookingHintRecord';

vi.mock('@/lib/sentryErrorReporter', () => ({ reportErrorToSentry: vi.fn() }));

afterEach(() => {
    window.localStorage.clear();
});

describe('the browser’s cooking hint record', () => {
    it('answers no on a new browser, and yes under its one key after it is marked', async () => {
        expect(await webCookingHintRecord.wasShown()).toBe(false);

        await webCookingHintRecord.markShown();

        // The key is a contract: a rename would show the hint again.
        expect(window.localStorage.getItem('commise.cookingHint.v1')).not.toBeNull();
        expect(await webCookingHintRecord.wasShown()).toBe(true);
    });
});
