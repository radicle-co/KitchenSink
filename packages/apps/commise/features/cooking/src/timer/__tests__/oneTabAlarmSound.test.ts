/**
 * With several tabs open, one plays the alarm (KTD9a, decision 0232). Each "tab" is one wrapper over its own inner
 * sound, and all share one lock manager.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import { makeFakeLockManager } from '../../__fixtures__/fakeLockManager.js';
import { createOneTabAlarmSound, watchBrowserPage } from '../oneTabAlarmSound.js';

interface TabOptions {
    readonly visible?: boolean;
    /** Whether the page was in view at least once since it loaded. A visible one was. */
    readonly seen?: boolean;
    /** Whether the browser says a person has touched this page. */
    readonly activated?: boolean;
    /** Whether each `play` of this tab is refused. */
    readonly refuses?: boolean;
}

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function browser() {
    const locks = makeFakeLockManager();

    const tab = (options: TabOptions = {}) => {
        const visible = options.visible ?? true;
        const page = { visible, seen: options.seen ?? visible, activated: options.activated ?? false };
        const state = {
            primeFails: false,
            playing: false,
            looping: false,
            plays: 0,
            refuses: options.refuses ?? false,
        };
        const onFailure = vi.fn();
        const sound = createOneTabAlarmSound({
            soundOf: (report, onRefused) => ({
                // As the element does: a refused ring keeps its loop set, and the next prime starts it.
                prime: () => {
                    if (state.primeFails) {
                        report(new Error('the file is missing'), { alarmSound: 'prime' });
                    }

                    state.playing ||= state.looping && !state.refuses;
                },
                play: () => {
                    state.plays += 1;
                    state.looping = true;

                    if (state.refuses) {
                        report(new Error('NotAllowedError'), { alarmSound: 'play' });
                        onRefused();
                    } else {
                        state.playing = true;
                    }
                },
                stop: () => {
                    state.playing = false;
                    state.looping = false;
                },
            }),
            onFailure,
            locks,
            lockName: 'alarm',
            page: () => page,
        });

        return { sound, page, state, onFailure };
    };

    return { locks, tab };
}

/** Two tapped tabs the cook does not see. */
const hiddenPair = (tab: ReturnType<typeof browser>['tab'], first: TabOptions = {}) =>
    [tab({ visible: false, activated: true, ...first }), tab({ visible: false, activated: true })] as const;

