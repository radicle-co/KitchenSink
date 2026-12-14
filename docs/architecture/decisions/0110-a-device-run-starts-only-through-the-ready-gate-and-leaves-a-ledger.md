# 0110: A device run starts only through the ready gate and leaves a run ledger

- **Status:** Accepted
- **Date:** 2026-12-14
- **Relates to:** [ADR-0086](0086-local-end-to-end-runs-select-by-impact.md) (the pass record a green run moves) and
  [ADR-0088](0088-local-maestro-runs-in-lanes-under-one-host-owned-orchestrator.md) (lane planning). It adds a gate
  before a run and a ledger after
  it. It changes neither the selection nor the lanes.
- **Drivers:** owner, 2026-12-13, "Let's focus everything on that and get the maestro updates done"; the select and
  MPOLICY plan (`cePlans/2026-12-13-004-select-mpolicy-build-plan.md`, part A1).

## Context

A device run costs two hours for the whole tier, and a run against the wrong state is worse than no run: it looks like
proof. Three things went wrong. A run could start on a draft or a closed pull request, on a tree that was not the pull
request's head, or while CI had not passed. A run left no record a reader could judge, so "the device tier passed" was
a sentence and not a fact. And other paths reached the runner (`local:maestro flows`, `npm run e2e:maestro`) without any
check.

## Decision

1. **The door runs a ready gate before it reads any state.** A pure ready-gate Specification in the lane door decides
   over
   the facts an adapter collects (the pull request through `gh`, the working tree and head through `git`). It has three
   verdicts: ready, diagnosis, refused. A refusal names its cause and the next step. The refusals are: no pull request,
   a
   draft (waived for a run of one flow file the pull request changes), a closed or merged pull request, GitHub or the
   fetch unreadable, a dirty tree or a head that is not the pull request's head, a CI verdict that is not success, and a
   `TURBO_SCM_BASE` set outside CI. An unreadable fact is a refusal, never a pass.
2. **A diagnosis run is a run for finding a cause.** `MAESTRO_DIAGNOSIS='<reason>'` skips the pull request and CI facts.
   It still needs a clean tree and a commit that is an ancestor of the fetched `origin/main`. It records its reason in
   `start`, writes no pass record, and is never evidence.
3. **The runner starts a device run only through the door or CI.** The check sits at the one place that calls
   `maestro test`, and it needs `MAESTRO_DOOR_RUN` (set by the door in each lane's environment) or `GITHUB_ACTIONS`.
   The query modes (`shard-selection`, `pack`, `exclusions`, `platforms`) run no device and work without it. A
   repoGuard test fails when a second `maestro test` call site appears. `local:maestro flows` calls the ready gate and
   writes no
   pass record and no ledger. The marker guards against accidental runs. It is not a security boundary, because anyone
   can
   set it by hand. The `mobile-e2e` label does not start Maestro on a draft pull request.
4. **Every run writes a run ledger.** One append-only file per writer kind per host, JSON lines, version 1, in the kept
   folder `e2eLedger/<repoKey>/`, under 4 KB a line. `start` carries the head, the platform, the run kind, the base, the
   selected count and a digest of the selected flow ids. `flow` events carry the outcome, the time, the phases and, for
   a
   failure, a class and the first failed step. `end` carries the counts. A run is complete only when its flow events
   match `start` and `end` in count and in digest. A flow that did not run is skipped, and reads as "not run", never as
   "passed". The writer cuts long text to a byte budget, and it refuses an identifier that is too long. A new event
   kind or value in version 1 makes the runs that contain it incomplete for an older reader. That is safe, because it
   fails closed.
5. **A run is device evidence only by one rule.** It is a complete run of the selected tier, of the pull request's head,
   from a base the rule accepts: the merge base with the fetched base commit, this branch's own pass record at that
   commit, or no base with exactly the whole tier selected (judged by the digest of its flow ids). Every flow passed, or
   every failure is paired with the same failure of the same class in a run at the merge base. A run that selected no
   flow, a one-off run, a diagnosis run, a story and a skipped flow are never evidence.
6. **The door books machine room and logs its own wait.** The machine-room check reads the lane costs
   (`laneCosts.json`) and the machine, and waits for room for one lane. The door writes the wait as a `loadWait` event.
   The owner's hook keeps its own check, and the stricter refusal stands.

## Consequences

- A run that starts is on the pull request's head, on a clean tree, with CI green, or is plainly a diagnosis run.
- A reader can judge a run from its ledger lines alone, and the report the door prints is built from them. Every
  worktree
  of the repository shares one ledger file, so a reader skips and reports a line it cannot read. A line that names its
  run makes that run incomplete. A line torn by a crash names no run, but its run has no `end`, so it is incomplete
  anyway. The next write closes the torn line with a newline.
- The ledger and the kept folders `e2eGreen/` and `storyBaselines/` sit under the state root and are not in the
  repository. Losing one loses evidence, not code.
- Every caller of the runner either carries the door's marker or runs in CI. A new caller that does neither is refused.

## One-way doors

- The ledger's line format and version 1, and the meaning of `complete` and of the base kinds. Readers parse these
  files for weeks after the writer changes.
- The refusal causes' names, which the door prints and the standard cites.

## Alternatives

- **Check the pull request in the runner script.** Rejected: the script runs in CI without a local `gh`, and the gate is
  a pure function that tests can fill with facts.
- **Trust `end` for completeness.** Rejected: a missing or stray flow event would pass. The digest of the flow ids is
  what proves which flows ran.
- **Treat a failed flow as passed when it also fails on main.** Rejected without pairing: only the same flow, step and
  error text at the merge base counts, and an unknown failure class never pairs.
