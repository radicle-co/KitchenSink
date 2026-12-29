import { MEMORY_SAFETY_MARGIN } from '@kitchensink/e2e-plan/hostMemory';
import { describe, expect, it } from 'vitest';

import {
    IOS_DEVICES,
    IOS_MAX_LANES,
    isIosDevice,
    laneSimulatorName,
    macHostFromEnv,
    parseHostFacts,
    sshConfigText,
    tunnelsFromManifest,
} from '../iosLane.js';

const MEMSIZE = 51539607552;

/** `laneHost.sh facts` output captured on the Mac: ncpu, memsize, loadavg, and memory_pressure's own free-percentage line. */
const free = (percent: string): string => `System-wide memory free percentage: ${percent}%`;
const facts = (extra: string): string =>
    ['ncpu 14', `memsize ${String(MEMSIZE)}`, 'loadavg { 2.76 2.60 2.96 }', extra].join('\n');

describe('parseHostFacts', () => {
    it('reads cpus, the one-minute load and available memory from captured Mac output', () => {
        const parsed = parseHostFacts(facts(free('62')));
        expect(parsed.cpus).toBe(14);
        expect(parsed.load1).toBeCloseTo(2.76);
        // The kernel's own free percentage counts the cache macOS gives back, which free + inactive pages from vm_stat
        // missed (16 GiB counted against about 30 GiB reclaimable on the same Mac). A margin is kept because the cache is
        // given back under pressure, not for free.
        expect(parsed.memAvailable).toBe(Math.floor(MEMSIZE * 0.62 * MEMORY_SAFETY_MARGIN));
    });

    it('keeps a margin under what the kernel reports', () => {
        expect(MEMORY_SAFETY_MARGIN).toBeLessThan(1);
        expect(parseHostFacts(facts(free('100'))).memAvailable).toBeLessThan(MEMSIZE);
    });

    it('counts no memory at 0 percent', () => {
        expect(parseHostFacts(facts(free('0'))).memAvailable).toBe(0);
    });

    it('throws on output with no free percentage rather than guessing one', () => {
        expect(() => parseHostFacts(facts(''))).toThrow(/memory_pressure/);
    });

    it('throws on a percentage outside 0..100', () => {
        expect(() => parseHostFacts(facts(free('140')))).toThrow(/memory_pressure/);
    });
});

describe('lane naming and ports', () => {
    it('names lane Simulators by lane number, an iPhone lane and an iPad lane apart', () => {
        expect(laneSimulatorName(3, 'iphone')).toBe('ks-maestro-lane-3');
        expect(laneSimulatorName(3, 'ipad')).toBe('ks-maestro-ipad-3');
        expect(laneSimulatorName(3, 'iphone-se')).toBe('ks-maestro-se-3');
    });

    it('refuses a lane outside 1..IOS_MAX_LANES, in either class', () => {
        expect(IOS_MAX_LANES).toBe(5);

        for (const device of IOS_DEVICES) {
            expect(() => laneSimulatorName(0, device)).toThrow();
            expect(() => laneSimulatorName(IOS_MAX_LANES + 1, device)).toThrow();
        }
    });

    it('knows exactly these device classes, and refuses any other word', () => {
        expect(IOS_DEVICES).toEqual(['iphone', 'ipad', 'iphone-se']);
        expect(isIosDevice('iphone')).toBe(true);
        expect(isIosDevice('ipad')).toBe(true);
        expect(isIosDevice('iphone-se')).toBe(true);

        for (const raw of ['', 'iPad', 'ipod', ' ipad', 'ipad ']) {
            expect(isIosDevice(raw)).toBe(false);
        }
    });
});

