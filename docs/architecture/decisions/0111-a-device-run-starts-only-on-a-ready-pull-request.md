# 0111: A device run starts only on a ready pull request

- **Status:** Accepted
- **Date:** 2026-12-14
- **Relates to:** [ADR-0113](0113-a-device-run-leaves-a-run-ledger-and-a-paired-failure-blocks.md) (the ledger a run
  writes, and the base kinds a diagnosis run records), [ADR-0086](0086-local-end-to-end-runs-select-by-impact.md) (the
  pass record a green run moves) and [ADR-0088](0088-local-maestro-runs-in-lanes-under-one-host-owned-orchestrator.md)
  (lane planning). It adds a gate before a run. It changes neither the selection nor the lanes.
- **Drivers:** owner, 2026-12-13, "Let's focus everything on that and get the maestro updates done".

## Context

A device run costs two hours for the whole tier, and a run against the wrong state is worse than no run: it looks like
proof. A run could start on a draft or a closed pull request, on a tree that was not the pull request's head, or while
CI had not passed. Other paths reached the runner (`local:maestro flows`, `npm run e2e:maestro`) without any check.

## Decision

1. **The door runs a ready gate before it reads any state.** A pure ready-gate Specification in the lane door decides
   over the facts an adapter collects (the pull request through `gh`, the working tree and head through `git`). The
   adapter reports facts and the gate decides. It has three verdicts: ready, diagnosis, refused. A refusal names its
   cause and the next step, and each cause has one stable name. An unreadable fact is a refusal, never a pass. The
   names are:
    - `noPullRequest`: GitHub says the branch has no pull request.
    - `draftPullRequest`: the pull request is a draft (waived for a run of one named flow whose file it changes).
    - `pullRequestNotOpen`: the pull request is closed or merged.
    - `githubUnreadable`: a `gh` call failed or answered what the door does not understand.
    - `gitUnreadable`: git could not say what the head or the working copy is.
    - `detachedHead`: HEAD is not on a branch.
    - `baseFetchFailed`: the pull request's base commit could not be fetched.
    - `originMainFetchFailed`: origin/main could not be fetched for a diagnosis run.
    - `headMoved`: the local head is not the pull request's head.
    - `dirtyWorkingCopy`: the working copy has uncommitted changes.
    - `ciUnreadable`: the CI verdict could not be read or ordered.
    - `ciNotPassed`: a `ci / CI verdict` run at the head did not pass. Any such run that has not completed refuses;
      once all have completed, the run that started last decides, as GitHub judges a required check by its latest
      result.
    - `turboScmBase`: `TURBO_SCM_BASE` is set outside CI.
    - `notOnOriginMain`: a diagnosis run is on a commit that is not on origin/main.
    - `noDiagnosisReason`: `MAESTRO_DIAGNOSIS` has no reason.
2. **A diagnosis run is a run for finding a cause.** `MAESTRO_DIAGNOSIS='<reason>'` skips the pull request and CI facts.
   It still needs a clean tree and a commit that is an ancestor of the fetched `origin/main`. It records its reason in
   `start`, writes no pass record, and is never evidence.
3. **The runner starts a device run only through the door or CI.** The check sits at the one place that calls
   `maestro test`, and it needs `MAESTRO_DOOR_RUN` (set by the door in each lane's environment) or `GITHUB_ACTIONS`.
   The query modes (`shard-selection`, `pack`, `exclusions`, `platforms`) run no device and work without it. A
   repoGuard test fails when a second `maestro test` call site appears. `local:maestro flows` calls the ready gate and
   writes no pass record and no ledger. The marker guards against accidental runs. It is not a security boundary,
   because anyone can set it by hand.
4. **A draft does not start Maestro through a label.** The `mobile-e2e` label does not start Maestro on a draft pull
   request, and the pull request pipeline runs again when a draft is marked ready (`ready_for_review`), so the verdict
   of the draft does not stand.

## Consequences

- A run that starts is on the pull request's head, on a clean tree, with CI green, or is plainly a diagnosis run.
- Every caller of the runner either carries the door's marker or runs in CI. A new caller that does neither is refused.
- `npm run e2e:maestro` is the CI entry for the runner, so it refuses on a developer machine on purpose.

## One-way doors

- The refusal causes' names, which the door prints and the standard cites.

## Alternatives

- **Check the pull request in the runner script.** Rejected: the script runs in CI without a local `gh`, and the gate is
  a pure function that tests can fill with facts.
- **Make the marker a security boundary.** Rejected: the machine is the owner's, and a person who sets the marker by
  hand is not an accident. The marker stops the accident.
