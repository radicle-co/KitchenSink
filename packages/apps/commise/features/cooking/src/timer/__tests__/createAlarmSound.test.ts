/**
 * The web alarm sound, driven against a fake media element that records every call in order. It covers the port's
 * contract: nothing exists until the first call, the prime is an unmuted play then pause, and `play` and `stop` are
 * idempotent. THE RACE is the one that matters: Undo primes and then restores a timer that rings at once, so a
 * prime's late pause must not silence the alarm that `play` just started.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createAlarmSound } from '../createAlarmSound';

/** A stand-in for `HTMLAudioElement` that records calls, with a `play` the test settles by hand. */
class FakeAudio {
    static readonly instances: FakeAudio[] = [];
    readonly calls: string[] = [];
    muted = true;
    loop = false;
    paused = true;
    currentTime = 12;
    preload = '';
    private settlers: { resolve: () => void; reject: (reason: unknown) => void }[] = [];

    constructor(readonly src: string) {
        FakeAudio.instances.push(this);
    }

    play(): Promise<void> {
        this.calls.push(`play muted=${String(this.muted)} loop=${String(this.loop)} at=${String(this.currentTime)}`);
        this.paused = false;

        return new Promise((resolve, reject) => {
            this.settlers.push({ resolve, reject });
        });
    }

    pause(): void {
        this.calls.push('pause');
        this.paused = true;
    }

    /** Settle the oldest unsettled `play`. */
    settle(outcome: 'resolve' | Error = 'resolve'): void {
        const next = this.settlers.shift();

        if (outcome === 'resolve') {
            next?.resolve();
        } else {
            next?.reject(outcome);
        }
    }

    /** Reject the oldest unsettled `play` with any value, an `Error` or not. */
    rejectWith(reason: unknown): void {
        this.settlers.shift()?.reject(reason);
    }
}

const onFailure = vi.fn();

/** What a browser rejects `play()` with: a `DOMException`-like value carrying a `name`. */
const rejection = (name: string): Error => Object.assign(new Error(name), { name });

const only = (): FakeAudio => {
    const first = FakeAudio.instances.at(0);

    expect(FakeAudio.instances.length).toBeLessThanOrEqual(1);

    if (first === undefined) {
        throw new Error('no element was created');
    }

    return first;
};

