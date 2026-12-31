/**
 * The web alarm sound tells its caller of a ring the browser refused, so a tab that cannot sound can hand the ring to
 * another (decision 0232).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createAlarmSound } from '../createAlarmSound.js';

/** An element whose every `play` is refused with `name`. */
function refusing(name: string): void {
    vi.stubGlobal(
        'Audio',
        class {
            preload = '';
            muted = false;
            loop = false;
            paused = true;
            currentTime = 0;
            play = (): Promise<void> => Promise.reject(Object.assign(new Error(name), { name }));
            pause = (): void => undefined;
        },
    );
}

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('createAlarmSound onRefused', () => {
    it('hears every refused ring, also after the one report (mutant: only the first is told)', async () => {
        refusing('NotAllowedError');
        const onRefused = vi.fn();
        const sound = createAlarmSound('/a.wav', vi.fn(), onRefused);

        sound.play();
        await settle();
        // The refused element counts as not playing, as a browser's does.
        sound.stop();
        sound.play();
        await settle();

        expect(onRefused).toHaveBeenCalledTimes(2);
    });

    it('does not hear a play that a stop cut short', async () => {
        refusing('AbortError');
        const onRefused = vi.fn();
        const onFailure = vi.fn();

        createAlarmSound('/a.wav', onFailure, onRefused).play();
        await settle();

        expect([onRefused.mock.calls.length, onFailure.mock.calls.length]).toEqual([0, 0]);
    });

    it('does not hear a refused prime: nothing was ringing', async () => {
        refusing('NotAllowedError');
        const onRefused = vi.fn();

        createAlarmSound('/a.wav', vi.fn(), onRefused).prime();
        await settle();

        expect(onRefused).not.toHaveBeenCalled();
    });
});
