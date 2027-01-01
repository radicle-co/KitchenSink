/**
 * The planner knows its apps by name (SELECT-R11): a change in a new app already selects every flow of the known ones,
 * but the new app's own end-to-end tests would stay unknown, and nothing else would fail. So an app with such tests
 * must be named by a planner profile.
 */
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

import { MOBILE_PROFILE, WEB_PROFILE } from '@kitchensink/e2e-plan/repoModels';
import { describe, expect, it } from 'vitest';

const repo = resolve(import.meta.dirname, '../../../..');

/** An app's own end-to-end tests: flows, a Playwright folder or a Playwright config. */
const E2E_MARK =
    /^(packages\/apps\/(?:[\w-]+\/)+?)(?:\.maestro\/|tests\/e2e\/|playwright[\w.-]*\.config\.[cm]?[jt]s$)/u;

const appsWithE2e = (files: readonly string[]): readonly string[] =>
    [...new Set(files.flatMap((file) => E2E_MARK.exec(file)?.[1] ?? []))].sort((a, b) => a.localeCompare(b));

const unnamed = (files: readonly string[]): readonly string[] =>
    appsWithE2e(files).filter(
        (app) => ![WEB_PROFILE, MOBILE_PROFILE].some((profile) => profile.cruise.some((root) => root.startsWith(app))),
    );

const tracked = (): readonly string[] =>
    // eslint-disable-next-line sonarjs/no-os-command-from-path -- git is found on PATH; it is the developer's own
    execFileSync('git', ['ls-files', '-z', '--', 'packages/apps'], { cwd: repo, encoding: 'utf8' }).split('\0');

describe('every app with end-to-end tests is named by a planner profile', () => {
    it('holds for the real tree, which has two such apps', () => {
        expect(appsWithE2e(tracked())).toHaveLength(2);
        expect(unnamed(tracked())).toEqual([]);
    });

    it.each([
        'packages/apps/shop/web/playwright.config.ts',
        'packages/apps/shop/web/tests/e2e/home.spec.ts',
        'packages/apps/shop/mobile/.maestro/home.yaml',
    ])('fails for a new app holding %s', (file) => {
        expect(unnamed([file])).toHaveLength(1);
    });

    it('asks nothing of an app folder with no end-to-end tests', () => {
        expect(unnamed(['packages/apps/shop/web/src/page.tsx'])).toEqual([]);
    });
});
