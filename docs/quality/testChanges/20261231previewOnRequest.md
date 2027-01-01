# Test change: a web preview is built only for a pull request that asks (#848)

TEST-CHANGE: `packages/tools/repoGuards/__tests__/ciVerdict.test.ts` blob=cf51253fcf422a501d04cac099c1dcca177f76e0

- kind: assertionEdit
- reason: the verdict now reads what `sandbox-status` answered, so an old row without it described a state that no longer exists.
- coverage: this file. Every old row keeps its expected status, with `branch=skip` as its input. New rows hold each preview job under each answer.
- reviewer: qse

TEST-CHANGE: `packages/tools/repoGuards/__tests__/previewAddressOnPush.test.ts` blob=f6ec0ae142e268d4604ede7d62480b88285b8a9b

- kind: assertionEdit
- reason: the address needs an asked preview. If nobody asked, the address is skipped and the deployed tiers still run.
- coverage: this file. The real condition of the tiers is evaluated row by row, and each rule has a case that breaks it.
- reviewer: qse
