/** The runner env's locale entry (LOCALEDOOR R9a): named by a run that names a locale, and never inherited otherwise. */
import { describe, expect, it } from 'vitest';

import { laneRunnerEnv } from '../laneProcess.js';
import { DEVICE_LOCALES, type DeviceLocale } from '../localeValues.js';
import { makeLane } from '../__fixtures__/macAndroidHostRig.js';

const lane = makeLane({ platform: 'ios', device: 'sim', stateDir: '/state/ios-1' });

const input = { base: {}, lane, selector: '', lockDir: '/locks', evidenceDir: '/ev', adapterEnv: {} };

describe('the runner env carries the run locale for the flows (R9a)', () => {
    const TAGS: Readonly<Record<DeviceLocale, string>> = { default: 'en-US', 'en-GB': 'en-GB', 'en-DE': 'en-DE' };

    it.each(DEVICE_LOCALES)('names %s as MAESTRO_DEVICE_LOCALE, the one tag the table gives', (locale) => {
        expect(laneRunnerEnv({ ...input, locale })['MAESTRO_DEVICE_LOCALE']).toBe(TAGS[locale]);
    });

    it('names nothing when the run names no locale, so the flow sees an unset DEVICE_LOCALE', () => {
        expect(laneRunnerEnv(input)).not.toHaveProperty('MAESTRO_DEVICE_LOCALE');
    });

    it('drops a MAESTRO_DEVICE_LOCALE the caller exported, so a run with no locale never inherits one', () => {
        const env = laneRunnerEnv({ ...input, base: { MAESTRO_DEVICE_LOCALE: 'en-GB', PATH: '/bin' } });

        expect(env).not.toHaveProperty('MAESTRO_DEVICE_LOCALE');
        expect(env['PATH']).toBe('/bin');
    });

    it('lets the run own locale win over one the caller exported', () => {
        const env = laneRunnerEnv({ ...input, base: { MAESTRO_DEVICE_LOCALE: 'en-GB' }, locale: 'en-DE' });

        expect(env['MAESTRO_DEVICE_LOCALE']).toBe('en-DE');
    });
});
