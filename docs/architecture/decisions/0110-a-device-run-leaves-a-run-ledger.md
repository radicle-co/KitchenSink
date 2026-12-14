# 0110: A device run leaves a run ledger

- **Status:** Accepted
- **Date:** 2026-12-14
- **Relates to:** [ADR-0086](0086-local-end-to-end-runs-select-by-impact.md) (the pass record a green run moves) and
  [ADR-0088](0088-local-maestro-runs-in-lanes-under-one-host-owned-orchestrator.md) (lane planning). It adds a ledger
  after a run and a room check before it. It changes neither the selection nor the lanes.
- **Drivers:** owner, 2026-12-13, "Let's focus everything on that and get the maestro updates done".

## Context

A device run costs two hours for the whole tier, and a run left no record a reader could judge. So "the device tier
passed" was a sentence and not a fact. A run also started with no check that the machine had room for a lane.

## Decision

1. **Every run writes a run ledger.** One append-only file per writer kind per host, JSON lines, version 1, in the kept
   folder `e2eLedger/<repoKey>/`, under 4 KB a line. `start` carries the head, the platform, the run kind, the base, the
   selected count and a digest of the selected flow ids. `flow` events carry the outcome, the time, the phases and, for
   a failure, a class and the first failed step. `end` carries the counts. A run is complete only when its flow events
   match `start` and `end` in count and in digest. A flow that did not run is skipped, and reads as "not run", never as
   "passed". The writer cuts long text to a byte budget, and it refuses an identifier that is too long. A new event
   kind or value in version 1 makes the runs that contain it incomplete for an older reader. That is safe, because it
   fails closed.
2. **A run is device evidence only by one rule.** It is a complete run of the selected tier, of the pull request's head,
   from a base the rule accepts: the merge base with the fetched base commit, this branch's own pass record at that
   commit, or no base with exactly the whole tier selected (judged by the digest of its flow ids). Every flow passed, or
   every failure is paired with the same failure of the same class in a run at the merge base. A run that selected no
   flow, a one-off run, a diagnosis run, a story and a skipped flow are never evidence.
3. **The door books machine room and logs its own wait.** The machine-room check reads the lane costs
   (`laneCosts.json`) and the machine, and waits for room for one lane. The door writes the wait as a `loadWait` event.
   The owner's hook keeps its own check, and the stricter refusal stands.

## Consequences

- A reader can judge a run from its ledger lines alone, and the report the door prints is built from them. Every
  worktree of the repository shares one ledger file, so a reader skips and reports a line it cannot read. A line that
  names its run makes that run incomplete. A line torn by a crash names no run, but its run has no `end`, so it is
  incomplete anyway. The next write closes the torn line with a newline.
- The ledger and the kept folders `e2eGreen/` and `storyBaselines/` sit under the state root and are not in the
  repository. Losing one loses evidence, not code.

## One-way doors

- The ledger's line format and version 1, and the meaning of `complete` and of the base kinds. Readers parse these
  files for weeks after the writer changes.

## Alternatives

- **Trust `end` for completeness.** Rejected: a missing or stray flow event would pass. The digest of the flow ids is
  what proves which flows ran.
- **Treat a failed flow as passed when it also fails on main.** Rejected without pairing: only the same flow, step and
  error text at the merge base counts, and an unknown failure class never pairs.
