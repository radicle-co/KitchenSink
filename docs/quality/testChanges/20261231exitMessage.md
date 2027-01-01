# Test change: one sentence on leaving cooking mode, for web and phones

TEST-CHANGE: `packages/apps/commise/features/cooking/src/timer/__tests__/exitMessage.test.ts` blob=6d2bf011948223759ce05d1063c9a96f5c7560a3

- kind: delete
- reason: web and phones now share one sentence, so the `running` input is gone. The row "takes the template of the platform it is given" tested that input. The other running rows follow the renamed key. The first one types the whole sentence.
- coverage: this file and the two `CookingScreen` test files. A timer without a name is still called by its step in "names an unnamed timer by its step". The first row was red on the old web sentence.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/timer/__tests__/useExitMessageWays.test.tsx` blob=0970d411ba1bdcff87ceb5c326367ad3a9aa34f1

- kind: assertionEdit
- reason: the expected text follows the renamed key, and the hook no longer takes the sentence as an argument.
- coverage: this file, with every row kept.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/CookingScreen.test.tsx` blob=8b9b6914dbb2d565d0ff4b2f366d7893f36d24ab

- kind: assertionEdit
- reason: the web screen now says that the timer rings only in cooking mode.
- coverage: this file, which types the whole sentence. Three rows were red on the old web sentence.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/CookingScreen.native.test.tsx` blob=281ecfc1252a92d5186e8c39e135780d0c8a7833

- kind: assertionEdit
- reason: the phone screen now says that the timer rings only in cooking mode.
- coverage: this file, which types the whole sentence. Four rows were red on the old phone sentence.
- reviewer: qse
