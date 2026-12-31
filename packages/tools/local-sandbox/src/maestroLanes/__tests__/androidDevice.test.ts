/**
 * The Android class words, and the AVD each one runs on: the shared lane AVD, or its own name over the same hardware.
 */
import { describe, expect, it } from 'vitest';

import { makeSettings } from '../__fixtures__/macAndroidHostRig.js';
import { ANDROID_DEVICES, androidAvdNames, androidAvdOf, isAndroidDevice, screenReadback } from '../androidDevice.js';
import { hostAvdOf } from '../lanePlanning.js';

const settings = makeSettings();

describe('the Android device classes', () => {
    it('knows exactly these classes, and refuses any other word', () => {
        expect(ANDROID_DEVICES).toEqual(['phone', 'phone-320x568', 'phone-360x640']);

        for (const raw of ANDROID_DEVICES) {
            expect(isAndroidDevice(raw)).toBe(true);
        }

        for (const raw of ['', 'Phone', 'phone-320', 'phone-320x568 ', 'tablet']) {
            expect(isAndroidDevice(raw)).toBe(false);
        }
    });

    it('gives the default class the shared AVD exactly as the settings state it', () => {
        expect(androidAvdOf('phone', settings)).toEqual({ name: settings.avd, config: settings.avdConfig });
    });

    it.each([
        ['phone-320x568', 'ks_size_320x568', ['640', '1136', '320']],
        ['phone-360x640', 'ks_size_360x640', ['720', '1280', '320']],
    ] as const)('gives %s its own AVD, the screen replaced and every other key kept', (device, name, screen) => {
        const [width, height, density] = screen;

        expect(androidAvdOf(device, settings)).toEqual({
            name,
            config: [
                `hw.lcd.width=${width}`,
                `hw.lcd.height=${height}`,
                `hw.lcd.density=${density}`,
                ...settings.avdConfig.slice(3),
            ],
        });
    });

    it('lists every AVD name a run of any class can leave behind, the shared one first', () => {
        expect(androidAvdNames(settings)).toEqual(['ks_lane_lean', 'ks_size_320x568', 'ks_size_360x640']);
    });
});

describe('the AVD a host is handed', () => {
    it('is the sized one on the Mac, which can make it', () => {
        expect(hostAvdOf('mac', 'phone-320x568', settings).name).toBe('ks_size_320x568');
    });

    it('is the shared one on the WSL host, which cannot', () => {
        expect(hostAvdOf('wsl', 'phone-320x568', settings).name).toBe(settings.avd);
    });
});

describe('a screen that does not answer', () => {
    it('reads as unknown, which matches no class', () => {
        const read = screenReadback(androidAvdOf('phone-320x568', settings), {
            size: 'garbage',
            density: 'Physical density: 320',
        });

        expect(read).toEqual({ reports: 'unknown at density 320', matches: false });
    });
});
