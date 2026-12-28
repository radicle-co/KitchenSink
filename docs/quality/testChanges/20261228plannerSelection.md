# Test change: planner selection rows (901-A2)

TEST-CHANGE: `packages/tools/e2ePlan/__tests__/impactPolicy.test.ts` blob=18b7d09b51b7f627172f12b84824221300808320

TEST-CHANGE: `packages/tools/e2ePlan/__tests__/greenStamp.test.ts` blob=671efbaedeb3f2c13f2f3ecc6251c20fc89ab248

TEST-CHANGE: `packages/tools/e2ePlan/tests/e2eImpactClassification.integration.test.ts` blob=7923a2b15cd71e0308f3a50f9f8155a6690b41aa

TEST-CHANGE: `packages/tools/e2ePlan/tests/e2eZeroList.integration.test.ts` blob=absent

- kind: assertionEdit
- reason: The signed selection plan changes three rules for the phone tier. A nothing-list selects no flow, only a
  workflow that reaches a device run selects every flow, and a phone run with no pass record measures from the merge
  base. `classifyPath` takes a tier, so each row asserts both tiers. "A phone with no stamp has no base" is now two rows,
  with and without the pull request's base. The generated infrastructure docs row keeps `all` on web and expects no
  phone flow. The regenerated docs rows also expect the names of the skipped files. The zero-list guard moved to
  `packages/tools/repoGuards/__tests__/e2eZeroList.test.ts` with its assertions, because the guard tier runs on every
  pull request and the old tier did not.
- coverage: the same files and the moved guard. A web answer that changes, a `.github` file that is no workflow and
  selects nothing, or a merge base given to web fails them.
- reviewer: qse