describe('one tab plays (KTD9a)', () => {
    it('plays in one of two tabs that ring together (mutant: every tab sounds)', async () => {
        const [a, b] = hiddenPair(browser().tab);

        a.sound.play();
        b.sound.play();
        await settle();

        expect([a.state.playing, b.state.playing]).toEqual([true, false]);
    });

    it('hands the sound to the waiting tab when the playing one lets go', async () => {
        const [a, b] = hiddenPair(browser().tab);
        a.sound.play();
        b.sound.play();
        await settle();

        a.sound.stop();
        await settle();

        expect([a.state.playing, b.state.playing]).toEqual([false, true]);
    });

    it('gives the sound to a visible, tapped tab, and back to the hidden one when that lets go', async () => {
        const { tab } = browser();
        const hidden = tab({ visible: false, activated: true });
        const visible = tab({ activated: true });
        hidden.sound.play();
        await settle();

        visible.sound.play();
        await settle();
        expect([hidden.state.playing, visible.state.playing]).toEqual([false, true]);

        visible.sound.stop();
        await settle();
        expect(hidden.state.playing).toBe(true);
    });

    it('takes the sound over when the cook comes back to a tapped tab', async () => {
        const { tab } = browser();
        const a = tab({ activated: true });
        const b = tab({ visible: false, activated: true });
        a.sound.play();
        b.sound.play();
        await settle();

        a.page.visible = false;
        b.page.visible = true;
        b.sound.play();
        await settle();

        expect([a.state.playing, b.state.playing]).toEqual([false, true]);
    });

    it('lets a visible tab that was never tapped wait, never steal', async () => {
        const { tab } = browser();
        const hidden = tab({ visible: false, activated: true });
        const untapped = tab();
        hidden.sound.play();
        await settle();

        untapped.sound.play();
        await settle();

        expect([hidden.state.playing, untapped.state.plays]).toEqual([true, 0]);
    });

    it('counts a prime as a tap', async () => {
        const { tab } = browser();
        const hidden = tab({ visible: false, activated: true });
        const primed = tab();
        primed.sound.prime();
        hidden.sound.play();
        await settle();

        primed.sound.play();
        await settle();

        expect([hidden.state.playing, primed.state.playing]).toEqual([false, true]);
    });

    it('never asks from a hidden tab that was never tapped', async () => {
        const { tab, locks } = browser();
        const a = tab({ visible: false });

        a.sound.play();
        await settle();

        expect([locks.isHeld('alarm'), locks.waitingCount(), a.state.plays]).toEqual([false, 0, 0]);
    });

    it('does not sound in a waiting tab after its ring ended (mutant: the wait is not cancelled)', async () => {
        const { tab, locks } = browser();
        const [a, b] = hiddenPair(tab);
        a.sound.play();
        b.sound.play();
        await settle();

        b.sound.stop();
        a.sound.stop();
        await settle();

        expect([b.state.plays, locks.isHeld('alarm'), locks.waitingCount()]).toEqual([0, false, 0]);
    });

    it('does not take the lock again on a tap while it holds it (mutant: it steals from itself)', async () => {
        const a = browser().tab({ activated: true });
        a.sound.play();
        await settle();

        a.sound.prime();
        await settle();

        expect(a.state.plays).toBe(1);
    });

    it('plays again when told to while it holds the lock (mutant: a second play is lost)', async () => {
        const a = browser().tab({ activated: true });
        a.sound.play();
        await settle();

        a.sound.play();
        await settle();

        expect(a.state.plays).toBe(2);
    });

    it('asks nothing on a tap with no ring (mutant: every tap sounds the alarm)', async () => {
        const { tab, locks } = browser();
        const a = tab();

        a.sound.prime();
        await settle();

        expect([a.state.plays, locks.isHeld('alarm'), locks.waitingCount()]).toEqual([0, false, 0]);
    });

    it('takes its wait back when its ring ends (mutant: the wait stays queued)', async () => {
        const { tab, locks } = browser();
        const [a, b] = hiddenPair(tab);
        a.sound.play();
        b.sound.play();
        await settle();
        expect(locks.waitingCount()).toBe(1);

        b.sound.stop();

        expect(locks.waitingCount()).toBe(0);
    });

    it('waits once, however often it is told to play (mutant: one wait for each play)', async () => {
        const { tab, locks } = browser();
        const [a, b] = hiddenPair(tab);
        a.sound.play();
        b.sound.play();
        await settle();

        b.sound.play();
        await settle();

        expect(locks.waitingCount()).toBe(1);
    });

    it('drops its wait when it comes to steal (mutant: the old wait stays queued)', async () => {
        const { tab, locks } = browser();
        const [a, b] = hiddenPair(tab);
        a.sound.play();
        b.sound.play();
        await settle();

        b.page.visible = true;
        b.sound.prime();
        await settle();

        // The one wait left is the tab that lost the sound.
        expect([b.state.playing, locks.waitingCount()]).toEqual([true, 1]);
    });

    it('leaves no wait behind once the holder stops (mutant: the next tab keeps waiting)', async () => {
        const { tab, locks } = browser();
        const [a, b] = hiddenPair(tab);
        a.sound.play();
        b.sound.play();
        await settle();

        a.sound.stop();
        await settle();

        expect([b.state.playing, locks.waitingCount()]).toEqual([true, 0]);
    });

    it('leaves the lock free when the ring ends while a steal is on its way', async () => {
        const { tab, locks } = browser();
        const a = tab({ activated: true });

        a.sound.play();
        a.sound.stop();
        await settle();

        expect([a.state.plays, locks.isHeld('alarm')]).toEqual([0, false]);
    });
});

describe('a page that was seen and is hidden now, never tapped', () => {
    it('sounds when it is alone (mutant: only a tapped tab may wait)', async () => {
        const a = browser().tab({ visible: false, seen: true });

        a.sound.play();
        await settle();

        expect(a.state.playing).toBe(true);
    });

    it('waits, and never steals from the tab that sounds', async () => {
        const { tab, locks } = browser();
        const sounding = tab({ visible: false, activated: true });
        const seen = tab({ visible: false, seen: true });
        sounding.sound.play();
        await settle();

        seen.sound.play();
        await settle();

        expect([sounding.state.playing, seen.state.plays, locks.waitingCount()]).toEqual([true, 0, 1]);
    });
});

