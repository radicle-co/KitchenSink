# Test change: a wait carries the number of its line (0007-U2b, D9)

TEST-CHANGE: `packages/shared/cooking/src/__tests__/jobShape.test.ts` blob=a6726ef7cf8888476568eec28bdf60eb59ac1b03

- kind: assertionEdit
- reason: D9 adds `lineIndex`, the number of the line, to each wait read from a line, so the whole-wait expects gain it.
- coverage: this file. Each old field is still asserted with the same value. The new D9 rows were red before the repair (commit 78c2a87b5).
- reviewer: qse

TEST-CHANGE: `packages/shared/cooking/src/__tests__/stepWaits.test.ts` blob=a536a58736e04f66c328bcf62a65f35a6421ed7d

- kind: assertionEdit
- reason: D9 adds `lineIndex`, the number of the line, to each wait read from a line, so the whole-wait expects gain it.
- coverage: this file. Each old field is still asserted with the same value. The new D9 rows were red before the repair (commit 78c2a87b5).
- reviewer: qse

TEST-CHANGE: `packages/shared/cooking/tests/jobShape.integration.test.ts` blob=2d7baa08375257c53d5086c20ef1bc6f8ab1b238

- kind: assertionEdit
- reason: D9 adds `lineIndex`, the number of the line, to each wait read from a line, so the whole-wait expects gain it.
- coverage: this file. Each old field is still asserted with the same value. The new D9 rows were red before the repair (commit 78c2a87b5).
- reviewer: qse
