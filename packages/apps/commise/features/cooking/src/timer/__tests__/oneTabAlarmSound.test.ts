/**
 * With several tabs open, one plays the alarm (KTD9a, decision 0232). Each "tab" is one wrapper over its own inner
 * sound, and all share one lock manager.
 */
import { describe, expect, it, vi } from 'vitest';

import { makeFakeLockManager } from '../../__fixtures__/fakeLockManager.js';
import { createOneTabAlarmSound } from '../oneTabAlarmSound.js';

interface TabOptions {
    readonly visible?: boolean;
    /** Whether the browser says a person has touched this page. */
    readonly activated?: boolean;
    /** Whether each `play` of this tab is refused. */
    readonly refuses?: boolean;
}

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function browser() {
    const locks = makeFakeLockManager();

    const tab = (options: TabOptions = {}) => {
        const page = { visible: options.visible ?? true, activated: options.activated ?? false };
        const state = { playing: false, looping: false, plays: 0, refuses: options.refuses ?? false };
        const onFailure = vi.fn();
        const sound = createOneTabAlarmSound({
            soundOf: (report, onRefused) => ({
                // As the element does: a refused ring keeps its loop set, and the next prime starts it.
                prime: () => {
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

    it('leaves the lock free when the ring ends while a steal is on its way', async () => {
        const { tab, locks } = browser();
        const a = tab({ activated: true });

        a.sound.play();
        a.sound.stop();
        await settle();

        expect([a.state.plays, locks.isHeld('alarm')]).toEqual([0, false]);
    });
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
            page: () => ({ visible: true, activated: true }),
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

describe('without Web Locks', () => {
    it('is the inner sound itself', () => {
        const inner = { prime: vi.fn(), play: vi.fn(), stop: vi.fn() };
        const sound = createOneTabAlarmSound({
            soundOf: () => inner,
            onFailure: vi.fn(),
            locks: undefined,
            lockName: 'alarm',
        });

        expect(sound).toBe(inner);
    });
});
