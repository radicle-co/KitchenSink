# Test change: a fault reading needs a planted wrong order

TEST-CHANGE: `packages/clients/bedrock/scripts/bakeOff/__tests__/readingCommands.test.ts` blob=4878cf37ff979d89825836711129e4465037e926

- kind: assertionEdit
- reason: a fault reading now refuses a plants file without one of the kind "wrong order", so the shared plants have a third entry and each pack of them holds one result more. Each fault line of a second reading now ends with its words.
- coverage: this file, stricter than before. A new row packs without that plant and expects the refusal.
- reviewer: qse
