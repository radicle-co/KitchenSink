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

TEST-CHANGE: `packages/services/recipe-service/src/import/__tests__/importAdvance.service.test.ts` blob=20bfc621be84ca89c674600efcbf052ab4a9081b

- kind: assertionEdit
- reason: the logger now gets the error itself.
- coverage: the renderer rows of the shared package. Red when the call passes another value.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/src/recipes/__tests__/matchProposal.service.test.ts` blob=facfc9e6c5b5f0e8583b09c8484721c23c69efae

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

TEST-CHANGE: `packages/services/recipe-service/src/photos/__tests__/photos.service.test.ts` blob=0269dc03c8f99ce109bd4b3cc07cf83e6092a4de

- kind: assertionEdit
- reason: the line of a failed statement names the statement, not the message of its cause.
- coverage: this row. Red when the line holds the name of the stored object.
- reviewer: qse
