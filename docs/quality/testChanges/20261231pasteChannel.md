# Test change: a create of an import names its channel

TEST-CHANGE: `packages/services/recipe-service/src/import/__tests__/importService.test.ts` blob=aaadb36c2d2ee710b01df65265a2608bafe7c309

- kind: assertionEdit
- reason: a create now always names the channel of its items, so the expected call carries `bulk` as a third argument.
- coverage: this file, stricter than before. The row for a later request keeps its two exact arguments.
- reviewer: qse

TEST-CHANGE: `packages/shared/clerk-verify/src/__tests__/roles.test.ts` blob=41d9783f231d32b06ba1cd9393bf315ad41b1065

- kind: assertionEdit
- reason: admin and superuser hold every checked scope, and the paste scope is one now, so the exact list carries it.
- coverage: this file, stricter than before.
- reviewer: qse

TEST-CHANGE: `packages/shared/clerk-verify/src/__tests__/clerkVerify.test.ts` blob=b6067eb0f1c0f23dc38e2adce01b08aaf5faa9d5

- kind: assertionEdit
- reason: admin and superuser hold every checked scope, and the paste scope is one now, so the exact list carries it.
- coverage: this file, stricter than before.
- reviewer: qse

TEST-CHANGE: `packages/shared/clerk-verify/tests/roles.integration.test.ts` blob=60eb999d007cae9d44ea4dcb212a2d06845bebf0

- kind: assertionEdit
- reason: admin and superuser hold every checked scope, and the paste scope is one now, so the exact list carries it.
- coverage: this file, stricter than before.
- reviewer: qse

TEST-CHANGE: `packages/tools/repoGuards/__tests__/roleScopesCoverage.test.ts` blob=afee15e38de9e77be0920daffb1da1d67f94e95b

- kind: assertionEdit
- reason: the paste scope is declared in recipe-core, which the guard did not read.
- coverage: this file, stricter than before.
- reviewer: qse
