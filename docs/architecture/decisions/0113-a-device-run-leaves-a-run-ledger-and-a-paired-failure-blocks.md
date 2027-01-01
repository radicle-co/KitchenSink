# 0113: A device run leaves a run ledger, and a failure that also fails on main still blocks

- **Status:** Accepted
- **Date:** 2026-12-25
- **Supersedes:** [ADR-0110](0110-a-device-run-leaves-a-run-ledger.md). Decision 2 is changed, decisions 1 and 4 gain
  detail, and decision 3 is new. Everything else is carried forward in substance, so this record is complete on its own.
- **Amends:** [ADR-0086](0086-local-end-to-end-runs-select-by-impact.md) section 1, on when a run moves a pass record
  (decision 3).
- **Relates to:** [ADR-0088](0088-local-maestro-runs-in-lanes-under-one-host-owned-orchestrator.md) (lane planning). It adds a ledger
  after a run and a room check before it. It changes neither the selection nor the lanes.
  It does change when the pass record moves.
- **Drivers:** owner, 2026-12-13, "Let's focus everything on that and get the maestro updates done". Owner, 2026-12-14,
  asked whether a PR's flow that fails as it already fails on main blocks the merge: "Always fix in the PR".

## Context

A device run costs two hours for the whole tier, and a run left no record a reader could judge. So "the device tier
passed" was a sentence and not a fact. A run also started with no check that the machine had room for a lane.

## Decision

1. **A device run's record is a run ledger.** One append-only file per writer kind per host, JSON lines, version 1, in
   the kept folder `e2eLedger/<repoKey>/`, under 4 KB a line. `start` carries the head, the platform, the run kind, the
   base, the selected count and a digest of the selected flow ids. `flow` events carry the outcome, the time, the phases
   and, for a failure, a class, the first failed step and the error text. `end` carries the counts. A run is complete
   only when its flow events match `start` and `end` in count and in digest. A flow that did not run is skipped, and
   reads as "not run", never as "passed". The run kind is `diagnosis` when the gate let the
   run start as a diagnosis. Otherwise it is `oneOff` when the run names `--one-off` or `--flows` flows, uses a text size
   or locale that is not the default, or runs on an iPad, and `tier` for the rest. `start` can also name the pull request, in an optional field. The writer cuts
   long text to a byte budget, and it refuses an identifier that is too long. A new event kind or value in version 1
   makes the runs that contain it incomplete for an older reader. That is safe, because it fails closed.
2. **A run is device evidence only by one rule.** It is a complete run of the selected tier, of the pull request's head,
   on the platform asked about, from a base the rule accepts: the merge base with the fetched base commit, this
   branch's own pass record at that commit, or no base with exactly the whole tier selected (judged by the digest of its
   flow ids). The selector writes the merge base kind for a phone run with no pass record (ADR-0086 section 1), and the
   door records no other ref as one. A flow that only the sandbox can run is owed by the host: it is never selected, so it is not part of the
   tier. Every flow passed. A failed flow is never evidence, even when the same failure is in a run at the merge
   base. A run that selected no flow, a one-off run (an iPad run is one), a diagnosis run, a story and a skipped flow are
   never evidence. A
   failure that pairs with the same failure at the merge base is a fact for the report only. The report prints it as
   "fails on main too", never as passed, and the failure is fixed in the PR.
3. **A run has an `end` line only when it proved its head.** Every lane of the platform exited 0, the screen check
   passed, the text size and locale held, and HEAD and the tree are unchanged after the lanes. Without the line the run
   is incomplete. The `end` line gains no field, because an older reader would drop it and still say yes. A platform that
   did not prove its head moves no pass record. An iPad run moves no iOS pass record.
4. **Machine room is booked before a lane starts, once per turn and machine.** The room check reads the lane costs
   (`laneCosts.json`) and the machine, and waits for room for one lane. A wait it causes is recorded as a `loadWait` event. Room is booked after the host lock, and HEAD and the tree are
   read again after it. The run is refused when there is no room after the wait, or when the room cannot be read, and
   when the tree read refuses it (`headMoved`, `dirtyWorkingCopy`, `gitUnreadable`, as ADR-0111 names them). The owner's hook keeps
   its own check, and the stricter refusal stands.

## Consequences

- A reader can judge a run from its ledger lines alone. Every
  worktree of the repository shares one ledger file, so a reader skips and reports a line it cannot read. A line that
  names its run makes that run incomplete. A line torn by a crash names no run, but its run has no `end`, so it is
  incomplete anyway. The next write closes the torn line with a newline.
- The door writes the ledger, books room before each lane and prints a report from the ledger's own lines. The report
  says "not run on this host" for a flow the host leaves out, and never "passed".
- The ledger and the kept folders `e2eGreen/` and `storyBaselines/` sit under the state root and are not in the
  repository. Losing one loses evidence, not code.

## One-way doors

- The ledger's line format and version 1, and the meaning of `complete`, of the base kinds and of the run kinds
  `tier`, `oneOff` and `diagnosis`. Readers parse these files for weeks after the writer changes.

## Alternatives

- **Trust `end` for completeness.** Rejected: a missing or stray flow event would pass. The digest of the flow ids is
  what proves which flows ran.
- **Treat a failed flow as evidence when it also fails on main.** Rejected by the owner on 2026-12-14. A failure that
  matches main never excuses a PR. Pairing stays as a report fact: the same flow, first failed step and stored error
  text at the merge base, in a run from the door's own ledger files only. The failure class is not compared, because a
  person sets it at triage and the match is how they learn that a failure is main's.
