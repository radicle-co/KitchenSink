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

TEST-CHANGE: `packages/infra/global/__tests__/remoteSearchSigningKeyProvisioner.test.ts` blob=7de1342a00e1931e7ad577e4e6ca134f7e9450ff

- kind: fixtureEdit
- reason: the provisioning step takes the kind of key as a parameter, so each call names the RSA kind. The step moved to its own folder, so its import path changes.
- coverage: this file. No input and no assertion changes. The logical ids of that stack are held by `packages/infra/global/__tests__/RemoteSearchSharedStack.test.ts`.
- reviewer: qse

TEST-CHANGE: `packages/infra/global/tests/signingKeyProvisioners.integration.test.ts` blob=1bd402f8069c2fe47617b45a7dc02d041cb03ad9

- kind: assertionEdit
- reason: renamed from `remoteSearchSigningKey.integration.test.ts`. The same rows now run for both kinds of signing key, and what differs for each kind stands in one table.
- coverage: this file. Each assertion on the RSA key stays, and the published half must now also be a public key. Red when the private part is published, when the stored value is logged, and when one handler uses the other kind.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/__tests__/integration/publicVersion/answersOfToday.integration.test.ts` blob=eba23031e90eb6ee2de92c3661d22f2d4cfd730a

- kind: assertionEdit
- reason: a bulk create names its channel, so the expected call has `bulk` as its third argument.
- coverage: this file, stricter than before.
- reviewer: qse
