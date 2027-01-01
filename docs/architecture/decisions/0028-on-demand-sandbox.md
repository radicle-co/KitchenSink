# 0028 — On-demand sandboxes: a button in GitHub, and midnight teardown

- **Status:** Accepted
- Date: 2026-08-27
- Deciders: owner, platform
- Related: [0005](0005-environment-tagging-and-pr-cleanup.md), [0006](0006-per-pr-feature-deploys-base-stage-and-logical-db.md), [0007](0007-sandbox-cost-controls.md), [0010](0010-ensure-exists-per-pr-deploy-gate.md), [0032](0032-deployed-ecosystem-test-tier.md)

## Context

The product is not launched and has no users, yet two complete environments run around the clock. A
measured run-rate of **$398/month** (20–27 Aug 2026) went largely to capacity nobody was using: per-PR
previews standing for nineteen days at a time, a sandbox tier idling overnight and at weekends, and
ADR-0007's nightly shutdown returning everything to full price at 09:00 every morning whether or not
anyone wanted it.

ADR-0010 made previews deploy **automatically**, on every push, and ADR-0007 made the sandbox tier sleep
rather than stop. Both were right for a team expecting the environment to be there. Neither matches "give
me a preview when I ask for one, and stop charging me when I am done."

## Decision

**1. A preview is started by a button, not by a push.** `sandboxUp.yml` is a `workflow_dispatch`
workflow — GitHub renders it as _Run workflow_ in the Actions tab. It dispatches the deploys, and that is
all it does: it applies no label and stamps no deadline, because neither is a fact worth keeping a second
copy of (see 2).

**2. A preview dies at midnight America/New_York of the day it was LAST DEPLOYED,** and both facts the
lifecycle turns on are read from the systems that already record them rather than kept as copies.

A `kitchensink-*-pr-{N}` stack EXISTING is "this PR has a sandbox". Its `LastUpdatedTime` is "when was it
last deployed". `gh pr view` says whether the pull request is still open. `sandboxReap.yml` reads those
three and presses `Sandbox Down` on whatever has outlived its day; the deadline itself is still
`.github/scripts/sandboxLifetime.sh expires-at`, unchanged, fed a deploy time instead of a press time.

⛔ The two copies this replaces were each a single point of failure, and neither may come back
(`sandboxLifecycleSingleSource.test.ts` refuses them):

- A **`sandbox-up` label** carried intent by hand, and a label a human must remember fails SILENTLY —
  forget it and everything skips, green.
- A **`SandboxExpiresAt` stack tag** carried the deadline, but `UpdateStack` REPLACES a stack's tag set
  rather than merging into it. Every deploy was therefore a writer of that tag, a deploy passing no value
  ERASED it, and one untagged stack condemned the whole token. Keeping it meant threading the number
  through four workflows, teaching five CDK apps to write it, having ordinary pushes read it back so they
  would not wipe it, and refusing hand-dispatched deploys that could not — machinery whose entire purpose
  was protecting a value from the pipeline meant to be carrying it.

The consequence is deliberate: a preview being actively pushed to stays alive, and an abandoned one dies
that night. That is a change from "the deadline is fixed at the press", which killed a sandbox out from
under someone still working in it at 23:00.

**3. Every reclamation path runs the same teardown, and each owns a different QUESTION.** One
implementation — `teardownSandboxPr.sh` — because two implementations of "what belongs to `pr-{N}`" is the
drift ADR-0005 exists to prevent. `sandboxReclamationReachability.test.ts` pins the set of jobs that invoke
it, so a fourth cannot appear unnoticed:

| owner                                      | question it answers                               | trigger                | runs the teardown              |
| ------------------------------------------ | ------------------------------------------------- | ---------------------- | ------------------------------ |
| `sandboxCleanup.yml` › `cleanup`           | this PR just closed                               | `pull_request: closed` | directly                       |
| `sandboxReapClosed.yml` › `reap-abandoned` | is this PR closed, or long abandoned?             | dispatch               | directly                       |
| `sandboxDown.yml`                          | someone asked for this one                        | dispatch               | directly                       |
| `sandboxReap.yml`                          | is this preview past midnight of its last deploy? | dispatch               | no — it presses `Sandbox Down` |
| `sandboxReconcile.yml`                     | is any preview live at all?                       | dispatch               | no — shared TIER only          |

