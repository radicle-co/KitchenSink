/**
 * The Mac usage watcher run as a script, with ssh and the disk faked: which slot's lane HOME and lane scripts it reads
 * for the platform it was asked to watch.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { execFileSync, appendFileSync } = vi.hoisted(() => ({
    execFileSync: vi.fn((_file: string, _args: readonly string[]): string => ''),
    appendFileSync: vi.fn((_file: string, _line: string): void => undefined),
}));

vi.mock('node:child_process', async (importOriginal) => ({
    ...(await importOriginal<typeof import('node:child_process')>()),
    execFileSync,
}));
vi.mock('node:fs', async (importOriginal) => ({
    ...(await importOriginal<typeof import('node:fs')>()),
    appendFileSync,
    mkdirSync: vi.fn(),
}));

const PS = [
    '8001 8001 1:00.00 900000 java -Duser.home=/Users/x/ksIos/lanes.s2/lane1 -jar maestro',
    '8002 8002 1:00.00 400000 java -Duser.home=/Users/x/ksIos/lanes/lane1 -jar maestro',
].join('\n');

/** Every remote command the watcher sent, in order. */
const sent = (): string[] => execFileSync.mock.calls.map(([, args]) => args.at(-1) ?? '');
/** The resident memory of each sample line it kept. */
const sampledKb = (): string[] => appendFileSync.mock.calls.map(([, line]) => line.trim().split('\t')[3] ?? '');

const argv = process.argv;

const watch = async (...words: string[]): Promise<void> => {
    process.argv = ['node', 'macLaneUsage.ts', ...words];
    await import('../macLaneUsage.js');
};

beforeEach(() => {
    vi.useFakeTimers();
    vi.resetModules();
    vi.stubEnv('LOCAL_MAESTRO_IOS_HOST', 'mac');
    vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    execFileSync.mockReset().mockImplementation((_file, args) => {
        const command = args.at(-1) ?? '';

        if (command === 'printenv HOME') {
            return '/Users/x\n';
        }

        if (command.startsWith('ps ')) {
            return PS;
        }

        return command.includes(' udid 1 ') ? 'UDID1\n' : '';
    });
    appendFileSync.mockReset();
});

afterEach(() => {
    process.argv = argv;
    process.removeAllListeners('SIGINT');
    process.removeAllListeners('SIGTERM');
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
});

describe('the Mac usage watcher reads the slot of the platform it watches', () => {
    it('credits an android lane from the android slot lane HOME', async () => {
        await watch('android');

        expect(sampledKb()).toEqual(['900000']);
    });

    it('asks the iOS slot lane scripts for a Simulator once, and credits the iOS lane HOME', async () => {
        await watch();
        vi.advanceTimersByTime(15_000);

        expect(sent().filter((command) => command.includes(' udid 1 '))).toEqual([
            'bash ksIos/lane/laneHost.sh udid 1 iphone',
        ]);
        expect(sampledKb()).toEqual(['400000', '400000']);
    });
});
