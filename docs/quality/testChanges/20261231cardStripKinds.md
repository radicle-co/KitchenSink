# Test change: CardStrip and seven Home card parts have mixed kinds (0006-U0, 0006-U3)

TEST-CHANGE: `packages/tools/repoGuards/__tests__/patternRegister.test.ts` blob=c5d4051ae5ac092e67770e4961c8ec29ff3a114a

- kind: loosen
- reason: the native `CardStrip` reads the window and the safe area and gives its cards the layout through providers, so it is `@componentKind orchestration`. The web leaf is CSS alone and stays `render`. The id joins `MIXED_KIND_IDS`, as `AccountEraseDialog` did. In 0006-U3 seven parts of the Home card join it (`ResumeCardGone`, `ResumeCardName`,
  `ResumeCardPressablePhoto`, `ResumeCardTimer`, `ResumeContinue`, `ResumeEnd`, `ResumeTimerWords`): one platform puts elements inside a
  component of ours and is orchestration; the other does not and is render. `LAYER_UNSTATED_CENSUS` falls from 176 to
  175, because one undeclared leaf left the tree and the count only falls.
- coverage: this file. Red when the catalogue and the list disagree.
- reviewer: qse