The triggers are [ADR-0060](0060-sandbox-starts-only-by-hand.md)'s: no job runs on a cron except the midnight sandbox
stop, and the first two jobs moved out of `sandbox-deploy.yml`, which the owner disabled.

⚠️ An earlier draft of this clause said reaping had "exactly one owner". It was written when
`sandboxReap.yml` took the deadline question off the reconciler, and it overstated in two directions:
`reap-abandoned` sweeps closed and abandoned PRs, and the on-close `cleanup` job predates both. They do not conflict — each asks a different question, and a
preview reclaimed by any of them is simply gone when the next one looks — but a reader told there is one
owner goes looking for one and mis-models the system.

⛔ Deletes, never stops. The last step invokes `.github/scripts/sandboxSharedTier.sh release-if-idle`, which
removes the ALB and identity stacks when no preview is left; there is no `{"action":"stop"}` anywhere, and `sharedTierLifecycle.test.ts`
asserts that in both directions — no stop invocation, and no hand-rolled `stop-db-instance` or
`--desired-count 0` equivalent.

**4. ADR-0010's ensure-exists gate gains a precondition.** `deployGate.sh decide` takes `<intent>` as a
new REQUIRED first parameter; absence of a stack no longer deploys on its own.

⚠️ **This governs DEPLOYMENT, not VALIDATION.** The gate is untouched — `intent = false` still returns
`deploy=false`, and a validation tier may NOT conjure its own target by re-arming ensure-exists. What
differs is what an absent stack MEANS to the deployed test tier: not "reaped, carry on" but "there is
nothing to validate", so that tier skips ([ADR-0032](0032-deployed-ecosystem-test-tier.md) §6). Two
questions, two answers, both correct.

**5. ADR-0007's midnight stop survives** (`SandboxSchedulerStack`, `TimeZone.AMERICA_NEW_YORK`). Whether
anything starts the sandbox on a clock is decided by [ADR-0060](0060-sandbox-starts-only-by-hand.md), which
supersedes this section: nothing does. The sandbox starts only when Sandbox Up is pressed for one PR.

## Why each of these, and what breaks without it

### Expiry is stamped once, not derived twice

America/New_York is UTC-4 for eight months and UTC-5 for four. Any second component that recomputes
"midnight ET" can disagree with the first across a changeover, and the disagreement is invisible until a
sandbox dies an hour early in November. Computing it once and comparing a number thereafter removes the
class. `sandboxLifetime.test.ts` asserts both 2026 transitions in both directions.

**A minimum lifetime is part of the rule, not a rounding convenience.** "Midnight of the day created", read
literally, gives someone who presses the button at 23:50 a ten-minute environment — less time than the
deploy that builds it. Below two hours the expiry rolls to the following midnight.

### ⛔ The gate amendment MUST ship with the reaper, and shipping either alone is a defect

ADR-0010 made an ABSENT stack a reason to **deploy**, because a preview missing one of its services is
broken behind a green check. Under on-demand, absent stops meaning "broken" to the DEPLOY question and
starts meaning "deliberately reaped at midnight" — so ensure-exists, left alone, **rebuilds every environment
on the first push after the reaper ran. Silently. Behind a green check.**

⚠️ That re-reading is for DEPLOYMENT only. To the deployed TEST tier an absent stack still means "there is
nothing to validate", so that tier skips rather than carrying on
([ADR-0032](0032-deployed-ecosystem-test-tier.md) §6).

So `intent` is a REQUIRED first parameter rather than a defaulted one: a default is a position, silently
asserted on behalf of every caller that never considered it. Intent is decided by the CALLER, from
whether the sandbox is up, and is never carried by a PR label (§2 refuses that). `_ci.yml` calls the preview workflow
only when its `sandbox-status` probe says the sandbox is up, and the button calls it with `forced: true`: pressing
the button **is** the declaration of intent. Inside the preview workflow `INTENT` is the constant `'true'`
(`e2eBranchGraph.test.ts`), so the parameter stays required for every other caller of `deployGate.sh` without
anything per-PR deriving it.

⚠️ The converse is equally true: **a caller that cannot say whether the sandbox is up must not call the preview
workflow.** With the gate requiring intent and a caller that always claimed it, every reaped preview would be
rebuilt on the first push.

