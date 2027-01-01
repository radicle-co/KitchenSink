/** The timer provider on web: the cases are shared with the native file (`timerProviderCases.tsx`). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { hydrateRoot, type Root } from 'react-dom/client';
import { renderToString } from 'react-dom/server';

import { makeKeptStore } from '../../__fixtures__/makeKeptStore.js';
import { NULL_COOKING_HINT } from '../../timerSection/hintContext.js';
import { NULL_ALARM_SOUND } from '../alarmSound.js';
import { TimerProvider } from '../TimerProvider.js';
import { useCookingTimers } from '../useCookingTimers.js';
import { timerProviderCases } from './timerProviderCases.js';

/** The wake locks now held: the browser boundary, stubbed, since jsdom has no Wake Lock API. */
const locks = new Set<{ readonly release: () => Promise<void> }>();

beforeEach(() => {
    vi.stubGlobal('isSecureContext', true);
    Object.defineProperty(navigator, 'wakeLock', {
        configurable: true,
        value: {
            request: () => {
                const lock = {
                    released: false,
                    release: () => {
                        lock.released = true;
                        locks.delete(lock);

                        return Promise.resolve();
                    },
                };

                locks.add(lock);

                return Promise.resolve(lock);
            },
        },
    });
});

afterEach(() => {
    cleanup();
    locks.clear();
    Reflect.deleteProperty(navigator, 'wakeLock');
    vi.unstubAllGlobals();
});

describe('TimerProvider (web)', () => {
    timerProviderCases(() => locks.size);

    it('takes the wake lock again when a hidden tab comes back while a timer runs', async () => {
        let start: ReturnType<typeof useCookingTimers>['start'] | undefined;

        const Probe = (): null => {
            start = useCookingTimers().start;

            return null;
        };

        render(
            <TimerProvider subject="A" kept={makeKeptStore().kept} sound={NULL_ALARM_SOUND} hint={NULL_COOKING_HINT}>
                <Probe />
            </TimerProvider>,
        );
        await act(async () => {
            start?.({
                recipeId: 'roast',
                stepIndex: 0,
                stepDigest: 's1:0000000d',
                label: undefined,
                origin: { kind: 'added' },
                durationMs: 60_000,
            });
            await Promise.resolve();
        });

        // The browser drops the lock when the page is hidden.
        await Promise.all([...locks].map((lock) => lock.release()));
        expect(locks.size).toBe(0);

        await act(async () => {
            document.dispatchEvent(new Event('visibilitychange'));
            await Promise.resolve();
        });

        expect(locks.size).toBe(1);
    });

    it('asks for no wake lock when a server-rendered page hydrates with no timer', async () => {
        const request = vi.spyOn(navigator.wakeLock, 'request');
        const tree = (
            <TimerProvider subject="A" kept={makeKeptStore().kept} sound={NULL_ALARM_SOUND} hint={NULL_COOKING_HINT}>
                <p>page</p>
            </TimerProvider>
        );
        const container = document.createElement('div');

        container.append(...new DOMParser().parseFromString(renderToString(tree), 'text/html').body.childNodes);

        let root: Root | undefined;

        await act(async () => {
            root = hydrateRoot(container, tree);
            await Promise.resolve();
        });

        expect(request).not.toHaveBeenCalled();

        await act(async () => {
            root?.unmount();
            await Promise.resolve();
        });
    });
});
