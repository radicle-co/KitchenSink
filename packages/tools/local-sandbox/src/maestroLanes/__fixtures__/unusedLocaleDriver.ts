import type { LocaleDriver } from '../localeGuard.js';

/** A locale driver for a run that names no `--locale`: any call to it fails the run, so a stray locale call is seen. */
export function makeUnusedLocaleDriver(platform: 'android' | 'ios'): LocaleDriver {
    const refuse = (): never => {
        throw new Error('a run that names no --locale made a locale call');
    };

    return { platform, deviceIdOf: (lane) => lane.device, read: refuse, write: refuse };
}
