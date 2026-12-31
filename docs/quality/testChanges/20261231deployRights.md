# Test change: two policy guards take the new grants of the deploy role

TEST-CHANGE: `packages/infra/bootstrap/__tests__/executionPolicyScoping.test.ts` blob=a03113093903f398e1fb7c4f4c3fbbe9f342040d

- kind: specialCase
- reason: one new create statement is classified. The row against stale entries reads both stage tiers, because that statement is in production only.
- coverage: this file. Red with a made-up entry.
- reviewer: qse

TEST-CHANGE: `packages/infra/bootstrap/__tests__/tierNames.test.ts` blob=6ef9cd0551faeea7304053fa4d0c0dcd97a650c5

- kind: loosen
- reason: in the new service's one name, the star stands for an id.
- coverage: `packages/infra/bootstrap/__tests__/executionPolicyScoping.test.ts`, the rows of the firewall list. Red with a star in the name and with a wider action.
- reviewer: qse