/** Locks that answer only when the test says so, to put a browser's events in an order the stand-in does not. */
function heldBackLocks() {
    const calls: { steal: boolean; grant: () => void; reject: () => void }[] = [];
    const locks = {
        request: (_name: string, options: { readonly steal?: boolean }, callback: () => unknown) =>
            new Promise((_resolve, reject) => {
                calls.push({
                    steal: options.steal === true,
                    grant: () => void callback(),
                    reject: () => {
                        reject(new DOMException('broken', 'AbortError'));
                    },
                });
            }),
    };
    const inner = { prime: vi.fn(), play: vi.fn(), stop: vi.fn() };
    let refuse = (): void => undefined;
    const sound = createOneTabAlarmSound({
        soundOf: (_report, onRefused) => {
            refuse = onRefused;

            return inner;
        },
        onFailure: vi.fn(),
        locks,
        lockName: 'alarm',
        page: () => ({ visible: true, seen: true, activated: true }),
    });

    return {
        calls,
        inner,
        sound,
        refuse: () => {
            refuse();
        },
    };
}

describe('a steal that is stolen before it ran', () => {
    it('never plays when its callback comes late, and waits instead (mutant: two tabs sound)', async () => {
        const { calls, inner, sound } = heldBackLocks();
        sound.play();

        calls[0]?.reject();
        await settle();
        calls[0]?.grant();

        expect(inner.play).not.toHaveBeenCalled();
        expect(calls.map((call) => call.steal)).toEqual([true, false]);
    });

    it('waits also when its callback never comes (mutant: the steal stays pending for ever)', async () => {
        const { calls, inner, sound } = heldBackLocks();
        sound.play();

        calls[0]?.reject();
        await settle();
        calls[1]?.grant();

        expect(inner.play).toHaveBeenCalledTimes(1);
    });

    it('is still pending after the late callback of an earlier ring (mutant: one flag for both steals)', () => {
        const { calls, sound } = heldBackLocks();
        sound.play();
        sound.stop();
        sound.play();

        calls[0]?.grant();
        sound.play();

        expect(calls).toHaveLength(2);
    });
});

describe('a grant that arrives after its ring ended', () => {
    it('plays once, for the ring that asked (mutant: any grant counts)', () => {
        const { calls, inner, sound } = heldBackLocks();
        sound.play();
        sound.stop();
        sound.play();

        calls[0]?.grant();
        calls[1]?.grant();

        expect(inner.play).toHaveBeenCalledTimes(1);
    });
});

describe('a refused tab that another one then steals from', () => {
    it('does not ask again in the same ring (mutant: it waits again and tries twice)', async () => {
        const { calls, sound, refuse } = heldBackLocks();
        sound.play();
        calls[0]?.grant();

        // The browser's steal lands before this tab's release does.
        refuse();
        calls[0]?.reject();
        await settle();

        expect(calls).toHaveLength(1);
    });
});

describe('the browser page', () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    const view = (state: 'visible' | 'hidden') => {
        vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
        document.dispatchEvent(new Event('visibilitychange'));
    };

    const ringIn = (before: () => void, loaded: 'visible' | 'hidden' = 'hidden') => {
        const request = vi.fn<(name: string, options: object) => Promise<never>>(() => new Promise(() => undefined));
        view(loaded);
        const sound = createOneTabAlarmSound({
            soundOf: () => ({ prime: vi.fn(), play: vi.fn(), stop: vi.fn() }),
            onFailure: vi.fn(),
            locks: { request },
            lockName: 'alarm',
            page: watchBrowserPage(),
        });

        before();
        sound.play();

        return request;
    };

    it('remembers that it was in view once', () => {
        const request = ringIn(() => {
            view('visible');
            view('hidden');
        });

        expect(request).toHaveBeenCalledTimes(1);
    });

    it('counts a page that loaded in view and was then left (mutant: only a later return counts)', () => {
        expect(
            ringIn(() => {
                view('hidden');
            }, 'visible'),
        ).toHaveBeenCalledTimes(1);
    });

    it('does not ask from a page that was never in view', () => {
        expect(ringIn(() => undefined)).not.toHaveBeenCalled();
    });

    it.each([true, false])(
        'takes the sound without a prime only if the browser saw a tap: %s (mutant: its word is not read)',
        (hasBeenActive) => {
            Object.defineProperty(navigator, 'userActivation', { configurable: true, value: { hasBeenActive } });

            const request = ringIn(() => undefined, 'visible');
            Reflect.deleteProperty(navigator, 'userActivation');

            // A steal after a tap, and a wait without one.
            expect(Object.keys(request.mock.calls[0]?.[1] ?? {})).toEqual([hasBeenActive ? 'steal' : 'signal']);
        },
    );
});

