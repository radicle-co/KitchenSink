/**
 * The Mac's room, read over a real child process with a stub `ssh`: a Mac that does not answer must end the read, so
 * the door refuses instead of waiting for ever. Nothing here touches a network.
 */
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { createIosShell } from '../src/maestroLanes/iosShell.js';
import { readMacRoom } from '../src/maestroLanes/macRoom.js';
import { MacSession } from '../src/maestroLanes/macSession.js';
import { slotPlanOf } from '../src/maestroLanes/slotPlan.js';

const dirs: string[] = [];

afterEach(() => {
    vi.unstubAllEnvs();

    for (const dir of dirs.splice(0)) {
        rmSync(dir, { recursive: true, force: true });
    }
});

/** A session over the real shell, with `ssh` and `scp` answered by the given script bodies. */
function session(ssh: string): MacSession {
    const bin = mkdtempSync(path.join(tmpdir(), 'macRoom-'));

    dirs.push(bin);

    for (const [name, body] of Object.entries({ ssh, scp: 'exit 0' })) {
        writeFileSync(path.join(bin, name), `#!/bin/bash\n${body}\n`);
        chmodSync(path.join(bin, name), 0o755);
    }

    vi.stubEnv('PATH', `${bin}:${process.env['PATH'] ?? ''}`);

    return new MacSession({
        env: { LOCAL_MAESTRO_IOS_HOST: 'mac' },
        repoRoot: bin,
        shell: createIosShell(),
        slot: slotPlanOf('ios'),
    });
}

const FACTS = [
    'case "$*" in',
    [
        '*" facts"*) printf "ncpu 14\\nmemsize 68719476736\\nloadavg { 2 1 1 }\\n',
        'System-wide memory free percentage: 50%%\\n" ;;',
    ].join(''),
    'esac',
].join('\n');

describe('readMacRoom over a real ssh child', () => {
    it('answers the free cores and memory the Mac reports', async () => {
        const mac = session(FACTS);
        const room = await readMacRoom((signal) => mac.facts(signal), 20_000, new AbortController().signal);

        // Half of 64 GiB free, less the planner's margin of a fifth.
        expect(room).toEqual({ freeCpus: 12, freeBytes: 27_487_790_694 });
    });

    it('ends the read when the run stops waiting for room', async () => {
        // mutant: the waiting signal left out, so Ctrl-C waits out the whole deadline
        const mac = session('exec sleep 30');
        const waiting = new AbortController();
        const read = readMacRoom((signal) => mac.facts(signal), 25_000, waiting.signal);

        setTimeout(() => {
            waiting.abort();
        }, 100);

        await expect(read).rejects.not.toThrow(/did not answer/u);
    }, 10_000);

    it('ends the read when the Mac does not answer, and kills the ssh it started', async () => {
        // mutant: no deadline, or one that leaves the child running
        const pidFile = path.join(mkdtempSync(path.join(tmpdir(), 'macRoomPid-')), 'pid');

        dirs.push(path.dirname(pidFile));
        const mac = session(`echo $$ > '${pidFile}'\nexec sleep 30`);
        const started = Date.now();

        await expect(readMacRoom((signal) => mac.facts(signal), 300, new AbortController().signal)).rejects.toThrow(
            /did not answer within 300 ms/u,
        );
        expect(Date.now() - started).toBeLessThan(10_000);

        const pid = Number(readFileSync(pidFile, 'utf8'));

        expect(pid).toBeGreaterThan(0);
        // The kill lands a moment after the rejection.
        await vi.waitFor(() => {
            expect(() => process.kill(pid, 0)).toThrow(/ESRCH/u);
        });
    });
});
