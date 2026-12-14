/**
 * The phase file: what the runner writes about each flow (`timing` rows), and the door's read
 * of it. The shell side and the parser meet at one grammar, so a fixture runs the REAL runner function and parses what
 * it wrote.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { PHASE_RECORD_FILE, detailFromLanes, parsePhaseRecord } from '../phaseRecord.js';

const REPO_ROOT = fileURLToPath(new URL('../../../../../../', import.meta.url));
const RUNNER = path.join(REPO_ROOT, 'packages/apps/commise/mobile/tests/e2e/runMaestroFlows.sh');

describe('parsePhaseRecord', () => {
    it('reads each flow its whole time in seconds and its other phases in milliseconds', () => {
        const detail = parsePhaseRecord(
            ['timing\trecipes/a\tseed\t1500', 'timing\trecipes/a\tflow\t42000', 'timing\trecipes/b\tflow\t9000'].join(
                '\n',
            ),
        );

        expect(detail.get('recipes/a')).toEqual({ seconds: 42, phases: { seed: 1500, flow: 42000 } });
        expect(detail.get('recipes/b')).toEqual({ seconds: 9, phases: { flow: 9000 } });
    });

    it('leaves out a flow with no flow time, a half-written row and a row it does not know', () => {
        const detail = parsePhaseRecord(
            [
                'timing\tonlySeed\tseed\t5',
                'timing\tcut\tflow\t12',
                'timing\tcut\tflow',
                'other\tx\ty',
                'timing\tbad\tflow\tNaN',
            ].join('\n'),
        );

        expect([...detail.keys()]).toEqual(['cut']);
        expect(detail.get('cut')?.seconds).toBe(0.012);
    });

    it('reads an empty file as no flows', () => {
        expect(parsePhaseRecord('').size).toBe(0);
    });
});

describe('detailFromLanes', () => {
    const lanesDir = (files: Readonly<Record<string, string>>): string => {
        const dir = mkdtempSync(path.join(tmpdir(), 'phaseRecord-'));

        for (const [lane, text] of Object.entries(files)) {
            mkdirSync(path.join(dir, lane));
            writeFileSync(path.join(dir, lane, PHASE_RECORD_FILE), text);
        }

        return dir;
    };

    it('finds the flow in whichever lane of the platform ran it', () => {
        const dir = lanesDir({
            'ios-1': 'timing\ta\tflow\t1000\n',
            'ios-2': 'timing\tb\tflow\t2000\n',
            'android-1': 'timing\tb\tflow\t9000\n',
        });

        expect(detailFromLanes(dir, 'ios', 'b')?.seconds).toBe(2);
        expect(detailFromLanes(dir, 'android', 'b')?.seconds).toBe(9);
        expect(detailFromLanes(dir, 'ios', 'missing')).toBeUndefined();
    });

    it('answers nothing, and does not throw, when there are no lanes or a lane left no file', () => {
        expect(detailFromLanes(path.join(tmpdir(), 'phaseRecordNoSuchDir'), 'ios', 'a')).toBeUndefined();
        expect(detailFromLanes(lanesDir({}), 'ios', 'a')).toBeUndefined();
    });
});

describe('the runner writes the grammar the door reads', () => {
    it('maestro_phase_record writes rows that parse back, and writes nothing without the file variable', () => {
        const dir = mkdtempSync(path.join(tmpdir(), 'phaseGrammar-'));
        const file = path.join(dir, PHASE_RECORD_FILE);
        const body = [
            `source "${RUNNER}"`,
            'maestro_phase_record recipes/a seed 1500',
            'maestro_phase_record recipes/a flow 42000',
            'unset MAESTRO_PHASE_RECORD',
            'maestro_phase_record recipes/zzz flow 1',
        ].join('\n');

        const result = spawnSync('bash', ['-c', body], {
            env: { ...process.env, MAESTRO_PHASE_RECORD: file },
            encoding: 'utf8',
        });
        const detail = parsePhaseRecord(readFileSync(file, 'utf8'));

        expect(result.status).toBe(0);
        expect(detail.get('recipes/a')).toEqual({
            seconds: 42,
            phases: { seed: 1500, flow: 42000 },
        });
        expect(detail.has('recipes/zzz')).toBe(false);
    });
});
