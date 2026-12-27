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
        expect(detail.get('cut')).toMatchObject({ seconds: 0.012 });
    });

    it('reads an empty file as no flows', () => {
        expect(parsePhaseRecord('').size).toBe(0);
    });
});

describe('parsePhaseRecord: the failed step and error text', () => {
    it('reads the first failed step and the error text of a timed flow', () => {
        const detail = parsePhaseRecord(
            [
                'step\ta\tAssert that "Save" is visible',
                'error\ta\tAssertion is false: "Save" is visible',
                'timing\ta\tflow\t5000',
            ].join('\n'),
        );

        expect(detail.get('a')).toEqual({
            seconds: 5,
            phases: { flow: 5000 },
            firstFailedStep: 'Assert that "Save" is visible',
            errorText: 'Assertion is false: "Save" is visible',
        });
    });

    it('keeps the first of two step rows, and leaves out an empty one and a row for a flow never timed', () => {
        const detail = parsePhaseRecord(
            [
                'step\ta\tfirst',
                'step\ta\tsecond',
                'step\tb\t',
                'timing\ta\tflow\t1',
                'timing\tb\tflow\t1',
                'step\tc\tx',
            ].join('\n'),
        );

        expect(detail.get('a')?.firstFailedStep).toBe('first');
        expect(detail.get('b')).not.toHaveProperty('firstFailedStep');
        expect(detail.has('c')).toBe(false);
    });
});

describe('detailFromLanes', () => {
    const laneDirs = (files: Readonly<Record<string, string>>): Record<string, string> => {
        const root = mkdtempSync(path.join(tmpdir(), 'phaseRecord-'));

        return Object.fromEntries(
            Object.entries(files).map(([lane, text]) => {
                const dir = path.join(root, lane);

                mkdirSync(dir);
                writeFileSync(path.join(dir, PHASE_RECORD_FILE), text);

                return [lane, dir];
            }),
        );
    };

    it('finds the flow in whichever of the given lanes ran it', () => {
        const dirs = laneDirs({ 'ios-1': 'timing\ta\tflow\t1000\n', 'ios-2': 'timing\tb\tflow\t2000\n' });

        expect(detailFromLanes(Object.values(dirs), 'b')?.seconds).toBe(2);
        expect(detailFromLanes(Object.values(dirs), 'missing')).toBeUndefined();
    });

    it('reads only the lanes of this run, so an old lane folder cannot give its timing', () => {
        // mutant: every lane folder of the platform scanned
        const dirs = laneDirs({ 'ios-1': 'timing\tb\tflow\t1000\n', 'ios-3': 'timing\ta\tflow\t9000\n' });

        expect(detailFromLanes([dirs['ios-1'] ?? ''], 'a')).toBeUndefined();
    });

    it('answers nothing, and does not throw, when a lane left no file', () => {
        expect(detailFromLanes([path.join(tmpdir(), 'phaseRecordNoSuchDir')], 'a')).toBeUndefined();
        expect(detailFromLanes([], 'a')).toBeUndefined();
    });
});

/** The output `maestro test` printed for a failed assertion, as the pinned version writes it. */
const FAILED_FLOW_LOG = [
    'Run common/scrollIntoTapView.yaml... COMPLETED',
    'Tap on "Publish"... COMPLETED',
    'Assert that "From a paid website" is visible... FAILED',
    '',
    'Assertion is false: "From a paid website" is visible',
    '',
    'Assertion \'"From a paid website" is visible\' failed. Check the UI hierarchy in debug artifacts.',
    '',
    'Possible causes:',
    '- Element selector may be incorrect',
    '',
    '==== Debug output (logs & screenshots) ====',
    '',
].join('\n');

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

        const result = spawnSync('/bin/bash', ['-c', body], {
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

    /** Runs the runner's own functions over a flow log, and answers what the door reads back. */
    const written = (log: string, before = '') => {
        const dir = mkdtempSync(path.join(tmpdir(), 'phaseGrammar-'));
        const file = path.join(dir, PHASE_RECORD_FILE);
        const logFile = path.join(dir, 'flow.log');

        writeFileSync(logFile, log);
        writeFileSync(file, before);
        const result = spawnSync(
            '/bin/bash',
            [
                '-c',
                [
                    `source "${RUNNER}"`,
                    'maestro_phase_failure recipes/a "$1"',
                    'maestro_phase_record recipes/a flow 3000',
                ].join('\n'),
                'phase',
                logFile,
            ],
            { env: { ...process.env, MAESTRO_PHASE_RECORD: file }, encoding: 'utf8' },
        );

        expect(result.stderr).toBe('');
        expect(result.status).toBe(0);

        return parsePhaseRecord(readFileSync(file, 'utf8')).get('recipes/a');
    };

    it('writes the first failed command and its error paragraph, as the door reads them', () => {
        expect(written(FAILED_FLOW_LOG)).toMatchObject({
            firstFailedStep: 'Assert that "From a paid website" is visible',
            errorText: 'Assertion is false: "From a paid website" is visible',
        });
    });

    it('takes the first failed command of a nested flow, skips the lines after it and joins a wrapped message', () => {
        const nested = [
            'Run common/x.yaml...',
            '  Tap on id: save... FAILED',
            'Run common/x.yaml... FAILED',
            '',
            'Element not found:\tid: save',
            'on the screen',
            '',
        ].join('\n');

        expect(written(nested)).toMatchObject({
            firstFailedStep: 'Tap on id: save',
            errorText: 'Element not found: id: save on the screen',
        });
    });

    it('writes no step and no text for a failure that printed no failed command', () => {
        const detail = written('==== Debug output (logs & screenshots) ====\n');

        expect(detail).toEqual({ seconds: 3, phases: { flow: 3000 } });
    });
});

describe('parsePhaseRecord: rows that are not the grammar', () => {
    it.each([
        ['timing\t\tflow\t5', 'no flow name'],
        ['timing\tx\t\t5', 'no phase name'],
        ['timing\tx\tflow\t', 'an empty time'],
        ['timing\tx\tflow\t-1', 'a time below zero'],
        ['timing\tx\tflow\t1.5', 'a time that is not whole'],
        ['timing\tx\tflow\t5\textra', 'a column too many'],
    ])('reads nothing from %j (%s)', (row) => {
        expect(parsePhaseRecord(row).size).toBe(0);
    });

    it('takes a time of zero, and no error text from a row of an unknown kind or with a column too many', () => {
        const detail = parsePhaseRecord(
            ['timing\tx\tflow\t0', 'note\tx\tignored', 'error\tx\ttext\t5', 'step\tx\ttap\t5'].join('\n'),
        );

        expect(detail.get('x')).toEqual({ seconds: 0, phases: { flow: 0 } });
    });
});

describe('parsePhaseRecord: a cut off step row', () => {
    it('does not let a row with no text take the place of the real one', () => {
        const detail = parsePhaseRecord(['step\tx', 'step\tx\ttap', 'timing\tx\tflow\t5'].join('\n'));

        expect(detail.get('x')?.firstFailedStep).toBe('tap');
    });
});
