# Test change: the Home cards (0006-U2b and U3)

TEST-CHANGE: `packages/apps/commise/features/cooking/src/home/__tests__/homeTimerLine.test.ts` blob=8ebc4a3d8ed00f14e95ccea5f6ef16a8bc709942

- kind: assertionEdit
- reason: The timer line of a Home card now carries the share of the timer's length that is left (plan 0006-r2, D2). The
  one row that compares a whole `left` line gains `fraction`. No other expected value changes.
- coverage: the same file, with new rows for the share: running and paused, after "+ 5 min", between two changes of the
  minute, and a clock that went back.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/home/__tests__/homeCard.test.ts` blob=d1db7bb9cc786a7edb4830263c215a34b7bf0a33

- kind: assertionEdit
- reason: A Home card in the `full` form now carries the recipe's name (staff2, 2027-01-01). It also carries the photo
  and the cuisine of a recipe that has them. The rows that compare a whole `full` card gain the name. No other expected
  value changes.
- coverage: the same file, with a new row for the name, the photo and the cuisine together.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/core/src/__tests__/roadmapWidgets.test.ts` blob=cc77a721127dd2cf94d0804462cf93da8e0b4a26

- kind: assertionEdit
- reason: The "Resume cooking" placeholder is gone, so two rows lose its id and one title says two widgets.
- coverage: `packages/apps/commise/features/cooking/src/home/__tests__/descriptor.test.ts` and `packages/apps/commise/features/cooking/src/home/__tests__/ResumeSection.test.tsx`.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/web/src/components/home/skeletons/__tests__/PlaceholderWidgetCard.test.tsx` blob=19b1b77691743a30cf1d63d91fa15c169e86d7e7

- kind: delete
- reason: The rows of the removed skeleton go.
- coverage: `packages/apps/commise/features/cooking/src/home/__tests__/ResumeSection.test.tsx` proves the live section.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/web/src/components/home/skeletons/__tests__/roadmapSkeletons.test.tsx` blob=d83bb696df94baf9c593ace9e3b0a88f8f4fd9c8

- kind: delete
- reason: The rows of the removed skeleton go.
- coverage: `packages/apps/commise/features/cooking/src/home/__tests__/ResumeSection.test.tsx` proves the live section.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/mobile/tests/components/home/roadmapSkeletons.native.test.tsx` blob=3f6c771cd9404576e1bc9eb94e76fc3de1b2d67a

- kind: delete
- reason: The rows of the removed skeleton go.
- coverage: `packages/apps/commise/features/cooking/src/home/__tests__/ResumeSection.native.test.tsx`.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/mobile/tests/components/shellColourRoles.native.test.tsx` blob=42b136c6b106fdfbc7e3db44ae7e14b6b759a662

- kind: delete
- reason: The colour row of the removed skeleton goes.
- coverage: None needed: the skeleton no longer exists.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/web/tests/e2e/home.spec.ts` blob=ce4ef75e2dbb27dbafcdb7d4538e38b31a5d6523

- kind: narrowing
- reason: The title list loses "Resume cooking", and the "Coming soon" group must now hold exactly two regions.
- coverage: `packages/apps/commise/web/tests/e2e/homeSessions.spec.ts`.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/web/tests/e2e/mockupFidelity.spec.ts` blob=b8ab95b2df584ba7bc85587e173ec21841a15445

- kind: assertionEdit
- reason: Only the sentence of a caveat changes: two live widgets, two placeholders. No anchor goes.
- coverage: The same file.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/mobile/.maestro/home.yaml` blob=7c62e5df43af1e363da291a1abd2788b0400595e

- kind: narrowing
- reason: The line that looked for the "Resume cooking" placeholder goes.
- coverage: `packages/apps/commise/mobile/.maestro/home/resumeSessions.yaml`.
- reviewer: qse

TEST-CHANGE: `packages/tools/repoGuards/__tests__/nativeStylingBaseline.json` blob=8bd8d4f481d7ae399a1ee6807f6b1d0314cd847c

- kind: delete
- reason: The removed mobile skeleton loses its entry. No other number moves.
- coverage: The ratchet itself.
- reviewer: qse

TEST-CHANGE: `packages/tools/repoGuards/__tests__/themeColourReadsBaseline.json` blob=e461197ed34eeccba24fbeed129dae720c55f25f

- kind: delete
- reason: The removed mobile skeleton loses its entry. No other number moves.
- coverage: The ratchet itself.
- reviewer: qse
