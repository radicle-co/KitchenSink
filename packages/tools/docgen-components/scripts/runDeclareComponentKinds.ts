/**
 * @module scripts/runDeclareComponentKinds — runs the kind codemod over the real tree.
 *
 * `npx tsx scripts/runDeclareComponentKinds.ts` from `packages/tools/docgen-components`, then regenerate the
 * catalogue with `npm run docs:generate`. `--dry` prints the plan and writes nothing.
 *
 * @sideEffect Reads every component source and rewrites the files the codemod changes.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { COMPONENT_GROUPS, REPO_ROOT } from '../src/config.js';
import { readGroup } from '../src/generate.js';
import type { ComponentImplementation } from '../src/model.js';
import {
    cleanLayerProse,
    declareKindsIn,
    planKindDeclarations,
    type KindDeclaration,
} from './declareComponentKinds.js';

const dry = process.argv.includes('--dry');
const leaves: ComponentImplementation[] = COMPONENT_GROUPS.flatMap((group) =>
    readGroup(group, REPO_ROOT).flatMap((entry) => entry.implementations),
);
const plan = planKindDeclarations(leaves);
const byFile = new Map<string, KindDeclaration[]>();

for (const declaration of plan) {
    byFile.set(declaration.sourcePath, [...(byFile.get(declaration.sourcePath) ?? []), declaration]);
}

process.stdout.write(
    `leaves ${String(leaves.length)}; ` +
        `already declared ${String(leaves.filter((leaf) => leaf.kind !== null).length)}; ` +
        `to tag ${String(plan.length)} (render ${String(plan.filter((d) => d.kind === 'render').length)}, ` +
        `orchestration ${String(plan.filter((d) => d.kind === 'orchestration').length)})\n`,
);

// git is the developer's own. The CI scanners job reports the rule below (job 146288730968).
// eslint-disable-next-line sonarjs/no-os-command-from-path -- reported by the CI scanners job
const tracked = execFileSync('git', ['ls-files', 'packages/apps'], { cwd: REPO_ROOT, encoding: 'utf8' })
    .split('\n')
    .filter((file) => /\.tsx?$/u.test(file));
let changed = 0;

for (const file of new Set([...tracked, ...byFile.keys()])) {
    const before = readFileSync(join(REPO_ROOT, file), 'utf8');
    const tagged = declareKindsIn(before, byFile.get(file) ?? []);
    const after = cleanLayerProse(tagged);

    if (after !== before) {
        changed += 1;

        if (!dry) {
            writeFileSync(join(REPO_ROOT, file), after, 'utf8');
        }
    }
}

process.stdout.write(`${dry ? 'would change' : 'changed'} ${String(changed)} files\n`);