describe('a refused play', () => {
    it('gives the lock back, so the next tab sounds (mutant: the refused tab keeps it)', async () => {
        const [a, b] = hiddenPair(browser().tab, { refuses: true });

        a.sound.play();
        b.sound.play();
        await settle();

        expect(b.state.playing).toBe(true);
    });

    it('is tried once with one tab, and again at the next tap', async () => {
        const { tab, locks } = browser();
        const a = tab({ activated: true, refuses: true });
        a.sound.play();
        await settle();
        expect([a.state.plays, locks.isHeld('alarm')]).toEqual([1, false]);

        a.state.refuses = false;
        a.sound.prime();
        await settle();

        expect(a.state.playing).toBe(true);
    });

    it('does not sound on a tap while another tab holds the lock', async () => {
        const [a, b] = hiddenPair(browser().tab, { refuses: true });
        a.sound.play();
        b.sound.play();
        await settle();

        a.state.refuses = false;
        a.sound.prime();
        await settle();

        expect([a.state.playing, b.state.playing]).toEqual([false, true]);
    });

    it("reports the ring's failure after a tap's failure (mutant: the tap uses up the report)", async () => {
        const a = browser().tab({ activated: true, refuses: true });
        a.state.primeFails = true;

        a.sound.prime();
        a.sound.play();
        await settle();

        expect(a.onFailure).toHaveBeenCalledTimes(2);
    });

    it('is reported once for each ring', async () => {
        const { tab } = browser();
        const a = tab({ activated: true, refuses: true });
        a.sound.play();
        await settle();
        a.sound.play();
        await settle();
        // The return to the tab asks and tries again; only the report is not repeated.
        expect([a.state.plays, a.onFailure.mock.calls.length]).toEqual([2, 1]);

        a.sound.stop();
        a.sound.play();
        await settle();

        expect(a.onFailure).toHaveBeenCalledTimes(2);
    });
});

describe('a browser that gives no lock', () => {
    it('sounds in this tab and reports once (mutant: the alarm is silent)', async () => {
        const refusal = new DOMException('locks are blocked here', 'SecurityError');
        const inner = { prime: vi.fn(), play: vi.fn(), stop: vi.fn() };
        const onFailure = vi.fn();
        const request = vi.fn(() => Promise.reject(refusal));
        const sound = createOneTabAlarmSound({
            soundOf: () => inner,
            onFailure,
            locks: { request },
            lockName: 'alarm',
            page: () => ({ visible: true, seen: true, activated: true }),
        });

        sound.play();
        await settle();
        sound.play();
        await settle();

        expect(inner.play).toHaveBeenCalledTimes(2);
        expect(request).toHaveBeenCalledTimes(2);
        expect(onFailure).toHaveBeenCalledExactlyOnceWith(refusal, { alarmSound: 'lock' });
    });
});

describe('a browser that refuses the lock after the ring ended', () => {
    it('stays silent (mutant: the late refusal plays)', async () => {
        const inner = { prime: vi.fn(), play: vi.fn(), stop: vi.fn() };
        const sound = createOneTabAlarmSound({
            soundOf: () => inner,
            onFailure: vi.fn(),
            locks: { request: () => Promise.reject(new DOMException('locks are blocked here', 'SecurityError')) },
            lockName: 'alarm',
            page: () => ({ visible: true, seen: true, activated: true }),
        });

        sound.play();
        sound.stop();
        await settle();

        expect(inner.play).not.toHaveBeenCalled();
    });
});

describe('without Web Locks', () => {
    it('is the inner sound itself', () => {
        const inner = { prime: vi.fn(), play: vi.fn(), stop: vi.fn() };
        const sound = createOneTabAlarmSound({
            soundOf: () => inner,
            onFailure: vi.fn(),
            locks: undefined,
            lockName: 'alarm',
            page: () => ({ visible: true, seen: true, activated: true }),
        });

        expect(sound).toBe(inner);
    });
});
