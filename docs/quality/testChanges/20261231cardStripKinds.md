# Test change: CardStrip joins the components with mixed kinds (0006-U0)

TEST-CHANGE: `packages/tools/repoGuards/__tests__/patternRegister.test.ts` blob=c193f767947deb90162a109866abc2a5535a299e

- kind: loosen
- reason: the native `CardStrip` reads the window and the safe area and gives its cards the layout through providers, so it is `@componentKind orchestration`. The web leaf is CSS alone and stays `render`. The id joins `MIXED_KIND_IDS`, as `AccountEraseDialog` did.
- coverage: this file. Red when the catalogue and the list disagree.
- reviewer: qse
