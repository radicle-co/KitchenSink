# Test change: a fault reading needs a planted wrong order

TEST-CHANGE: `packages/clients/bedrock/scripts/bakeOff/__tests__/readingCommands.test.ts` blob=4f44209c6f84967d1028436370420c1da15adc08

- kind: assertionEdit
- reason: a fault reading now refuses a plants file without one of the kind "wrong order", so the shared plants have a third entry and each pack of them holds one result more.
- coverage: this file, stricter than before. A new row packs without that plant and expects the refusal.
- reviewer: qse
