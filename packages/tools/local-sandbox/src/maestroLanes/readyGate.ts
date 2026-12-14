/**
 * The door's ready gate: whether a device run may start, from facts the adapter (`readyFacts.ts`) collected.
 *
 * A normal run needs a PR that GitHub reports as open and not a draft, at the local head, with a clean working copy and
 * the final CI check passed (MPOLICY-R6). A diagnosis run waives the PR facts only on a commit that is on the freshly
 * fetched origin/main, and keeps the dirty-tree refusal. A set `TURBO_SCM_BASE` is refused outside CI, because the
 * planner honours it before any other base. Any fact that could not be read refuses: a failure never reads as ready.
 *
 * @pattern Specification — `readyVerdict` is one pure predicate over plain facts, with one refusal per rule
 */

/** What GitHub says about the branch's PR. */
export type PrFact =
    | {
          readonly kind: 'found';
          readonly state: 'OPEN' | 'CLOSED' | 'MERGED';
          readonly isDraft: boolean;
          readonly headRefOid: string;
      }
    | { readonly kind: 'none' }
    | { readonly kind: 'error'; readonly detail: string };

export interface ReadyFacts {
    /** `GITHUB_ACTIONS` is set. */
    readonly inCi: boolean;
    /** `TURBO_SCM_BASE` as the door was started with it. */
    readonly turboScmBase: string | undefined;
    /** `MAESTRO_DIAGNOSIS` is set (even to nothing). */
    readonly diagnosisRequested: boolean;
    readonly diagnosisReason: string;
    readonly pr: PrFact;
    /** The final CI check run at the PR head: `error` when it could not be read. */
    readonly ci: 'success' | 'failure' | 'pending' | 'missing' | 'error';
    readonly localHead: string;
    /** `git status --porcelain` is not empty. */
    readonly dirty: boolean;
    /** The fetch of the PR's base commit and origin/main. */
    readonly fetch: 'ok' | 'failed';
    /** The checked-out commit is an ancestor of, or equal to, the freshly fetched origin/main. */
    readonly commitOnOriginMain: boolean;
    /** One flow file run, and the branch's diff against the merge base changes that flow file (R5). */
    readonly flowFileRun: boolean;
}

/** One refusal: a stable number (1 to 6 are MPOLICY-R6's, 7 to 9 are the door's own), its cause and the next step. */
export interface Refusal {
    readonly id: number;
    readonly cause: string;
    readonly next: string;
}

export type ReadyVerdict =
    | { readonly kind: 'ready' }
    | { readonly kind: 'diagnosis'; readonly reason: string }
    | { readonly kind: 'refused'; readonly refusals: readonly Refusal[] };

const refuse = (id: number, cause: string, next: string): Refusal => ({ id, cause, next });

/** Refusals that hold for every run, normal or diagnosis. */
function commonRefusals(facts: ReadyFacts): Refusal[] {
    const refusals: Refusal[] = [];

    if (!facts.inCi && facts.turboScmBase !== undefined && facts.turboScmBase !== '') {
        refusals.push(
            refuse(
                9,
                `TURBO_SCM_BASE=${facts.turboScmBase} is set, and the planner would measure the change from it instead of the merge base`,
                'unset TURBO_SCM_BASE and run again',
            ),
        );
    }

    if (facts.fetch === 'failed') {
        refusals.push(
            refuse(
                4,
                'the base commit could not be fetched, so the merge base is unknown',
                'check the network and git remote, then run again',
            ),
        );
    }

    return refusals;
}

/** Refusals about the PR itself, for a normal run. */
function prRefusals(facts: ReadyFacts): Refusal[] {
    const { pr } = facts;

    if (pr.kind === 'none') {
        return [
            refuse(
                1,
                'this branch has no pull request',
                'open a draft PR, push, and mark it ready when you ask for review',
            ),
        ];
    }

    if (pr.kind === 'error') {
        return [refuse(4, `GitHub could not be read (${pr.detail})`, 'run `gh auth status`, then run again')];
    }

    if (pr.state !== 'OPEN') {
        return [refuse(3, `the pull request is ${pr.state.toLowerCase()}`, 'run from an open pull request')];
    }

    const refusals: Refusal[] = [];
    const draftFlowRun = pr.isDraft && facts.flowFileRun;

    if (pr.isDraft && !draftFlowRun) {
        refusals.push(
            refuse(2, 'the pull request is a draft', 'mark it ready for review once the work is done, then run'),
        );
    }

    if (facts.localHead !== pr.headRefOid) {
        refusals.push(
            refuse(
                5,
                `the local head ${facts.localHead} is not the PR head ${pr.headRefOid}`,
                'push or pull so the two match, then run again',
            ),
        );
    }

    if (!draftFlowRun) {
        if (facts.ci === 'error') {
            refusals.push(refuse(4, 'the final CI check could not be read', 'run `gh auth status`, then run again'));
        } else if (facts.ci !== 'success') {
            refusals.push(
                refuse(
                    6,
                    `the final CI check is ${facts.ci} at the PR head`,
                    'wait for CI to pass at this commit, then run again',
                ),
            );
        }
    }

    return refusals;
}

/**
 * Decides whether the door may run.
 *
 * @param facts - What the adapter read.
 * @returns `ready`, a `diagnosis` run with its reason, or every refusal with its cause and next step.
 */
export function readyVerdict(facts: ReadyFacts): ReadyVerdict {
    const refusals = commonRefusals(facts);

    if (facts.diagnosisRequested) {
        if (facts.diagnosisReason.trim() === '') {
            refusals.push(
                refuse(8, 'MAESTRO_DIAGNOSIS has no reason', "set MAESTRO_DIAGNOSIS='<why this run is needed>'"),
            );
        } else if (!facts.commitOnOriginMain) {
            refusals.push(
                refuse(
                    7,
                    'a diagnosis run is allowed only on a commit that is on origin/main',
                    'check out main (or its merge base) and run again',
                ),
            );
        }

        if (facts.dirty) {
            refusals.push(
                refuse(5, 'the working copy has uncommitted changes', 'commit or discard them, then run again'),
            );
        }

        return refusals.length > 0
            ? { kind: 'refused', refusals: [...refusals].sort((a, b) => a.id - b.id) }
            : { kind: 'diagnosis', reason: facts.diagnosisReason.trim() };
    }

    refusals.push(...prRefusals(facts));

    if (facts.dirty) {
        refusals.push(refuse(5, 'the working copy has uncommitted changes', 'commit or discard them, then run again'));
    }

    // One refusal per cause: a dirty tree and a moved head are both refusal 5, and a person reads each once.
    const sorted = [...refusals].sort((a, b) => a.id - b.id);

    return sorted.length > 0 ? { kind: 'refused', refusals: sorted } : { kind: 'ready' };
}
