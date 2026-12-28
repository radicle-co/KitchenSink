/**
 * The pure facts of an iOS lane on a remote Mac: names, ports, host facts parsed from captured output, the tunnel
 * list read from the test app's manifest, and the ssh config text. No I/O lives here, so the adapter that does the
 * ssh work stays thin and these rules are tested against captured output.
 *
 * @pattern Value-object helpers; the iOS adapter (Strategy behind the DeviceAdapter port) composes them.
 */
import type { LaneCost } from '@kitchensink/e2e-plan';
import { bytesFromFreePercent, parseFreePercent } from '@kitchensink/e2e-plan/hostMemory';
import { laneCosts } from '@kitchensink/e2e-plan/laneCosts';

import type { HostPorts } from './stackFacts.js';

/** iOS lanes are capped by the owner's ruling, not by the Mac. */
export const IOS_MAX_LANES = 5;

/** The origin keys the app manifest and the local settings share. */
const ORIGIN_KEYS = ['recipeOrigin', 'identityOrigin', 'foodOrigin'] as const;

export interface MacHostFacts {
    readonly cpus: number;
    readonly load1: number;
    readonly memAvailable: number;
}

export interface Tunnel {
    /** The manifest and settings key of the origin this tunnel serves. */
    readonly origin: (typeof ORIGIN_KEYS)[number];
    readonly macPort: number;
    readonly localPort: number;
}

function assertLane(lane: number): void {
    if (!Number.isInteger(lane) || lane < 1 || lane > IOS_MAX_LANES) {
        throw new RangeError(`iOS lane ${String(lane)} is outside 1..${String(IOS_MAX_LANES)}`);
    }
}

/** The device class of a run's iOS lanes: every lane of a run is one class, so the classes never share a lane number. */
export const IOS_DEVICES = ['iphone', 'ipad', 'iphone-se'] as const;

export type IosDevice = (typeof IOS_DEVICES)[number];

/** The class a run has when it names none: the one whose passes count and move the green stamp. */
export const DEFAULT_IOS_DEVICE = 'iphone' satisfies IosDevice;

/** A sized class is made for one run: the run names its flows, and its Simulators are deleted when it ends. */
export const IOS_SIZED: Readonly<Record<IosDevice, boolean>> = { iphone: false, ipad: false, 'iphone-se': true };

/** What one lane of each class needs of the Mac. The SE runs the iPhone's runtime, so it costs the same. */
export const IOS_LANE_COSTS: Readonly<Record<IosDevice, LaneCost>> = {
    iphone: laneCosts.iphone,
    ipad: laneCosts.ipad,
    'iphone-se': laneCosts.iphone,
};

/** The Simulator name prefix of each class. `laneHost.sh` holds the same prefixes, and a test holds them equal. */
const SIMULATOR_PREFIX: Readonly<Record<IosDevice, string>> = {
    iphone: 'ks-maestro-lane-',
    ipad: 'ks-maestro-ipad-',
    'iphone-se': 'ks-maestro-se-',
};

export function isIosDevice(raw: string): raw is IosDevice {
    return IOS_DEVICES.some((device) => device === raw);
}

export function laneSimulatorName(lane: number, device: IosDevice): string {
    assertLane(lane);

    return `${SIMULATOR_PREFIX[device]}${String(lane)}`;
}

export function macHostFromEnv(env: Readonly<Record<string, string | undefined>>): string {
    const host = env['LOCAL_MAESTRO_IOS_HOST']?.trim();

    if (host === undefined || host === '') {
        throw new Error('LOCAL_MAESTRO_IOS_HOST is not set; the Mac to drive is never guessed');
    }

    // A host is a name or user@name: a leading dash would be read by ssh as an option, and a space would split it.
    if (!/^[A-Za-z0-9_][A-Za-z0-9._@:%[\]-]*$/u.test(host)) {
        throw new Error(`LOCAL_MAESTRO_IOS_HOST ${JSON.stringify(host)} is not a host name or user@host`);
    }

    return host;
}

function numberAfter(label: string, text: string): number {
    const match = new RegExp(`^${label}\\s+\\{?\\s*([0-9.]+)`, 'm').exec(text);

    if (match?.[1] === undefined) {
        throw new Error(`host facts have no ${label}`);
    }

    return Number(match[1]);
}

/** Parses `laneHost.sh facts` output: `ncpu`, `memsize` and `loadavg` lines and `memory_pressure`'s free-percentage line. */
export function parseHostFacts(output: string): MacHostFacts {
    return {
        cpus: numberAfter('ncpu', output),
        load1: numberAfter('loadavg', output),
        // The one memory rule, in e2e-plan: the kernel's free percentage, with the planner's margin, refusing a read it cannot trust.
        memAvailable: bytesFromFreePercent(numberAfter('memsize', output), parseFreePercent(output)),
    };
}

/** The service whose host port serves each origin key. */
const SERVICE_OF: Readonly<Record<(typeof ORIGIN_KEYS)[number], keyof HostPorts>> = {
    recipeOrigin: 'recipes',
    identityOrigin: 'identity',
    foodOrigin: 'food',
};

/**
 * Reads the origins baked into the app (`testApp.manifest`) and returns the reverse tunnels they need. The Mac side is
 * the port the app was built with; the local side is the host port the running stack publishes for the same service, so
 * a second stack reaches the tunnel with no second copy of its ports here.
 */
export function tunnelsFromManifest(manifest: string, hostPorts: HostPorts): readonly Tunnel[] {
    const values = new Map<string, string>();

    for (const line of manifest.split('\n')) {
        const at = line.indexOf('=');

        if (at > 0) {
            values.set(line.slice(0, at), line.slice(at + 1).trim());
        }
    }

    return ORIGIN_KEYS.map((key) => {
        const raw = values.get(key);

        if (raw === undefined || raw === '') {
            throw new Error(`the test app manifest has no ${key}`);
        }

        const url = new URL(raw);

        if (url.hostname !== 'localhost' && url.hostname !== '127.0.0.1') {
            throw new Error(`${key} is ${raw}: a tunnel only serves a localhost origin`);
        }

        return { origin: key, macPort: Number(url.port), localPort: hostPorts[SERVICE_OF[key]] };
    });
}

export function sshConfigText(options: { readonly host: string; readonly controlPath: string }): string {
    return [
        '# the shared master carries every command; the tunnel opens its own connection',
        `# host: ${options.host}`,
        'Host *',
        '    BatchMode yes',
        '    ConnectTimeout 20',
        '    ServerAliveInterval 15',
        '    ServerAliveCountMax 4',
        '    ControlMaster auto',
        `    ControlPath ${options.controlPath}`,
        '    ControlPersist 900',
        '',
    ].join('\n');
}