### By hand, not on a clock

This section argued for an hourly reconciler, because GitHub's scheduled workflows are best-effort. The owner ruled
on 2026-10-12 that no job runs on a schedule except the midnight sandbox stop, so the reconciler and the reaper run
by hand ([ADR-0060](0060-sandbox-starts-only-by-hand.md)). The stop, an EventBridge schedule rather than a GitHub
cron, is what still runs whether or not GitHub Actions does.

### It reconciles; it does not merely delete

A one-shot deleter fixes only the case it was written for. The reconciler also catches a teardown that died
halfway, a stack created out of band, and — the one nobody would think of — **the RDS instance AWS
auto-restarts after 7 days stopped**, which would otherwise come back by itself and bill until a human
noticed.

**An untagged sandbox is treated as EXPIRED.** That is the fail-safe direction: the tag is missing when a
deploy died before stamping one, and reaping something reproducible by one button press is the cheap
mistake. The expensive one is infrastructure no process will ever collect — which is exactly what ADR-0005
was written after.

### Why only the stop survives

The 00:00 stop is kept for a reason of its own, not as a backstop: it is what catches the 7-day RDS auto-restart in
weeks when nobody presses anything. The daily start is gone ([ADR-0060](0060-sandbox-starts-only-by-hand.md)); the
scheduler Lambda keeps a `start` action, for one PR, and only Sandbox Up invokes it.

### One teardown implementation, still

The reconciler shells out to `teardownSandboxPr.sh`, the same script the on-close cleanup and the
abandoned-preview reaper use. `sandboxReclamationReachability.test.ts` pins the set of jobs allowed to
invoke it by **set equality**, and this ADR adds the third rather than loosening the assertion — the set is
what stops a fourth copy of "what belongs to `pr-{N}`" being written somewhere nobody is guarding.

That guard also caught a real defect in the first draft of the reconciler: its teardown step was gated on
`steps.find.outputs.expired != ''` alone, so a failure in discovery would have skipped reclamation
entirely — the 2026-07-28 incident, reproduced. The teardown step now carries `!cancelled()`, and the
discovery step deliberately omits `set -e` so one stack's hiccup cannot cancel the sweep.

## Consequences

- **Previews no longer appear on their own.** A push to a PR with no live sandbox deploys nothing and says
  so. This is the intended behaviour and the largest workflow change here.

    ⚠️ It has a second half: a PR with no live sandbox also gets **no end-to-end test result of any
    kind** — every e2e tier skips rather than running against a locally booted stand-in
    ([ADR-0032](0032-deployed-ecosystem-test-tier.md)). So "deploys nothing and says so" is completed by
    "validates nothing and says so", and such a PR is green on that basis, which is the ruled outcome.
    Neither half is a green check for work that happened.

- Expected saving **$30–45/month**, on top of the $101 already recovered from Container Insights.
- **A sandbox can expire mid-session.** Press the button again — it re-stamps the expiry and redeploys,
  which is also how you extend one you are still working in.
- **The residual floor is the RDS storage**, not the ALB. An ALB cannot be stopped, only deleted — and the
  amendment below does exactly that, putting `kitchensink-alb-sandbox` and the shared identity service on
  the same on-demand lifecycle rather than leaving them as a floor.
- Per-PR logical databases (ADR-0006) are destroyed with the preview. Acceptable, and the reason a logical
  seed template is a prerequisite for treating sandbox data as reproducible.

## Residual risk

- **The reconciler's discovery reads CloudFormation stack names**, so a per-PR resource that is not part of
  a `kitchensink-*-pr-{N}` stack is invisible to it and relies on `teardownSandboxPr.sh`'s tag matching.
- Sandbox storage is still 100 GB against a modelled full-scope need of ~10–11 GB; shrinking it needs a
  deliberate instance replacement (`allocatedStorage` is hardcoded, `deletionProtection` is on).

## Amendment — the ALB was not an immovable floor, and the shared tier joins the lifecycle

