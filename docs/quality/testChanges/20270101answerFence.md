# Test change: one code fence around the step writer's answer is taken off, and two models leave the model test

TEST-CHANGE: `packages/shared/recipe-core/src/stepWriting/__tests__/stepAnswer.test.ts` blob=c06b3bf313d1376a65a4478b4dfcf41c64614ace

- kind: assertionEdit
- reason: the rule is turned round: one code fence around the whole answer is taken off before it is read. The row "a code fence around the answer" no longer expects a refusal. The same answer is now read.
- coverage: this file. Prose before or after the fence, half a fence, two fences and a direction control beside the fence are still refused, each with its row.
- reviewer: qse

TEST-CHANGE: `packages/clients/bedrock/scripts/bakeOff/__tests__/candidates.test.ts` blob=516ba9aee5c6bcbbb5c96c50fe07cc07f6afe400

- kind: assertionEdit
- reason: the two Llama models are no longer candidates, so the list holds four, and the row on the cache price reads another model without a listed cache price.
- coverage: this file. All three cache price fields are still compared, and a new row fails when a Llama model is listed again.
- reviewer: qse
