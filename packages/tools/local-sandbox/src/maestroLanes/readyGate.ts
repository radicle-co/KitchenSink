/**
 * The door's ready gate: whether a device run may start, from facts the adapter (`readyFacts.ts`) collected.
 *
 * A normal run needs a PR that GitHub reports as open and not a draft, at the local head, with a clean working copy and
 * the final CI check passed (MPOLICY-R6). A draft is let through for one flow whose own file the branch changed (R5).
 * A diagnosis run waives the PR facts only on a commit that is on the freshly fetched origin/main, and keeps the
 * dirty-tree refusal. A set `TURBO_SCM_BASE` is refused outside CI, because the planner honours it before any other
 * base. Any fact that could not be read refuses: a failure never reads as ready.
 *
 * @pattern Specification — `readyVerdict` is one pure predicate over plain facts, with one named refusal per cause
 */

/** What GitHub says about the branch's PR, and what the gate needs beside it when there is one. */
export type PrFact =
    | {
          readonly kind: 'found';
          readonly state: 'OPEN' | 'CLOSED' | 'MERGED';
          readonly isDraft: boolean;
          readonly headRefOid: string;
          readonly number: number;
          /** The pull request's base commit, which the merge base is taken from. */
          readonly baseRefOid: string;
          /**
           * The latest `ci / CI verdict` run at the PR head decides; `unreadable` when the checks could not be read,
           * `unordered` when the runs could not be ordered by start time.
           */
          readonly ci: 'success' | 'failure' | 'pending' | 'missing' | 'unreadable' | 'unordered';
          /** The fetch of the PR's base commit. */
          readonly fetch: 'ok' | 'failed';
          /** The repository path of the one flow the run names, or `undefined` for any other run. */
          readonly namedFlowFile: string | undefined;
          /**
           * The files the branch changes against its merge base. `notNeeded` when the run cannot use the draft waiver
           * (no draft, or not one named flow), `unreadable` when it could and git could not say.
           */
          readonly changedFiles: readonly string[] | 'notNeeded' | 'unreadable';
      }
    /** GitHub said there is no pull request for the branch. */
    | { readonly kind: 'none' }
    /** The adapter did not ask GitHub, because git had already refused the run. */
    | { readonly kind: 'notAsked' }
    | { readonly kind: 'error'; readonly detail: string };

/** What git says about the checked-out commit. */
export type GitFact =
    | {
          readonly kind: 'ok';
          readonly head: string;
          /** `git status --porcelain` is not empty. */
          readonly dirty: boolean;
          /** HEAD is not on a branch. */
          readonly detached: boolean;
      }
    | { readonly kind: 'error'; readonly detail: string };

/** The facts every run has. */
interface CommonFacts {
    /** `GITHUB_ACTIONS` is set. */
    readonly inCi: boolean;
    /** `TURBO_SCM_BASE` as the door was started with it. */
    readonly turboScmBase: string | undefined;
    readonly git: GitFact;
}

/** A normal run asks GitHub; a diagnosis run asks it nothing and needs the fetched origin/main instead. */
export type ReadyFacts = CommonFacts &
    (
        | { readonly run: 'normal'; readonly pr: PrFact }
        | {
              readonly run: 'diagnosis';
              readonly reason: string;
              /** The fetch of origin/main. */
              readonly fetch: 'ok' | 'failed';
              /** The checked-out commit is an ancestor of, or equal to, the freshly fetched origin/main. */
              readonly onOriginMain: boolean;
          }
    );

/**
 * Every refusal by its stable name, with the next step it tells the person. The name is the contract (ADR-0111): a
 * document or a test cites it, and a cause has exactly one.
 */
export const REFUSAL_NEXT = {
    turboScmBase: 'unset TURBO_SCM_BASE and run again',
    noPullRequest: 'open a draft PR, push, and mark it ready when you ask for review',
    pullRequestNotOpen: 'run from an open pull request',
    draftPullRequest: 'mark it ready for review once the work is done, then run',
    githubUnreadable: 'run `gh auth status`, then run again',
    gitUnreadable: 'check that this is a git checkout that git can read, then run again',
    detachedHead: "check out the pull request's branch, then run again",
    baseFetchFailed: 'check the network and git remote, then run again',
    originMainFetchFailed: 'check the network and git remote, then run again',
    headMoved: 'push or pull so the two match, then run again',
    dirtyWorkingCopy: 'commit or discard them, then run again',
    ciUnreadable: 're-run the CI verdict check or push, then run again',
    ciNotPassed: 're-run the failed CI run or push, wait for CI to pass at this commit, then run again',
    notOnOriginMain: 'check out main (or its merge base) and run again',
    noDiagnosisReason: "set MAESTRO_DIAGNOSIS='<why this run is needed>'",
} as const;

export type RefusalId = keyof typeof REFUSAL_NEXT;

/** One refusal: its stable name, its cause and the next step. */
export interface Refusal {
    readonly id: RefusalId;
    readonly cause: string;
    readonly next: string;
}

export type ReadyVerdict =
    /** `head`, `pr` and `baseRefOid` are what the gate judged, so nothing later reads them a second time. */
    | { readonly kind: 'ready'; readonly head: string; readonly pr: number; readonly baseRefOid: string }
    | { readonly kind: 'diagnosis'; readonly head: string; readonly reason: string }
    | { readonly kind: 'refused'; readonly refusals: readonly Refusal[] };

