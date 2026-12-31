# Test changes: 0019-P2, the fading scroller (2026-12-31)

TEST-CHANGE: `packages/tools/repoGuards/__tests__/patternRegister.test.ts` blob=1b88918bd7de828c92a615989695579d3b90d477

- kind: specialCase
- reason: `MIXED_KIND_IDS` gains `designSystem/fadingScroller/ScrollerArea`. Its web leaf only paints (render); its native leaf
  also measures itself and reports to the scroller in an effect (orchestration).
- coverage: `patternRegister.test.ts`, "records exactly the components whose declared leaves mix render and orchestration".
  It failed before the line was added, naming that id. It still fails for any id too many or too few.
- reviewer: qse
