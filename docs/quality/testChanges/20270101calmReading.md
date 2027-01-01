# Test change: a fault reading needs a planted wrong order

TEST-CHANGE: `packages/clients/bedrock/scripts/bakeOff/__tests__/readingCommands.test.ts` blob=bdcaf4af63a1b1205f7962e289a540a4eaa721b5

- kind: assertionEdit
- reason: a fault reading now refuses a plants file without one of the kind "wrong order", so the shared plants have a third entry and each pack of them holds one result more. Each fault line of a second reading now ends with its words.
- coverage: this file, stricter than before. A new row packs without that plant and expects the refusal.
- reviewer: qse