const refuse = (id: RefusalId, cause: string): Refusal => ({ id, cause, next: REFUSAL_NEXT[id] });

/** Whether a draft may run: exactly the one flow the run names changed its own file (R5). */
const draftWaiver = (pr: Extract<PrFact, { kind: 'found' }>): boolean =>
    pr.isDraft &&
    pr.namedFlowFile !== undefined &&
    typeof pr.changedFiles !== 'string' &&
    pr.changedFiles.includes(pr.namedFlowFile);

/** Refusals about the pull request itself, for a normal run. */
function prRefusals(pr: PrFact, head: string): Refusal[] {
    if (pr.kind === 'none') {
        return [refuse('noPullRequest', 'this branch has no pull request')];
    }

    if (pr.kind === 'error') {
        return [refuse('githubUnreadable', `GitHub could not be read (${pr.detail})`)];
    }

    if (pr.kind === 'notAsked') {
        return [refuse('githubUnreadable', 'GitHub was not asked, so the pull request is unknown')];
    }

    if (pr.state !== 'OPEN') {
        return [refuse('pullRequestNotOpen', `the pull request is ${pr.state.toLowerCase()}`)];
    }

    const refusals: Refusal[] = [];
    const waived = draftWaiver(pr);

    if (pr.isDraft && !waived) {
        refusals.push(refuse('draftPullRequest', 'the pull request is a draft'));
    }

    if (head !== pr.headRefOid) {
        refusals.push(refuse('headMoved', `the local head ${head} is not the PR head ${pr.headRefOid}`));
    }

    if (pr.fetch === 'failed') {
        refusals.push(refuse('baseFetchFailed', 'the base commit could not be fetched, so the merge base is unknown'));
    }

    if (!waived) {
        if (pr.ci === 'unreadable' || pr.ci === 'unordered') {
            refusals.push(
                refuse(
                    'ciUnreadable',
                    pr.ci === 'unordered'
                        ? 'the CI verdict runs at this commit could not be ordered'
                        : "the pull request's checks could not be read",
                ),
            );
        } else if (pr.ci !== 'success') {
            refusals.push(refuse('ciNotPassed', `the final CI check is ${pr.ci} at the PR head`));
        }
    }

    return refusals;
}

/** Refusals of a diagnosis run, which asks GitHub nothing. */
function diagnosisRefusals(facts: Extract<ReadyFacts, { run: 'diagnosis' }>): Refusal[] {
    const refusals: Refusal[] = [];

    if (facts.reason.trim() === '') {
        refusals.push(refuse('noDiagnosisReason', 'MAESTRO_DIAGNOSIS has no reason'));
    }

    if (facts.fetch === 'failed') {
        refusals.push(refuse('originMainFetchFailed', 'origin/main could not be fetched, so the ancestry is unknown'));
    } else if (!facts.onOriginMain) {
        refusals.push(refuse('notOnOriginMain', 'a diagnosis run is allowed only on a commit that is on origin/main'));
    }

    return refusals;
}

/**
 * Decides whether the door may run.
 *
 * @param facts - What the adapter read.
 * @returns `ready`, a `diagnosis` run with its reason, or every refusal once, with its cause and next step.
 */
export function readyVerdict(facts: ReadyFacts): ReadyVerdict {
    const refusals: Refusal[] = [];

    if (!facts.inCi && facts.turboScmBase !== undefined && facts.turboScmBase !== '') {
        refusals.push(
            refuse(
                'turboScmBase',
                `TURBO_SCM_BASE=${facts.turboScmBase} is set, and the planner would measure the change from it instead of the merge base`,
            ),
        );
    }

    if (facts.git.kind === 'error') {
        refusals.push(
            refuse('gitUnreadable', `git could not say what the head or the working copy is (${facts.git.detail})`),
        );
    } else {
        if (facts.git.dirty) {
            refusals.push(refuse('dirtyWorkingCopy', 'the working copy has uncommitted changes'));
        }

        if (facts.run === 'normal') {
            refusals.push(
                ...(facts.git.detached
                    ? [refuse('detachedHead', 'HEAD is not on a branch, so there is no pull request to find')]
                    : prRefusals(facts.pr, facts.git.head)),
            );
        }
    }

    if (facts.run === 'diagnosis') {
        refusals.push(...diagnosisRefusals(facts));
    }

    // One refusal per cause, in the order they were found.
    const once = refusals.filter((refusal, index) => refusals.findIndex((other) => other.id === refusal.id) === index);

    if (once.length > 0) {
        return { kind: 'refused', refusals: once };
    }

    // With no refusal, git was read and a normal run found its pull request; the guards below only tell the compiler.
    if (facts.git.kind === 'ok' && facts.run === 'diagnosis') {
        return { kind: 'diagnosis', head: facts.git.head, reason: facts.reason.trim() };
    }

    if (facts.git.kind === 'ok' && facts.run === 'normal' && facts.pr.kind === 'found') {
        return { kind: 'ready', head: facts.git.head, pr: facts.pr.number, baseRefOid: facts.pr.baseRefOid };
    }

    return { kind: 'refused', refusals: [refuse('gitUnreadable', 'the gate could not say what it judged')] };
}
