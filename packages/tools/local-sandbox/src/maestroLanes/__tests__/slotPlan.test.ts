import { readFileSync } from 'node:fs';
import path from 'node:path';

import { globSync } from 'glob';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

import { macPathsOf } from '../macSession.js';
import { DRIVER_PORT_BASE, sharedFilesOf, slotFilesOf, slotOfTurn, slotPlanOf } from '../slotPlan.js';

/** Whether one path is the other, or holds it, by segment: `localMaestro` does not hold `localMaestro.s2`. */
const overlap = (a: string, b: string): boolean => {
    const [left, right] = [a.split('/'), b.split('/')];

    return left.slice(0, right.length).every((segment, k) => segment === right[k]);
};

/** Every folder and file one slot owns, on WSL and on the Mac. */
const pathsOf = (slot: 'ios' | 'android'): readonly string[] => {
    const files = slotFilesOf('/root', slot);
    const mac = macPathsOf(slotPlanOf(slot), '/Users/x');

    return [
        files.stateDir,
        files.serviceLog('parseWorker'),
        mac.laneFolder,
        mac.laneHostScript,
        mac.androidLaneHostScript,
        mac.laneHome(1),
        path.dirname(mac.laneHome(1)),
        mac.runTree('localMaestro'),
    ];
};

describe('slotPlanOf — the two slots of one machine', () => {
    it('gives no two slots the same value in any field', () => {
        const ios = slotPlanOf('ios');
        const android = slotPlanOf('android');

        // Generic over the record, so a field added later is checked too.
        for (const field of Object.keys(ios) as (keyof typeof ios)[]) {
            expect(android[field], field).not.toBe(ios[field]);
        }

        expect(Object.keys(android)).toEqual(Object.keys(ios));
    });

    it('gives no slot a path that is, or holds, a path of the other', () => {
        for (const ios of pathsOf('ios')) {
            for (const android of pathsOf('android')) {
                expect(overlap(ios, android), `${ios} and ${android}`).toBe(false);
            }
        }
    });

    it('keeps the iOS slot on the names every earlier checkout uses', () => {
        const mac = macPathsOf(slotPlanOf('ios'));

        expect(slotFilesOf('/root', 'ios').stateDir).toBe('/root/localMaestro');
        expect(mac.runTree('localMaestro')).toBe('ksIos/run/localMaestro');
        expect(mac.laneHome(1)).toBe('ksIos/lanes/lane1');
        expect(mac.laneHostScript).toBe('ksIos/lane/laneHost.sh');
        expect(mac.androidLaneHostScript).toBe('ksIos/lane/androidLaneHost.sh');
        expect(slotPlanOf('ios').sshControlName).toBe('ksIosCm');
        expect(DRIVER_PORT_BASE).toBe(7000);
    });
});

describe('sharedFilesOf and slotFilesOf — what is shared and what is per slot', () => {
    it('keeps the lock, its queue and the rerun history at one shared root', () => {
        const shared = sharedFilesOf('/root');

        expect(shared.sharedDir).toBe('/root/localMaestro');
        expect(shared.lockFile).toBe('/root/localMaestro/maestroLanes.lock');
        expect(shared.lockDir).toBe('/root/localMaestro/locks');
        expect(shared.rerunHistoryFile).toBe('/root/localMaestro/rerunHistory.json');
    });

    it('puts no shared path under the second slot', () => {
        const { stateDir } = slotFilesOf('/root', 'android');

        for (const file of Object.values(sharedFilesOf('/root'))) {
            expect(overlap(file, stateDir), file).toBe(false);
        }
    });

    it('logs each slot services under its own state folder', () => {
        expect(slotFilesOf('/root', 'android').serviceLog('parseWorker')).toBe(
            '/root/localMaestro.s2/service.parseWorker.log',
        );
    });
});

describe('slotOfTurn', () => {
    it.each([
        [['ios'], 'ios'],
        [['android'], 'android'],
        // Android on WSL: one turn holds both, and the only Mac user is iOS.
        [['android', 'ios'], 'ios'],
    ] as const)('gives the turn %j the slot %s', (platforms, slot) => {
        expect(slotOfTurn(platforms)).toBe(slot);
    });
});

describe('the guard: per-slot values are written in slotPlan.ts only', () => {
    const root = path.join(import.meta.dirname, '../../..');

    /** Text and numbers a slot owns: a state folder, a second-slot Mac folder, a lane serial, a driver port base. */
    const ownedSegment = /^(localMaestro(\.s\d)?|lanes?\.s\d|run\.s\d|ksIosCm(-.*)?)$/u;

    const slotValues = (file: string, source: string): string[] => {
        const found: string[] = [];

        const visit = (node: ts.Node): void => {
            if (
                (ts.isStringLiteralLike(node) ||
                    ts.isTemplateHead(node) ||
                    ts.isTemplateMiddle(node) ||
                    ts.isTemplateTail(node)) &&
                (node.text.split('/').some((segment) => ownedSegment.test(segment)) ||
                    /emulator-55(5[6-9]|[67]\d)/u.test(node.text))
            ) {
                found.push(`${file}: ${node.text}`);
            }

            if (ts.isNumericLiteral(node) && /^(7000|7100)$/u.test(node.text)) {
                found.push(`${file}: ${node.text}`);
            }

            ts.forEachChild(node, visit);
        };

        visit(ts.createSourceFile(file, source, ts.ScriptTarget.Latest));

        return found;
    };

    it('finds each kind of value when one is planted', () => {
        const planted = [
            "a('localMaestro'); b(`ksIos/lanes.s2/${k}`); c('emulator-5556'); d(7000); e('localMaestro.sh');",
            'f(`${root}/localMaestro.s2`); g(`${root}/localMaestro/${name}`);',
        ].join('\n');

        expect(slotValues('planted.ts', planted)).toHaveLength(6);
    });

    it('finds none in the lane modules', () => {
        const modules = globSync(['src/maestroLanes/**/*.ts', 'bin/*.ts'], {
            cwd: root,
            ignore: ['**/__tests__/**', '**/__fixtures__/**'],
        });

        // A glob that finds nothing would pass.
        expect(modules).toContain('bin/maestroLanes.ts');

        const offenders = modules
            .filter((file) => file !== 'src/maestroLanes/slotPlan.ts')
            .flatMap((file) => slotValues(file, readFileSync(path.join(root, file), 'utf8')));

        expect(offenders).toEqual([]);
    });
});
