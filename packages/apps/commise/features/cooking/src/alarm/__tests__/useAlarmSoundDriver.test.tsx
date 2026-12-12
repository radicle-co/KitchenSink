/**
 * The driver sounds the alarm while `ringing` holds and stops it when that ends. Mutation lens: no replay on a return to the
 * app, a replay after stop, a missing stop on unmount, and a play when nothing rings each fail a row here.
 */
import { focusManager } from '@tanstack/react-query';
import { cleanup, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AlarmSoundContext, type AlarmSound } from '../../timer/alarmSound.js';
import { useAlarmSoundDriver } from '../useAlarmSoundDriver.js';

const sound = { prime: vi.fn(), play: vi.fn(), stop: vi.fn() } satisfies AlarmSound;

const wrapper = ({ children }: { readonly children: ReactNode }): ReactNode => (
    <AlarmSoundContext value={sound}>{children}</AlarmSoundContext>
);

beforeEach(() => {
    sound.prime.mockClear();
    sound.play.mockClear();
    sound.stop.mockClear();
});

afterEach(() => {
    cleanup();
    focusManager.setFocused();
});

describe('useAlarmSoundDriver', () => {
    it('does nothing while nothing rings', () => {
        renderHook(
            ({ ringing }) => {
                useAlarmSoundDriver(ringing);
            },
            { wrapper, initialProps: { ringing: false } },
        );
        focusManager.setFocused(false);
        focusManager.setFocused(true);

        expect(sound.play).not.toHaveBeenCalled();
        expect(sound.stop).not.toHaveBeenCalled();
    });

    it('plays once when ringing starts, and not again on a re-render', () => {
        const view = renderHook(
            ({ ringing }) => {
                useAlarmSoundDriver(ringing);
            },
            {
                wrapper,
                initialProps: { ringing: true },
            },
        );

        view.rerender({ ringing: true });

        expect(sound.play).toHaveBeenCalledTimes(1);
    });

    it('plays again when the app comes back to the front, and not when it goes away', () => {
        renderHook(
            ({ ringing }) => {
                useAlarmSoundDriver(ringing);
            },
            { wrapper, initialProps: { ringing: true } },
        );

        focusManager.setFocused(false);

        expect(sound.play).toHaveBeenCalledTimes(1);

        focusManager.setFocused(true);

        expect(sound.play).toHaveBeenCalledTimes(2);
    });

    it('stops when ringing ends, and a later focus event does not play', () => {
        const view = renderHook(
            ({ ringing }) => {
                useAlarmSoundDriver(ringing);
            },
            {
                wrapper,
                initialProps: { ringing: true },
            },
        );

        view.rerender({ ringing: false });

        expect(sound.stop).toHaveBeenCalledTimes(1);

        focusManager.setFocused(false);
        focusManager.setFocused(true);

        expect(sound.play).toHaveBeenCalledTimes(1);
    });

    it('stops on unmount while ringing, and a later focus event does not play', () => {
        const view = renderHook(
            ({ ringing }) => {
                useAlarmSoundDriver(ringing);
            },
            {
                wrapper,
                initialProps: { ringing: true },
            },
        );

        view.unmount();

        expect(sound.stop).toHaveBeenCalledTimes(1);

        focusManager.setFocused(false);
        focusManager.setFocused(true);

        expect(sound.play).toHaveBeenCalledTimes(1);
    });

    it('rings again after it stopped and started again', () => {
        const view = renderHook(
            ({ ringing }) => {
                useAlarmSoundDriver(ringing);
            },
            {
                wrapper,
                initialProps: { ringing: true },
            },
        );

        view.rerender({ ringing: false });
        view.rerender({ ringing: true });

        expect(sound.play).toHaveBeenCalledTimes(2);
        expect(sound.stop).toHaveBeenCalledTimes(1);
    });
});
