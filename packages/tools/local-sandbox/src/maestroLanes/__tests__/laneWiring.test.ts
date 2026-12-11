/**
 * What the door hands the lane run, and where it records each device setting (LOCALEDOOR). Both were wiring inside the
 * entry file that no test reached: a dropped `--locale` or a record in the wrong file read as a run that works.
 */
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { makeLane } from '../__fixtures__/macAndroidHostRig.js';
import type { DeviceSettingLaneRecord } from '../deviceSettingGuard.js';
import { laneRunRequest, settingRecorders } from '../laneWiring.js';

const dirs: string[] = [];

afterEach(() => {
    for (const dir of dirs.splice(0)) {
        rmSync(dir, { recursive: true, force: true });
    }
});

const selection = { android: ['a'], ios: 'all' } as const;

describe('the request the door hands the lane run', () => {
    it('carries the locale and the text size the command line named, beside the lane limit', () => {
        expect(laneRunRequest({ requested: 3, textSize: 'largest', locale: 'en-GB' }, ['android'], selection)).toEqual({
            platforms: ['android'],
            requested: 3,
            textSize: 'largest',
            locale: 'en-GB',
            selection,
        });
    });

    it('leaves the locale and the text size out when the command line named none', () => {
        const request = laneRunRequest({ requested: undefined }, ['ios'], selection);

        expect('locale' in request).toBe(false);
        expect('textSize' in request).toBe(false);
        expect(request.platforms).toEqual(['ios']);
    });
});

describe('where each device setting is recorded', () => {
    const record: DeviceSettingLaneRecord = { runStamp: 'r1', device: 'e', requested: 'x', found: 'a' };

    it('writes the locale record in locale.json and the text-size record in textSize.json, and nowhere else', () => {
        const stateDir = mkdtempSync(path.join(tmpdir(), 'laneWiring-'));
        dirs.push(stateDir);
        const lane = makeLane({ stateDir });
        const { recordLocale, recordTextSize } = settingRecorders();

        recordLocale(lane, record);

        expect(JSON.parse(readFileSync(path.join(stateDir, 'locale.json'), 'utf8'))).toEqual(record);
        expect(existsSync(path.join(stateDir, 'textSize.json'))).toBe(false);

        recordTextSize(lane, record);

        expect(JSON.parse(readFileSync(path.join(stateDir, 'textSize.json'), 'utf8'))).toEqual(record);
    });
});
