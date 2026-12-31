# Test change: a key stack for the public reader joins two exact lists

TEST-CHANGE: `packages/infra/global/__tests__/cdkNagTemplateParity.test.ts` blob=d46b165b1b41fda4a40a663d43eeb8b69636bebb

- kind: assertionEdit
- reason: the exact list of the production stacks has one entry more, the stack of the public-reader key.
- coverage: this file. The list stays exact. Red without the entry.
- reviewer: qse

TEST-CHANGE: `packages/tools/repoGuards/__tests__/deployGate.test.ts` blob=2b5bab7e7275f8a3fcfc7d22a765785df85a59a3

- kind: assertionEdit
- reason: the exact list of the sandbox stacks has the same entry more.
- coverage: this file. The list stays exact. Red without the entry.
- reviewer: qse

TEST-CHANGE: `packages/infra/global/__tests__/remoteSearchSigningKeyProvisioner.test.ts` blob=65ac6bfb7dca0c91288fa28279b5aabb041a3ad4

- kind: fixtureEdit
- reason: the provisioning step takes the kind of key as a parameter, so each call names the RSA kind.
- coverage: this file. No input and no assertion changes. The logical ids of that stack are held by `packages/infra/global/__tests__/RemoteSearchSharedStack.test.ts`.
- reviewer: qse
