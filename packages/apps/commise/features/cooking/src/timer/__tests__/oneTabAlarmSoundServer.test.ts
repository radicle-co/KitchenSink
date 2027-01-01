// @vitest-environment node
/**
 * The web root builds the sound while it renders on the server, where Node has Web Locks and there is no document.
 */
import { describe, expect, it, vi } from 'vitest';

import { createOneTabAlarmSound, watchBrowserPage } from '../oneTabAlarmSound.js';

describe('createOneTabAlarmSound with no document', () => {
    it('builds without touching the page (mutant: the server render throws)', () => {
        const build = () =>
            createOneTabAlarmSound({
                soundOf: () => ({ prime: vi.fn(), play: vi.fn(), stop: vi.fn() }),
                onFailure: vi.fn(),
                locks: { request: vi.fn(() => Promise.resolve()) },
                lockName: 'alarm',
                page: watchBrowserPage(),
            });

        expect(build).not.toThrow();
    });
});
