# Test change: a production run counts from the last green deploy

TEST-CHANGE: `packages/tools/repoGuards/__tests__/zizmorGateFilters.test.ts` blob=48062af078966ab9ac7d75e428ba15c599e13506

- kind: assertionEdit
- reason: the production workflow no longer keeps its checkout's git credential, so its declared exception is gone. The placement row takes the sandbox identity workflow's exception.
- coverage: this file. The row still counts exactly one exception on a step's name line.
- reviewer: qse

TEST-CHANGE: `packages/tools/repoGuards/__tests__/prodDeployReachability.test.ts` blob=f4e44becc810f2fe8f7c8bd667b5015ba3881274

- kind: assertionEdit
- reason: the runner of the real flags step moved to `prodDeployFlags.ts`, which a second suite imports. Its two expects are thrown errors there.
- coverage: the same failures still fail every test that runs the step.
- reviewer: qse