describe('macHostFromEnv', () => {
    it('refuses without LOCAL_MAESTRO_IOS_HOST', () => {
        expect(() => macHostFromEnv({})).toThrow(/LOCAL_MAESTRO_IOS_HOST/);
        expect(() => macHostFromEnv({ LOCAL_MAESTRO_IOS_HOST: ' ' })).toThrow(/LOCAL_MAESTRO_IOS_HOST/);
    });

    it('refuses a host that ssh would read as an option or that holds a space', () => {
        expect(() => macHostFromEnv({ LOCAL_MAESTRO_IOS_HOST: '-oProxyCommand=touch x' })).toThrow(
            /LOCAL_MAESTRO_IOS_HOST/,
        );
        expect(() => macHostFromEnv({ LOCAL_MAESTRO_IOS_HOST: 'me@mac extra' })).toThrow(/LOCAL_MAESTRO_IOS_HOST/);
    });

    it('returns the host', () => {
        expect(macHostFromEnv({ LOCAL_MAESTRO_IOS_HOST: 'me@mac' })).toBe('me@mac');
    });
});

/**
 * REWRITTEN 2026-11-19 (LS-PORT, TEST-CHANGE decisions/0044): the local side of each tunnel is the host port the
 * running stack publishes (`hostPortsFromEnv`), not an origin in `LocalSettings`. Three different ports, so a swap of
 * two services fails. Old case to new case: "tunnels each baked origin port back" and "tunnels to the host port the
 * stack really uses" are the first two cases below; "refuses a settings origin with no port" moved to
 * `stackFacts.test.ts` ("a missing published port refuses and names the service"); the localhost and missing-origin
 * refusals are unchanged.
 */
const PORTS = { recipes: 3110, identity: 3111, food: 3112 };

describe('tunnelsFromManifest', () => {
    const manifest = [
        'platform=ios',
        'recipeOrigin=http://localhost:13000',
        'identityOrigin=http://localhost:13001',
        'foodOrigin=http://localhost:13002',
    ].join('\n');

    it('tunnels each baked origin port (the Mac side) back to the published host port of the same service', () => {
        expect(tunnelsFromManifest(manifest, PORTS)).toEqual([
            { origin: 'recipeOrigin', macPort: 13000, localPort: 3110 },
            { origin: 'identityOrigin', macPort: 13001, localPort: 3111 },
            { origin: 'foodOrigin', macPort: 13002, localPort: 3112 },
        ]);
    });

    it('reads the local side from the ports it is given, not from anything else', () => {
        const moved = { recipes: 3200, identity: 3201, food: 3202 };

        expect(tunnelsFromManifest(manifest, moved).map((tunnel) => tunnel.localPort)).toEqual([3200, 3201, 3202]);
    });

    it('refuses an origin that is not on localhost, because a tunnel cannot reach it', () => {
        expect(() => tunnelsFromManifest(manifest.replace('localhost:13000', 'recipe.example.com'), PORTS)).toThrow(
            /recipeOrigin/,
        );
    });

    it('refuses a manifest missing an origin', () => {
        expect(() => tunnelsFromManifest('platform=ios\nrecipeOrigin=http://localhost:13000', PORTS)).toThrow(
            /identityOrigin/,
        );
    });
});

describe('sshConfigText', () => {
    it('shares one connection per run and never prompts', () => {
        const text = sshConfigText({ host: 'me@mac', controlPath: '/tmp/cm-%C' });
        expect(text).toContain('Host *');
        expect(text).toContain('BatchMode yes');
        expect(text).toContain('ControlMaster auto');
        expect(text).toContain('ControlPath /tmp/cm-%C');
        expect(text).toContain('ServerAliveInterval 15');
    });

    it('does not claim one connection per run: the master is shared and only the tunnel opens its own', () => {
        const text = sshConfigText({ host: 'me@mac', controlPath: '/tmp/cm-%C' });

        expect(text).not.toContain('one ssh connection per run');
        expect(text).toContain('the tunnel opens its own connection');
    });
});

describe('tunnelsFromManifest — each tunnel is named by its origin', () => {
    it('keys every tunnel by the origin it serves, so a caller picks one by name and not by position', () => {
        const manifest = [
            'recipeOrigin=http://localhost:13000',
            'identityOrigin=http://localhost:13001',
            'foodOrigin=http://localhost:13002',
        ].join('\n');
        const tunnels = tunnelsFromManifest(manifest, PORTS);

        expect(tunnels.map((tunnel) => tunnel.origin)).toEqual(['recipeOrigin', 'identityOrigin', 'foodOrigin']);
    });
});
