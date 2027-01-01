# Shared layout test helpers and the cooking seed (0019-P6)

TEST-CHANGE: `packages/apps/commise/mobile/.maestro/cooking/cookingModeFlow.yaml` blob=1a08f2d813d58ff6b814ce2f22000ace1073415e

- kind: assertionEdit
- reason: step 1 of the seeded cooking recipe now says and stores a one-minute time, so the second line the flow reads by its whole words is longer. The assertion still reads the whole line.
- coverage: `packages/tools/repoGuards/__tests__/maestroCookingSeedLines.test.ts` splits the seeded step with the real splitter and requires the flow to match each line. It was red on the old flow text. The flow itself runs on a phone in the next cooking phone run.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/ui/src/snackbar/__tests__/UndoSnackbarLayout.native.test.tsx` blob=bf13e0d55c20a32a9e94ae5a69a7620fd137af59

- kind: assertionEdit
- reason: the layout helper now reads each text's face, size and leading from the rendered tree. So the render takes the text scale, and the call no longer passes the words, the scale or the action slot. No case, title or expected value changed.
- coverage: the same six cases, and `packages/apps/commise/ui/src/testing/__tests__/yogaPageLayout.native.test.tsx`. With the text scale left out of the render, the case about the label role is red. With only the message measured unscaled, the six cases stay green and the scale-2 case of the page test is red.
- reviewer: qse
