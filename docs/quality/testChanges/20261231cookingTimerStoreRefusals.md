# Test change: a start takes only its own offer's Undo, and several timers get one sentence

TEST-CHANGE: `packages/apps/commise/features/cooking/src/timer/__tests__/timerStoreKept.test.ts` blob=6add86591bc7b7597baf3982bfd0c22a694effea

- kind: assertionEdit
- reason: the store no longer drops every Undo at a start, so the held timer and the refused start are the same offer. The drop-all case became "a start takes only the Undo of its own offer, and keeps the others". New rows cover the refusal listener, and a refused start beside a due timer.
- coverage: this file, with every other row kept.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/timer/__tests__/exitMessage.test.ts` blob=2829492ab5066e5c5812afd822d1f414e4f29d0d

- kind: delete
- reason: one running and one paused timer now give the counts, so "prefers the running timer over a paused one" has no rule left. The input gains a locale.
- coverage: rows [1, 1], [1, 2] and [2, 1] of the count table in this file, with typed sentences.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/timer/__tests__/timerStore.test.ts` blob=d637996e21b60d3cd6b7959ea620ae592f2cc3fa

- kind: assertionEdit
- reason: one row added for the refusal listener.
- coverage: this file, with every old row kept.
- reviewer: qse