beforeEach(() => {
    FakeAudio.instances.length = 0;
    onFailure.mockClear();
    vi.stubGlobal('Audio', FakeAudio);
});

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('createAlarmSound (web)', () => {
    it('creates no element until the first prime or play, and loads the file it was given', () => {
        const sound = createAlarmSound('/sounds/cookingAlarm.wav', onFailure);

        expect(FakeAudio.instances).toHaveLength(0);

        sound.stop();

        expect(FakeAudio.instances).toHaveLength(0);

        sound.prime();

        expect(only().src).toBe('/sounds/cookingAlarm.wav');
        expect(only().preload).toBe('auto');
    });

    it('primes UNMUTED and rewound, then pauses when the play resolves', async () => {
        const sound = createAlarmSound('/a.wav', onFailure);

        sound.prime();
        const element = only();

        expect(element.calls).toEqual(['play muted=false loop=false at=0']);

        element.settle();
        await Promise.resolve();

        expect(element.calls).toEqual(['play muted=false loop=false at=0', 'pause']);
    });

    it('keeps the audio session mixable at prime, so a tap never pauses the cook’s music', () => {
        const session = { type: 'auto' };

        vi.stubGlobal('navigator', { audioSession: session });
        createAlarmSound('/a.wav', onFailure).prime();

        expect(session.type).toBe('ambient');

        vi.stubGlobal('navigator', {});

        expect(() => {
            createAlarmSound('/a.wav', onFailure).prime();
        }).not.toThrow();
    });

    it('takes the playback session (the one that sounds on silent) only while ringing, and lets it go on stop', () => {
        const session = { type: 'auto' };
        const sound = createAlarmSound('/a.wav', onFailure);

        vi.stubGlobal('navigator', { audioSession: session });
        sound.prime();
        sound.play();

        expect(session.type).toBe('playback');

        sound.stop();

        expect(session.type).toBe('ambient');
    });

    it('plays on loop from the start, and a second play while playing does nothing', () => {
        const sound = createAlarmSound('/a.wav', onFailure);

        sound.play();
        sound.play();

        expect(only().calls).toEqual(['play muted=false loop=true at=0']);
    });

    it('stops: pauses, rewinds and clears the loop, and a second stop is safe', () => {
        const sound = createAlarmSound('/a.wav', onFailure);

        sound.play();
        only().currentTime = 7;
        sound.stop();
        sound.stop();

        const element = only();

        expect(element.paused).toBe(true);
        expect(element.loop).toBe(false);
        expect(element.currentTime).toBe(0);
    });

    it('plays again after a stop', () => {
        const sound = createAlarmSound('/a.wav', onFailure);

        sound.play();
        sound.stop();
        sound.play();

        expect(only().calls.filter((call) => call.startsWith('play'))).toHaveLength(2);
        expect(only().loop).toBe(true);
    });

    it('reports a ring the browser refused once, and not a prime that had no tap yet', async () => {
        const sound = createAlarmSound('/a.wav', onFailure);

        sound.prime();
        only().settle(rejection('NotAllowedError'));
        sound.play();
        only().settle(rejection('NotAllowedError'));
        await Promise.resolve();
        await Promise.resolve();

        expect(only().loop).toBe(true);
        expect(onFailure).toHaveBeenCalledTimes(1);
        expect(onFailure).toHaveBeenCalledWith(expect.any(Error), { alarmSound: 'play' });
    });

    it('a prime during a ring whose play was refused keeps the playback session, so the ring sounds on silent', () => {
        const session = { type: 'auto' };
        const sound = createAlarmSound('/a.wav', onFailure);

        vi.stubGlobal('navigator', { audioSession: session });
        sound.play();
        only().paused = true;
        sound.prime();

        expect(session.type).toBe('playback');
    });

    it('THE RACE: a prime resolving after play must not pause the alarm', async () => {
        const sound = createAlarmSound('/a.wav', onFailure);

        sound.prime();
        sound.play();
        only().settle();
        await Promise.resolve();

        const element = only();

        expect(element.calls.at(-1)).not.toBe('pause');
        expect(element.paused).toBe(false);
        expect(element.loop).toBe(true);
    });

    it('a prime while ringing does nothing', () => {
        const sound = createAlarmSound('/a.wav', onFailure);

        sound.play();
        sound.prime();

        expect(only().calls).toEqual(['play muted=false loop=true at=0']);
    });

    it('after a rejected play, the next prime unlocks again and nothing pauses it afterwards', async () => {
        const sound = createAlarmSound('/a.wav', onFailure);

        sound.play();
        only().paused = true;
        only().settle(rejection('NotAllowedError'));
        await Promise.resolve();
        await Promise.resolve();
        sound.prime();

        const element = only();

        expect(element.calls.filter((call) => call.startsWith('play'))).toHaveLength(2);
        expect(element.calls.at(-1)).toBe('play muted=false loop=true at=0');
    });

    it('a second prime before the first unlock settles unlocks again, rewound', () => {
        const sound = createAlarmSound('/a.wav', onFailure);

        sound.prime();
        sound.prime();

        expect(only().calls).toEqual(['play muted=false loop=false at=0', 'play muted=false loop=false at=0']);
    });

    it('after stop, the next prime works again', () => {
        const sound = createAlarmSound('/a.wav', onFailure);

        sound.play();
        sound.stop();
        sound.prime();

        expect(only().calls.at(-1)).toBe('play muted=false loop=false at=0');
    });

    it('reports a prime that failed for a real reason, but not a missing gesture or an interrupted play', async () => {
        const sound = createAlarmSound('/a.wav', onFailure);
        const real = rejection('NotSupportedError');

        sound.prime();
        only().settle(rejection('NotAllowedError'));
        sound.prime();
        only().settle(rejection('AbortError'));
        await Promise.resolve();
        await Promise.resolve();

        expect(onFailure).not.toHaveBeenCalled();

        sound.prime();
        only().settle(real);
        await Promise.resolve();
        await Promise.resolve();

        expect(onFailure).toHaveBeenCalledTimes(1);
        expect(onFailure).toHaveBeenCalledWith(real, { alarmSound: 'prime' });
    });

    it('reports a refused ring once per ring, and again on the next ring', async () => {
        const sound = createAlarmSound('/a.wav', onFailure);

        const flush = async (): Promise<void> => {
            await Promise.resolve();
            await Promise.resolve();
        };

        sound.play();
        only().paused = true;
        only().settle(rejection('NotAllowedError'));
        await flush();
        sound.play();
        only().paused = true;
        only().settle(rejection('NotAllowedError'));
        await flush();

        expect(onFailure).toHaveBeenCalledTimes(1);
        expect(onFailure).toHaveBeenCalledWith(expect.any(Error), { alarmSound: 'play' });

        sound.stop();
        sound.play();
        only().paused = true;
        only().settle(rejection('NotAllowedError'));
        await flush();

        expect(onFailure).toHaveBeenCalledTimes(2);
    });

    it('does not report the play that a stop interrupted', async () => {
        const sound = createAlarmSound('/a.wav', onFailure);

        sound.play();
        sound.stop();
        only().settle(rejection('AbortError'));
        await Promise.resolve();
        await Promise.resolve();

        expect(onFailure).not.toHaveBeenCalled();
    });

    it.each([
        { name: 'undefined', reason: undefined },
        { name: 'a plain object that only looks like an interrupted play', reason: { name: 'AbortError' } },
    ])('reports a play rejected with $name, which is not an Error', async ({ reason }) => {
        const sound = createAlarmSound('/a.wav', onFailure);

        sound.play();
        only().rejectWith(reason);
        await Promise.resolve();
        await Promise.resolve();

        expect(onFailure).toHaveBeenCalledTimes(1);
        expect(onFailure).toHaveBeenCalledWith(reason, { alarmSound: 'play' });
    });

    it('reports a prime rejected with a plain object that only looks like a missing tap', async () => {
        const sound = createAlarmSound('/a.wav', onFailure);
        const reason = { name: 'NotAllowedError' };

        sound.prime();
        only().rejectWith(reason);
        await Promise.resolve();
        await Promise.resolve();

        expect(onFailure).toHaveBeenCalledWith(reason, { alarmSound: 'prime' });
    });
});
