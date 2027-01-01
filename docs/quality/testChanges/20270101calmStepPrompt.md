# Test change: the pin of the step writer's prompt

TEST-CHANGE: `packages/shared/recipe-core/src/stepWriting/__tests__/stepPrompt.test.ts` blob=e32df5a34b97c615f42df263b154f5c92cf0aebf

- kind: assertionEdit
- reason: the system prompt has new words for the order of the steps and shows "covers" before "text", so its length and digest are new. Both were computed from the words before the code changed, not copied from a failing run.
- coverage: this file, stricter than before. A new row reads the example answer out of the prompt.
- reviewer: qse