This ADR recorded the sandbox ALB (~$16.43/mo) and its RDS storage as "the residual floor … deliberately out
of scope", on the grounds that deleting an ALB requires tearing down every stack importing its listener ARN
first (ADR-0002's export-in-use deadlock).

**That was measured.** With the per-PR stacks reaped, all three live exports of `kitchensink-alb-sandbox`
have exactly ONE importer: `kitchensink-identity-service-sandbox` (`SharedAlbArn` has none at all). Together
the ALB and its two public IPv4 addresses cost **$23.73/month**, billed around the clock for a tier that is
live a few hours a week.

> ⛔ **CORRECTION (2026-08-31) — an earlier revision of this section claimed "the deadlock is one stack
> deep". THAT IS FALSE, and the first real run of the reclaim proved it.** Only the ALB's _inbound_ edge was
> measured. `kitchensink-identity-service-sandbox` has nine exports of its own, and one of them is imported:
>
> ```
> Delete canceled. Cannot delete export
>   kitchensink-identity-service-sandbox:IdentityServiceLogGroupName
> as it is in use by kitchensink-identity-webhooks-sandbox.
> ```
>
> `WebhooksStack` builds a `SubscriptionFilter` on the identity service's ECS log group to drain it to the
> log-forwarder Lambda, importing the group name with `Fn.importValue`. So the chain is two deep, and the
> second link lands on the ONE sandbox stack that must not be deleted — the webhook `e2e-web`'s Clerk fixture
> blocks on. **Reclamation is therefore BLOCKED until that edge is removed.** See "The log-group edge" below.
>
> Nothing was damaged: CloudFormation cancelled the delete before removing any resource, and
> `sandboxSharedTier.sh` refused to continue to the ALB — so the ALB was never left with its importer gone.
> The mirror-order abort earned its place on its first run.

### Decision

**The shared sandbox ALB and identity service are reclaimable, not merely stopped.** They are deleted with
the tier and rebuilt by the button, joining the per-PR previews in ADR-0028's lifecycle. The RDS instance and
the NAT are unchanged — the scheduler still stops and starts those, because they _can_ be stopped and
because the data must survive.

|       | Create                                                                   | Destroy                                                              |
| ----- | ------------------------------------------------------------------------ | -------------------------------------------------------------------- |
| Owner | `sandboxUp.yml` → dispatches `sandbox-identity-deploy.yml` and **waits** | `sandboxReconcile.yml` → `.github/scripts/sandboxSharedTier.sh down` |
| Order | ALB, then the identity service that imports it                           | identity service, then the ALB                                       |

### The three things an implementer must not discover the hard way

**1. `e2e-web` does NOT need the ALB — this was the premise that decided viability.** The obvious objection
is that the Playwright suite depends on the shared tier and would break. It does depend on the tier, but
`sandboxWake.sh` **excludes ECS by construction** ("ECS is excluded for a reason rather than by omission"),
and the suite's Clerk fixture blocks on the sandbox `user.created` **webhook Lambda** backfilling
`external_id`. So its dependency is RDS + NAT + `kitchensink-identity-webhooks-sandbox` — none of which is
touched here. Had the coupling been read from the workflow's name rather than from what the script actually
wakes, this change would have been abandoned as blocked.

**2. The scheduler must not be what restores the identity service.** `priorCountParamName` keys its SSM
bookkeeping on `/kitchensink/sandbox-scheduler/ecs/{cluster}/{service}` — both CloudFormation-GENERATED
names. Delete and recreate the stack and both change, so `runStart` finds no stored prior count, skips the
service, and `sandboxUp.yml` (which greps for exactly that string) exits 1. **The button would fail on
every press after the first reap.** The resolution is ordering, not a code change: the delete happens before
the scheduler's stop, so it never records a count for a service that is about to vanish, and the rebuild
creates the service at its CDK desired count. The scheduler's ECS half is not dead — it is a general
mechanism whose subject set is now empty, and it remains the fallback if a delete fails.

**3. The deploy gate probed the wrong stack.** `sandbox-identity-deploy.yml` decides to redeploy the
global-sandbox app when `kitchensink-network-sandbox` is missing. That was correct while the ALB was
permanent. It is now the stack that can vanish, while the network stack — owning the VPC and the NAT the RDS
needs — deliberately outlives it. The old probe would answer `global_missing=false` after a reap, skip the
deploy that recreates the ALB, and fail the identity deploy on an unresolvable `SharedAlbHttpsListenerArn`.
Both stacks are now probed.

### This supersedes the 2026-07-12 "never delete the shared identity service" requirement

That requirement (task #12) said teardown must remove everything ephemeral **except** the shared identity
services and the RDS cluster, because "wiping it or the DB cluster breaks all open previews and loses data."

Half of that premise has expired and half has not:

- **"Loses data" no longer applies.** The RDS instance and every per-PR logical database live in
  `kitchensink-data-sandbox`, a different stack, which stays and is still merely stopped.
  `kitchensink-identity-webhooks-sandbox` also stays.
- **"Breaks all open previews" still applies while a preview is live** — which is why the delete runs only
  when `steps.find.outputs.live == ''` and no wake consumer is mid-flight. The invariant changes from
  _"identity always exists"_ to _"identity exists exactly while a preview does"_, enforced by the same
  reconciler that owns preview lifetime.

⛔ `prScope.sh` and `prScope.test.ts` are **unchanged and still correct**: those two stack names remain
forbidden to the `pr-{N}` matcher, which is about that matcher's precision. This is a separate, explicitly
named path — the ONE place in the repository that deletes `*-sandbox` stacks — so its safety is an explicit
pinned allowlist of two exact names plus a refusal for everything else, fired in `sandboxSharedTier.test.ts`
at the shared database, the VPC, the webhooks, the scheduler and both prod stacks. Mutation-checked in both
directions: adding `kitchensink-data-sandbox` to the allowlist fails 3 assertions, and reversing the delete
order fails 1.

### Consequences

- **Saving $23.73/month**, on top of this ADR's original $30–45 and the $101 from Container Insights.
- **A button press now costs ~5–8 minutes more** — ALB creation plus DNS — and fails loudly if the rebuild
  fails, rather than deploying previews nobody can sign into.
- **Sandbox identity CloudWatch log groups survive a teardown.** Retired by "The log-group edge" below,
  which this ADR already describes: the groups are retained rather than destroyed with the stack, so history
  crosses sandbox lifetimes.
- `continue-on-error` is deliberately absent from the reclaim step. The first draft had one so a failed ALB
  delete would not block stopping the RDS; that bought it by reporting the job GREEN, which is how an ALB
  that never deletes bills forever behind a passing check. `workflowInvariants` invariant 4 caught it. It was
  also unnecessary — the scheduler step already carries `!cancelled()`.

### Residual risk

- ⚠️ **Reclamation begins when this MERGES, not now.** `workflow_dispatch` and `schedule` resolve the
  workflow from the DEFAULT branch, so until then the reconciler on `main` has no reclaim step and
  `sandbox-identity-deploy.yml` on `main` has no ALB probe. Deleting the ALB before the merge would strand
  the shared identity service, because the rebuild path that knows about it does not exist on `main` yet.
  This is why the stacks were left standing rather than reclaimed by hand the day the change was written.
- **Nothing asserts the button end-to-end**, which is this ADR's original residual risk, now carrying more
  weight: the create half is a dispatch-and-watch of another workflow, and the first real press is still the
  test. The delete half's predicates and the workflow ordering are unit-asserted; the AWS calls are not.
- **A failed delete leaks an SSM parameter.** If the reclaim fails and the scheduler's fallback scales the
  service to zero, it writes a prior-count parameter that a later successful delete orphans. Free, and
  harmless to `runStart`, but it accumulates one per cycle.
- The ~$11.13/month of sandbox RDS gp3 storage remains, as does this ADR's note that shrinking it needs a
  deliberate instance replacement (`6056779c` reverted an attempt that wedged the data stack).

## The log-group edge — the blocker, and the fix that shipped (option C)

The reclaim could not complete while a PERSISTENT stack imported from an EPHEMERAL one. That direction was
the defect, not the symptom: `WebhooksStack` (which stays) reached into `IdentityServiceStack` (which now
comes and goes) for `IdentityServiceLogGroupName`.

Three ways out were weighed:

|     | Approach                                                                                                                 | Verdict                                                                                                                                                                                |
| --- | ------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A   | Invert the import: the identity stack creates the `SubscriptionFilter`, importing the forwarder Lambda ARN from webhooks | ⛔ Reverses the prod deploy order of two stacks. ADR-0022 is explicit that reordering that pipeline trades schema skew for message-contract skew. Rejected.                            |
| B   | Reference the log group by a shared literal NAME instead of `Fn.importValue`                                             | ⛔ Removes the CFN edge, but the group is still DELETED with the identity stack, so the surviving filter points at nothing and the drain dies silently after the first reap. Rejected. |
| C   | **A persistent stack owns the log group; both consumers import it**                                                      | ✅ Shipped.                                                                                                                                                                            |

### What shipped

`ServiceLogsStack` (`kitchensink-service-logs-{stage}`) is a new child of `GlobalStack`, which already
deploys before both consumers — so **no deploy order changed**. It owns
`/kitchensink/identity-service/{stage}` with the same one-month retention the old group had.

An explicit name matters twice: a CDK-generated name embeds the creating stack's logical id, which is the
coupling being removed; and a stable path means **log history now survives a sandbox teardown**, retiring the
"log history no longer survives" consequence recorded above.

### ⚠️ It ships as an EXPAND step, and the vestigial resource is deliberate

`WebhooksStack` still imports `kitchensink-identity-service-{stage}:IdentityServiceLogGroupName` at the
moment the identity stack deploys, because prod-deploy runs identity BEFORE webhooks. CloudFormation refuses
both to **delete** an export in use and to **change its value** while in use. So in this release the identity
stack keeps the old log group and keeps the export pointing at it, unchanged, while its container logging
moves to the imported group. After webhooks deploys later in the same run, the export has no importers and
the stack is deletable.

The contracting release — deleting `IdentityServiceLogGroup` and its `CfnOutput` — ships LATER, which is
ADR-0022's expand-first rule applied to an export instead of a column. `stacks.test.ts` asserts the remnant
is still there, so "tidying" it away early fails a test instead of failing the identity deploy.

### The guard that would have caught this

`reclaimableStackImports.test.ts` asserts the DIRECTION from CDK source: no stack under
`packages/infra/global/lib` or `identity-webhooks/infra/lib` may pass a `kitchensink-identity-service-*` or
`kitchensink-alb-*` export to `Fn.importValue`. Its prefix list is checked against
`sandboxSharedTier.sh`'s own allowlist so the two cannot drift.

⛔ It **parses** rather than greps, and the first draft of it grepped — which flagged the very comment in
`WebhooksStack` documenting the fix. `natEgressConsumers.test.ts` records that exact trap ("parsing means
comments are comments"); the same parser is reused, and a test now asserts a comment quoting a reclaimable
export name is ignored.

⚠️ The negative alone is not enough: a guard that only forbids the old import would pass just as happily if
the drain were deleted outright. `WebhooksStack.test.ts` therefore also asserts the POSITIVE — three
subscription filters still exist, and the imported one names `kitchensink-service-logs-`. Both directions
mutation-checked: pointing the drain back at the identity service fails 1 synth assertion and 2 source ones.

### Consequences of C

- **Prod templates change** on three stacks, deliberately. Keeping prod on a different shape is how ADR-0007's
  cost problem came to hide in the exempted half; the cdk-nag byte-parity proof was extended to the new stack
  rather than excused, and `cdkNagTemplateParity` now pins eight platform stacks plus cost guardrails.
- The identity task definition gets a new revision on the next prod deploy — routine, but a real deploy
  rather than a config flag.
- `prScope.test.ts` gains `kitchensink-service-logs-{prod,sandbox}` to its never-claim list.

### Residual risk

- ⚠️ **The reclaim is unblocked in CODE but not yet PROVEN end-to-end.** The blocking import is gone and the
  guards hold, but the sequence "deploy the three stacks, then delete" has not been executed. The first run
  of the reclaim is still the test — which is exactly how the log-group edge was found, so this note is not
  a formality.
- **The reclaim must not run between merging and the first deploy of these three stacks.** Until
  `kitchensink-service-logs-{stage}` exists and webhooks has repointed, the old import is still live and the
  delete still fails — loudly, and the next pass retries, so the cost is a red run rather than damage.
- The contracting release is owed. Until it ships, the identity stack carries an unused log group and an
  unimported export.
- The ~$11.13/month of sandbox RDS gp3 storage remains, as does the note that shrinking it needs a deliberate
  instance replacement (`6056779c` reverted an attempt that wedged the data stack).

## Amendment — the reconciler stops nothing

Owner ruling, verbatim:

> "when the sandbox goes down, we shouldn't take all of RDS down; just clean up the current PR sandbox
> tables. The RDS should still be stopped and started on the original schedule."

This amendment also restored the 09:00 start. That half is superseded by
[ADR-0060](0060-sandbox-starts-only-by-hand.md): there is no daily start, and the sandbox starts only when Sandbox Up
is pressed for one PR. What follows is the half that still stands.

### What changes, and what explicitly does not

| §                                                | Status                                                               |
| ------------------------------------------------ | -------------------------------------------------------------------- |
| §1 button, §4 gate                               | **Unchanged.**                                                       |
| §3 second half ("stops the shared sandbox tier") | **WITHDRAWN.** The reconciler no longer invokes `{"action":"stop"}`. |
| Update (2026-08-30), ALB + identity reclamation  | **Unchanged, and load-bearing to this decision** — see below.        |

The RDS instance and the NAT are stopped by ONE thing, the scheduler's midnight stop. Nothing else in the repository
stops them.

### Why the reconciler's stop goes, rather than merely being narrowed

A stop in the reconciler is a second trigger for the stop, firing whenever no preview happens to be live, beside the
scheduler's own. Two stops on two triggers disagree with the one start about the ECS bookkeeping: `runStop` writes
each service's prior desired count to SSM and `runStart` deliberately refuses to guess when it is missing, so a stop
the start does not expect is what leaves that bookkeeping half-applied.

⛔ The removed step's ORDERING constraint is discharged, not dropped. The 2026-08-30 amendment required the
ALB/identity delete to run BEFORE the scheduler's stop, because draining ECS tasks into an environment with
no database is what produced the `NotStabilized` wedge. With no stop in that workflow, the delete cannot be
followed by one. `sharedTierLifecycle.test.ts` asserts the absence in both directions: no `{"action":"stop"}`
invocation, and no hand-rolled `stop-db-instance` / `--desired-count 0` equivalent — the latter because
reimplementing the stop by hand is the exact defect this ADR records in the reconciler's first draft.

The "is anything using the tier" check is KEPT. It still gates the ALB and identity reclaim, which is a stack delete
and not an RDS operation, and which the ruling does not touch. It now lives in `sandboxSharedTier.sh release-if-idle`,
shared with Sandbox Down ([ADR-0060](0060-sandbox-starts-only-by-hand.md)).

### Consequences

- The ALB and identity service remain on the ON-DEMAND lifecycle of the 2026-08-30 amendment: deleted when the last
  preview goes, rebuilt by Sandbox Up. The RDS instance and the NAT are stopped, never deleted.

### Residual risk

- The per-PR logical databases are reclaimed by `teardownSandboxPr.sh` (see its §1), which is the "just
  clean up the current PR sandbox tables" half of the ruling. That path was broken for recipe previews until
  this same change; the census in `db-bootstrap/perPrInventory.ts` is what will say whether the backlog it
  left is bounded.

## Amendment — a web preview only on request (label `preview`)

Vercel allows a fixed number of deployments a day for the whole team, and a cancelled build counts. The owner ruled that
a web preview is built only for a pull request that asks for one.

- `git.deploymentEnabled` in the web `vercel.json` stops Vercel building a push to any branch but `main`.
- The label `preview` asks. `sandbox-web-preview.yml` then builds the head commit on every push of that PR. Set the label
  before the push; for a late label, re-run that workflow and the CI job "Is the sandbox up?" with its dependents.
- Without the label only the web address, the web shards and the phone tests are off. The services are deployed and
  tested as before.
- This is a label again, for the web preview only. It is not silent: a PR that changes website sign-in, or has
  `mobile-e2e`, and did not ask is red in `CI verdict` while the sandbox is up (`previewAsked.sh`, `ciVerdict.sh`).
- The list of sign-in files in `previewAsked.sh` does not see a `@clerk/*` version bump, nor
  `lib/clerkLocalization.ts`, `config/env.ts` or `packages/apps/commise/ui/src/clerk.ts`. For those the author sets the
  label.
- A `mobile-e2e` label added after the push needs a new push.
- A push with no deployment can leave the mark `Vercel Deployments – Radicle` pending for ever. No merge rule requires
  it. Wait for checks with `gh run watch <id>`, because `gh pr checks --watch` would not end.
