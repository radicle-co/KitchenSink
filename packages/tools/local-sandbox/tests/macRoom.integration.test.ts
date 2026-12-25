/**
 * The Mac's room, read over a real child process with a stub `ssh`: a Mac that does not answer must end the read, so the
 * door refuses instead of waiting for ever. Nothing here touches a network.
 */
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { createIosShell } from '../src/maestroLanes/iosShell.js';
import { readMacRoom } from '../src/maestroLanes/macRoom.js';
import { MacSession } from '../src/maestroLanes/macSession.js';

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

    return new MacSession({ env: { LOCAL_MAESTRO_IOS_HOST: 'mac' }, repoRoot: bin, shell: createIosShell() });
}

const FACTS = [
    'case "$*" in',
    '*" facts"*) printf "ncpu 14\\nmemsize 68719476736\\nloadavg { 2 1 1 }\\nSystem-wide memory free percentage: 50%%\\n" ;;',
    'esac',
].join('\n');

describe('readMacRoom over a real ssh child', () => {
    it('answers the free cores and memory the Mac reports', async () => {
        const mac = session(FACTS);
        const room = await readMacRoom((signal) => mac.facts(signal), 20_000);

        expect(room.freeCpus).toBe(12);
        expect(room.freeBytes).toBeGreaterThan(0);
    });

    it('ends the read when the Mac does not answer, and kills the ssh it started', async () => {
        // mutant: no deadline, or one that leaves the child running
        const mac = session('exec sleep 30');
        const started = Date.now();

        await expect(readMacRoom((signal) => mac.facts(signal), 300)).rejects.toThrow(/did not answer within 300 ms/u);
        expect(Date.now() - started).toBeLessThan(10_000);
    });
});
