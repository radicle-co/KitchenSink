/**
 * The language detector loads hundreds of megabytes of data, so its reach is held to two lines: only
 * `sentenceDetector.ts` imports the `eld` library, and nothing but tests and the named importers below imports
 * `sentenceDetector.ts`, inside recipe-core too (a module of recipe-core that an app bundles would carry the library
 * with it). A service that comes to need the detector is added to the named importers here.
 *
 * ## Mutation evidence
 *
 * Each planted in a tracked file, seen red, then removed: an import of the subpath in an app file; a relative import in
 * another recipe-core module; the same as `await import(...)`.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { isUnitTestFile, repoRoot } from './serviceSources.js';
import { importsModule, isSource, moduleSpecifiers, trackedPackageFiles } from './workspaceSourceScan.js';

const DETECTOR = {
    subpath: '@kitchensink/recipe-core/step-writing/sentence-detector',
    module: 'packages/shared/recipe-core/src/stepWriting/sentenceDetector',
};

/** The files outside tests that may import the detector. The judge of the model test is a script, in no bundle. */
const NAMED_IMPORTERS = ['packages/clients/bedrock/scripts/bakeOff/judge.ts'];

const isTestFile = (file: string): boolean => isUnitTestFile(file) || file.includes('/tests/');

const importsEld = (file: string, text: string): boolean =>
    moduleSpecifiers(file, text).some((spec) => spec === 'eld' || spec.startsWith('eld/'));

/** @sideEffect Reads the file. */
const textOf = (file: string): string => readFileSync(join(repoRoot, file), 'utf8');

/** @sideEffect Runs git and reads each source file. */
const sources = (): string[] => trackedPackageFiles().filter(isSource);

describe('the language detector', () => {
    it('is the only importer of eld, and the scan sees its import', () => {
        expect(sources().filter((file) => importsEld(file, textOf(file)))).toEqual([`${DETECTOR.module}.ts`]);
    });

    it('is imported by tests and the named importers only', () => {
        const importers = sources().filter((file) => importsModule(file, textOf(file), DETECTOR));

        expect(importers.filter((file) => !isTestFile(file))).toEqual(NAMED_IMPORTERS);
        expect(importers.filter(isTestFile)).not.toHaveLength(0);
    });
});
