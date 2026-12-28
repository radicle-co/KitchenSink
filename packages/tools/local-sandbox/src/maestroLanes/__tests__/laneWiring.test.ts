/**
 * The request the door hands the lane run and the file each device setting is recorded in: a dropped `--locale` or a
 * record in the wrong file fails a row here.
 */
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { makeLane } from '../__fixtures__/macAndroidHostRig.js';
import type { DeviceSettingLaneRecord } from '../deviceSettingGuard.js';
import type { HostLock } from '../hostLock.js';
import { acquireWithWaitLog, exitCodeOfSignal, laneRunRequest, settingRecorders, waitingLine } from '../laneWiring.js';

const dirs: string[] = [];

afterEach(() => {
    for (const dir of dirs.splice(0)) {
        rmSync(dir, { recursive: true, force: true });
    }
});

const selection = { android: ['a'], ios: 'all' } as const;
const DEFAULTS = { iosDevice: 'iphone', androidDevice: 'phone' } as const;

describe('the request the door hands the lane run', () => {
    it('carries the locale and the text size the command line named, beside the lane limit', () => {
        expect(
            laneRunRequest(
                {
                    requested: 3,
                    textSize: 'largest',
                    locale: 'en-GB',
                    selection: 'all',
                    iosDevice: 'iphone',
                    androidDevice: 'phone',
                },
                ['android'],
                selection,
            ),
        ).toEqual({
            platforms: ['android'],
            requested: 3,
            textSize: 'largest',
            locale: 'en-GB',
            selection,
            iosDevice: 'iphone',
            androidDevice: 'phone',
        });
    });

    it('carries the device classes the command line named', () => {
        const request = laneRunRequest(
            { selection: 'all', iosDevice: 'iphone-se', androidDevice: 'phone-320x568' },
            ['ios'],
            selection,
        );

        expect(request).toMatchObject({ iosDevice: 'iphone-se', androidDevice: 'phone-320x568' });
    });

    it('carries an iPad run, so it moves no iOS stamp', () => {
        expect(
            laneRunRequest(
                { requested: 1, selection: 'all', iosDevice: 'ipad', androidDevice: 'phone' },
                ['ios'],
                selection,
            ),
        ).toMatchObject({ iosDevice: 'ipad' });
    });

    it('leaves the locale and the text size out when the command line named none', () => {
        const request = laneRunRequest({ requested: undefined, selection: 'all', ...DEFAULTS }, ['ios'], selection);

        expect('locale' in request).toBe(false);
        expect('textSize' in request).toBe(false);
        expect(request.platforms).toEqual(['ios']);
    });
});

describe('the flows a person named reach the lane run (#662)', () => {
    it('passes `--flows` as the selection itself, not the per-platform record the bin builds', () => {
        const request = laneRunRequest(
            { requested: undefined, selection: ['recipes/a'], ...DEFAULTS },
            ['ios'],
            selection,
        );

        expect(request.selection).toEqual(['recipes/a']);
    });

    it('keeps the per-platform record for `all` and for the impact selector, which name nothing', () => {
        expect(
            laneRunRequest({ requested: undefined, selection: 'all', ...DEFAULTS }, ['ios'], selection).selection,
        ).toBe(selection);
        expect(
            laneRunRequest({ requested: undefined, selection: 'changed', ...DEFAULTS }, ['ios'], selection).selection,
        ).toBe(selection);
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

describe('waitingLine — the line a waiting run prints', () => {
    it('names the place, and the holder only when there is one', () => {
        expect(waitingLine(2, undefined)).toBe('waiting for the device lock: 2 run(s) ahead');
        expect(waitingLine(0, 'pid 7 (maestro:lanes)')).toBe(
            'waiting for the device lock: 0 run(s) ahead, held by pid 7 (maestro:lanes)',
        );
    });
});

describe('acquireWithWaitLog — what a run says while it waits for the lock', () => {
    const lock: HostLock = { holds: () => true, release: () => undefined };

    it('logs nothing when the lock is free at once', async () => {
        const lines: string[] = [];

        expect(
            await acquireWithWaitLog(
                () => Promise.resolve(lock),
                (line) => lines.push(line),
            ),
        ).toBe(lock);
        expect(lines).toEqual([]);
    });

    it('logs each place it is told, and the end of the wait once', async () => {
        const lines: string[] = [];

        await acquireWithWaitLog(
            (onWait) => {
                onWait({ ahead: 1, holder: 'pid 7 (maestro:lanes)' });
                onWait({ ahead: 0 });

                return Promise.resolve(lock);
            },
            (line) => lines.push(line),
        );

        expect(lines).toEqual([
            'waiting for the device lock: 1 run(s) ahead, held by pid 7 (maestro:lanes)',
            'waiting for the device lock: 0 run(s) ahead',
            'the wait is over; the flow selection above was made before the wait began',
        ]);
    });

    it('logs the end of the wait after a single wait line', async () => {
        const lines: string[] = [];

        await acquireWithWaitLog(
            (onWait) => {
                onWait({ ahead: 0 });

                return Promise.resolve(lock);
            },
            (line) => lines.push(line),
        );

        expect(lines).toEqual([
            'waiting for the device lock: 0 run(s) ahead',
            'the wait is over; the flow selection above was made before the wait began',
        ]);
    });

    it('logs no end line when the acquire fails', async () => {
        const lines: string[] = [];

        await expect(
            acquireWithWaitLog(
                (onWait) => {
                    onWait({ ahead: 1 });

                    return Promise.reject(new Error('refused'));
                },
                (line) => lines.push(line),
            ),
        ).rejects.toThrow('refused');
        expect(lines).toEqual(['waiting for the device lock: 1 run(s) ahead']);
    });
});

describe('exitCodeOfSignal — the exit code of a run a signal stopped', () => {
    it('is 130 for SIGINT and 143 for SIGTERM', () => {
        expect(exitCodeOfSignal('SIGINT')).toBe(130);
        expect(exitCodeOfSignal('SIGTERM')).toBe(143);
    });
});
