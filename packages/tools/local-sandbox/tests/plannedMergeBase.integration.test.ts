/**
 * The contract between the planner and the door's evidence rule: the merge base the planner measures from is the one the
 * evidence rule accepts. The real planner runs over a throwaway repository; its answer goes through `ledgerBaseOf` into
 * `evidenceVerdict`, with the merge base computed as the door computes it.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { mergeBaseOf, type GitPort } from '@kitchensink/e2e-plan/gitChangeSet';
import {
    LEDGER_VERSION,
    evidenceVerdict,
    selectionDigest,
    summarizeRuns,
    type LedgerEvent,
} from '@kitchensink/e2e-plan/runLedger';
import { runPlan } from '@kitchensink/e2e-plan/runPlan';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { ledgerBaseOf, type LedgerBase } from '../src/maestroLanes/ledgerBase.js';

const AT = '2026-12-14T10:00:00.000Z';
const root = mkdtempSync(join(tmpdir(), 'plannedMergeBase-'));
const state = mkdtempSync(join(tmpdir(), 'plannedMergeBaseState-'));

// eslint-disable-next-line sonarjs/no-os-command-from-path -- git is found on PATH; it is the developer's own
const git = (...args: string[]): string => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
const port: GitPort = { exec: (_file, args) => Promise.resolve({ code: 0, stdout: `${git(...args)}\n` }) };

const commit = (path: string, text = `${path}\n`): string => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
    git('add', path);
    git('commit', '-q', '-m', path);

    return git('rev-parse', 'HEAD');
};

let prBase = '';
let head = '';
let planned: LedgerBase;

beforeAll(async () => {
    git('init', '-q', '-b', 'main');
    git('config', 'user.email', 'a@b.c');
    git('config', 'user.name', 'n');
    commit('package.json', '{ "private": true }\n');
    git('checkout', '-q', '-b', 'work');
    head = commit('docs/mine.md');
    git('checkout', '-q', 'main');
    // Main moves on, so the merge base is not the pull request base.
    prBase = commit('docs/theirs.md');
    git('checkout', '-q', 'work');

    const plan = await runPlan(
        root,
        { ...process.env, CI: '', XDG_STATE_HOME: state },
        { platform: 'android', prBase },
    );

    planned = ledgerBaseOf(plan.base, plan.previous);
}, 120_000);

afterAll(() => {
    rmSync(root, { recursive: true, force: true });
    rmSync(state, { recursive: true, force: true });
});

/** A passing run of one flow that recorded `base`. */
const verdictFor = async (base: LedgerBase) => {
    const common = { v: LEDGER_VERSION, runId: 'r1', at: AT } as const;
    const events: readonly LedgerEvent[] = [
        {
            ...common,
            ev: 'start',
            host: 'mac',
            platform: 'android',
            head,
            runKind: 'tier',
            selected: 1,
            selection: selectionDigest(['a']),
            reasons: ['changed'],
            base,
        },
        { ...common, ev: 'flow', flow: 'a', outcome: 'passed', seconds: 1, phases: {} },
        { ...common, ev: 'end', selected: 1, passed: 1, failed: 0, skipped: 0 },
    ];
    const run = summarizeRuns({ events, tornTail: false, unreadable: [] }).get('r1');

    const mergeBase = await mergeBaseOf(port, prBase, head);

    if (run === undefined || mergeBase === undefined) {
        throw new Error('the fixture made no run or no merge base');
    }

    return evidenceVerdict(run, {
        mergeBaseWithFetchedBase: mergeBase,
        ownPassRecordCommit: undefined,
        tierDigest: selectionDigest(['a', 'b']),
        platform: 'android',
        prHead: head,
    }).evidence;
};

describe('the merge base the planner measures from', () => {
    it('is accepted as evidence for a run it narrowed', async () => {
        expect(await verdictFor(planned)).toBe('yes');
    });

    it('is refused when it names another commit', async () => {
        expect(await verdictFor({ kind: 'mergeBase', commit: prBase })).toBe('no');
    });
});
