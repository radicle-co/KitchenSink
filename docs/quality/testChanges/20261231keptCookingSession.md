# Test changes: the kept record replaces the per screen cooking session (0003-T2a)

TEST-CHANGE: `packages/shared/cooking/src/__tests__/session.test.ts` blob=absent

- kind: delete
- reason: the old session state machine is deleted; the kept record replaces it.
- coverage: `packages/apps/commise/features/cooking/tests/__integration__/useCookingSession.integration.test.tsx` (opens on step 1; forward and back; Done only after Next on the last step; a one step recipe; Cook it again; no steps) and `packages/apps/commise/features/recipes/src/session/kept/__tests__/keptCommands.test.ts` (`startSession`, `advanceStep` and `setStep` rows).
- reviewer: qse

TEST-CHANGE: `packages/shared/cooking/src/__tests__/sessionDone.test.ts` blob=absent

- kind: delete
- reason: Done is no longer worked out from the marks; the function it tested is deleted.
- coverage: `packages/apps/commise/features/cooking/tests/__integration__/useCookingSession.integration.test.tsx`: the Done rows, including last step, Back, Next is not complete.
- reviewer: qse

TEST-CHANGE: `packages/shared/cooking/src/__tests__/lineTicks.test.ts` blob=6d22e68e03e79722658857bbb03f101a25dccf31

- kind: delete
- reason: the rows about what `tickLine` and `untickLine` refuse or copy went with those functions. The reading rules stay, with ticks written as literals.
- coverage: this file (focus, skipped and counted ticks, the property over any set of ticks), `packages/apps/commise/features/recipes/src/session/kept/__tests__/keptCommands.test.ts` (tickLine ticks and unticks one line) and `packages/apps/commise/features/cooking/tests/__integration__/useCookingSession.integration.test.tsx` (no tick for a line its step has not got).
- reviewer: qse

TEST-CHANGE: `packages/shared/cooking/src/__tests__/stepDigest.test.ts` blob=3b0472cab35cbe84bdb1dce3c1df39bbbf2a744a

- kind: assertionEdit
- reason: two steps with the same words now keep the saved index when it is one of them.
- coverage: this file: a saved index that is not a twin still drops, and index 1 and index 2 each give themselves.
- reviewer: qse

TEST-CHANGE: `packages/shared/cooking/src/__tests__/stepIndexPolicy.test.ts` blob=e659608ecb575afd7de54b26c799128c7c5fe3e4

- kind: delete
- reason: only the table rows of deleted functions went.
- coverage: this file keeps `stepAt`, `stepPlace`, `focusLineIndex` and `allLinesTicked`.
- reviewer: qse

TEST-CHANGE: `packages/shared/cooking/tests/stepWalk.integration.test.ts` blob=4d874f53179505eaec75656a2cfb88a8c3001117

- kind: delete
- reason: the walk no longer drives the deleted session, and the case that Back keeps the ticks moved.
- coverage: this file walks every 1919 recipe for place, text and focus line; `packages/apps/commise/features/cooking/tests/__integration__/useCookingSession.integration.test.tsx` holds Back keeps the ticks.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/timer/__tests__/timerStep.test.ts` blob=6f5402217fe4612371c899cd39b1ea072a78300d

- kind: assertionEdit
- reason: a timer whose step has a twin keeps its place and now gets that step's lines, because the step did not move.
- coverage: this file, with a second case that is still a guess and gets no lines.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/allSteps.test.ts` blob=08f8fa85e9c11971e93e5624df3317f13b10cc2e

- kind: assertionEdit
- reason: the ticks are written as literals; no expectation changed.
- coverage: this file, with every row kept.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/tests/__integration__/useCookingSession.integration.test.tsx` blob=423d91cd6858e99ea658999a8480cd3c0d66afd5

- kind: assertionEdit
- reason: the hook reads the kept record, so results arrive later. A tick queued before Next now stays on the step it was drawn on; Back on Done keeps Done; `idle` is now `cooking`.
- coverage: this file. Planted defects shown red: the prune dispatch deleted, `loading` always false, and a tick that takes its step from the record at write time.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/recipes/src/session/kept/__tests__/keptTimerCommands.test.ts` blob=0931be3b9ea1826c3fbafa2da990ae2f8aff774e

- kind: assertionEdit
- reason: a timer action of the cook now counts as a touch of that recipe's session (S4a R5).
- coverage: this file: the six cook actions stamp one entry and no other; ring, settleAway and rematch stamp none.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/web/tests/components/cooking/CookingRoute.test.tsx` blob=d8f9fc9bfcd4967748c234b84b5e29b82f6879e1

- kind: assertionEdit
- reason: the server cannot know the kept step, so it ships the loading frame. The cook switch is now proved from Done.
- coverage: this file. Planted defect shown red: `viewerId` out of the screen key.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/mobile/tests/screens/CookingModeScreen.native.test.tsx` blob=f7be5ebfad35c19b0a336bf5e912ad162a3f420b

- kind: assertionEdit
- reason: the cook switch is now proved from Done, because the kept store alone brings step 1.
- coverage: this file. Planted defect shown red: `viewerId` out of the screen key.
- reviewer: qse
