/**
 * What differs between two runs on one machine. A slot is one share of it: its own state folder on this machine, and its
 * own lane folders and ssh control socket on the Mac, so one run's `rsync --delete` or dropped connection cannot reach
 * the other's. The host lock, its queue, the rerun history and the run ledger stay at one shared root.
 *
 * Slot `ios`'s state folder IS that shared root, on purpose (the names earlier checkouts use), so no per-slot code may
 * delete recursively at a `stateDir`.
 *
 * Today a slot is a platform, and `maestroLanes.lock` still lets only one run go at a time.
 *
 * @pattern Value Object — one immutable record per slot, so no module builds a per-slot name of its own
 */
import path from 'node:path';

import type { LanePlatform } from './laneTypes.js';

export type SlotId = LanePlatform;

export interface SlotPlan {
    /** Under the state root. */
    readonly stateFolder: string;
    /** Under the Mac's `ksIos/`: one Maestro HOME per lane lives in it. */
    readonly macLaneHomes: string;
    /** Under the Mac's `ksIos/`: the lane scripts a run copies there. */
    readonly macLaneScripts: string;
    /** Under the Mac's `ksIos/`: one synced tree per run id, which `rsync --delete` empties. */
    readonly macRunTrees: string;
    /** The ssh control socket's name. ssh's `%C` names the connection, not the config file, so it cannot separate runs. */
    readonly sshControlName: string;
}

/** The root `localMaestro.sh` defaults to, and where everything both slots share lives. */
const SHARED_STATE_FOLDER = 'localMaestro';

const SLOTS: Readonly<Record<SlotId, SlotPlan>> = {
    // The names every earlier checkout uses, unchanged.
    ios: {
        stateFolder: SHARED_STATE_FOLDER,
        macLaneHomes: 'lanes',
        macLaneScripts: 'lane',
        macRunTrees: 'run',
        sshControlName: 'ksIosCm',
    },
    android: {
        stateFolder: `${SHARED_STATE_FOLDER}.s2`,
        macLaneHomes: 'lanes.s2',
        macLaneScripts: 'lane.s2',
        macRunTrees: 'run.s2',
        sshControlName: 'ksIosCm-s2',
    },
};

/** Below the kernel's ephemeral range on Linux and macOS, one port per lane (the runner's driver-port note). */
export const DRIVER_PORT_BASE = 7000;

/** The lanes' emulators, by lane. Never `emulator-5554`: that one is the owner's. */
export const ANDROID_LANE_SERIALS = [
    'emulator-5556',
    'emulator-5558',
    'emulator-5560',
    'emulator-5562',
    'emulator-5564',
    'emulator-5566',
    'emulator-5568',
    'emulator-5570',
] as const;

/** The names slot `slot` owns. */
export const slotPlanOf = (slot: SlotId): SlotPlan => SLOTS[slot];

/** The slot of one platform turn. A turn can hold both platforms (Android on WSL), and then only iOS uses the Mac. */
export const slotOfTurn = (platforms: readonly LanePlatform[]): SlotId =>
    platforms.includes('ios') ? 'ios' : 'android';

/** What every slot reads and writes, at one root: one lock and its queue, and one rerun history. */
export function sharedFilesOf(root: string) {
    const sharedDir = path.join(root, SHARED_STATE_FOLDER);

    return {
        sharedDir,
        lockFile: path.join(sharedDir, 'maestroLanes.lock'),
        lockDir: path.join(sharedDir, 'locks'),
        rerunHistoryFile: path.join(sharedDir, 'rerunHistory.json'),
    };
}

/** What one slot's run writes for itself. */
export function slotFilesOf(root: string, slot: SlotId) {
    const stateDir = path.join(root, slotPlanOf(slot).stateFolder);

    return {
        stateDir,
        serviceLog: (name: string): string => path.join(stateDir, `service.${name}.log`),
    };
}
