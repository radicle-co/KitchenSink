# Test change: the shared logger owns how a failed database statement is written

TEST-CHANGE: `packages/shared/service-logging/src/__tests__/logAttributes.test.ts` blob=eb128b957cd3c381c50d1bdce5cd77a29baf519c

- kind: assertionEdit
- reason: the cause-chain rows use a cause with a code and no severity, because a database refusal is now written without its message.
- coverage: this file and `reportableError.test.ts`, which pins the refusal. Red when the cause is dropped.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/src/database/__tests__/postgresError.test.ts` blob=e1186d87976e3383f8798f65db8bcb71c5e8a508

- kind: assertionRemoval
- reason: the rows of the report rule moved with it to `packages/shared/service-logging/src/__tests__/reportableError.test.ts`.
- coverage: the moved rows, and one row here with the real ORM and driver classes. Red when the logger skips the rule.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/src/common/filters/__tests__/apiException.filter.test.ts` blob=bf42941784e5d80b6b628d821e40c5177a53103c

- kind: assertionEdit
- reason: the logger now gets the error itself.
- coverage: this row, and the renderer rows of the shared package. Red when the tracker gets the raw error.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/src/import/__tests__/importAdvance.service.test.ts` blob=05eaadc683a123848c539a1ab8df34b6a1784c4d

- kind: assertionEdit
- reason: the logger now gets the error itself.
- coverage: the renderer rows of the shared package. Red when the call passes another value.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/src/recipes/__tests__/matchProposal.service.test.ts` blob=297cf8dcce388adeb2ddcb9ae9042c0742fffe6f

- kind: assertionEdit
- reason: the logger now gets the error itself.
- coverage: the renderer rows of the shared package. Red when the call passes another value.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/src/recipes/__tests__/parseJobCopyForward.service.test.ts` blob=1b5f681afc0634e0056062bc4ce431960c336230

- kind: assertionEdit
- reason: the logger now gets the error itself.
- coverage: the renderer rows of the shared package. Red when the call passes another value.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/src/recipes/__tests__/parseJobMatchView.test.ts` blob=d435988521341818a159831c1521d5ddc6fa8d6c

- kind: assertionEdit
- reason: the logger now gets the error itself, not the text of its stack.
- coverage: this file. Red when another value is passed.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/src/photos/__tests__/photos.service.test.ts` blob=67f401a1f9162abe8cdb99023820398955249239

- kind: assertionEdit
- reason: the line of a failed statement names the statement, not the message of its cause.
- coverage: this row. Red when the line holds the name of the stored object.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/__tests__/integration/publicVersion/answersOfToday.integration.test.ts` blob=eba23031e90eb6ee2de92c3661d22f2d4cfd730a

- kind: assertionEdit
- reason: a bulk create names its channel, so the expected call has `bulk` as its third argument.
- coverage: this file, stricter than before.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/__tests__/integration/common/apiExceptionFilter.integration.test.ts` blob=afd465d6c2dc741dd6af04b80e9fb3ea56e89d5b

- kind: assertionEdit
- reason: the shared logger now writes a failed statement without its values, so these rows read the written line and not what the filter hands over; the error double carries a severity, as PostgreSQL sends it.
- coverage: this file, with the same expectations. Red when the logger skips the rule.
- reviewer: qse
