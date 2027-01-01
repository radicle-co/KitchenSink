# Contract: Recipe-signed Service Tokens for Public Reads

**Feature**: [spec.md](../spec.md) | FR-009 | research R2

⚠️ One-way door: the issuer and audience strings, the algorithm, and the key material. A token minted with one value
and verified against another fails every public read.

recipe-service signs one kind of short-lived token for one audience, food's internal routes. The token names no user and no recipe. The shape follows the erasure token
(`recipe-core/src/serviceErasureToken.ts`). It is asymmetric and is verified with no network call. The verifier pins
the issuer, audience, algorithm and subject.

## Token

| Part      | Value                                                                               |
| --------- | ----------------------------------------------------------------------------------- |
| Header    | `{ alg: 'EdDSA', kid }`. `kid` names the key, so a verifier can trust more than one |
| `iss`     | `urn:commise:recipe-service:public-reader`                                          |
| `aud`     | `urn:commise:food-service:public-read`                                              |
| `sub`     | `svc_public-reader`                                                                 |
| `exp`     | `iat + 60`. The verifier also limits the age from `iat`: see Time                   |
| Algorithm | Ed25519. The verifier pins it, so `alg: none` and an `HS256` swap are refused       |

**Where the constants live.** The issuer and audience live in `@kitchensink/recipe-core` (`publicReaderToken.ts`), which food already imports for the erasure token. An integration test signs with the real signer and verifies with food's real verifier.

**Time.** The signer makes one token for each call to food, with `iat` set to now, and keeps none. The verifier calls
`jwtVerify` of `jose` with `algorithms: ['EdDSA']`, `issuer`, `audience`, `subject`, `requiredClaims: ['exp']`,
`maxTokenAge: 120` and `clockTolerance: 5`. So the signer's own token is refused from 65 seconds after `iat`. Whatever
`exp` says, a token is refused from 126 seconds after `iat`, and one whose `iat` is 6 seconds or more ahead is refused.
Every failure answers the same `401`, with no reason in it.

## Keys

1. **`kid` is the RFC 7638 thumbprint** of the key (`calculateJwkThumbprint` of `jose`), so two keys never share one. A
   generation number (1, 2, 3) names a key only in the constants and logical ids of the stack.
2. **The private key is one JWK** (`kty`, `crv`, `x`, `d`, `alg: "EdDSA"`, `kid`) in one Secrets Manager secret for each
   generation. The signer reads the key and its `kid` from the same value. recipe-service gets it as an ECS secret,
   named by the bare ARN.
3. **The public keys are one JWK Set** in one SSM parameter: every trusted generation, with `kty`, `crv`, `x`, `kid`,
   `alg: "EdDSA"` and `use: "sig"`. Food reads it at deploy and parses it with a strict schema: at least one key, each
   `kid` once, and no `d`. It gives the set to `createLocalJWKSet` of `jose`. The verifier itself refuses a header with
   no `kid`, because `jose` accepts one when the set holds one key.
4. **`PublicReaderKeyStack` in `infra/global`, one for each base stage,** has two constants: `TRUSTED_GENERATIONS` (the
   set) and `SIGNING_GENERATION` (the pointer). Synth refuses a pointer that is not in the set. A second SSM parameter
   holds the ARN of the pointer's secret, and depends explicitly on the custom resource that writes that key. The JWK
   Set is built from the provisioner's answers, so it follows them by itself.
5. **A provisioner Lambda makes the key inside AWS.** It is not attached to the VPC, and its role reads and writes only
   its own secrets. It is the step of the remote-search key with a second kind of key, not a copy. Create writes only
   over a secret that holds no key. A value that is not a JSON object, such as the random one that CloudFormation puts
   in a new secret, is no key: Create writes over it, and Update refuses it. Update keeps the key, and refuses a secret
   that lost it. Delete touches nothing, and the secrets are retained. A stored value that is a JSON object and not a
   usable key is refused, never replaced. Nothing may change how the stack generates the first value of a secret,
   because CloudFormation then writes a new value over the stored key.
6. **No private key in an answer, a log or an error.** The provisioner builds its answer from the named public members,
   because the CDK provider framework logs the whole answer. It and the boot of recipe-service replace each parse error
   with a fixed message, and never keep the first error as its `cause`: they catch it without a name, because such an
   error can quote a part of the key.
7. **The execution role of recipe-service** may read each secret whose tag names this key and its own base stage. An old
   task that starts again during a rotation then still finds its key. No other service's role reads them.
8. **A wrong or malformed key never stops a service.** Food whose key set is missing, empty, not JSON, holds a `d` or
   names one `kid` twice still starts, refuses every token and logs one error at boot, without the value. recipe-service
   with no usable key still starts and makes no call to food, and the page shows no food names. A secret that ECS cannot
   read does stop a task before our code runs, which is why point 7 and rotation step 5 exist.

## Rotation, also after a leak

1. In one change, add the new generation, move the pointer to it, and take the old one out of the set. Merge.
2. Deploy global, then food, then recipe. A merge that changes only `infra/global` deploys neither service, so somebody
   dispatches `prod-deploy.yml`, which has that order. At `sandbox`, start it first, because a deploy to a stopped
   sandbox is skipped. Then force a deploy of both services in each open preview.
3. Make sure that one open recipe shows its food names. Read the answer of the public API, which is never cached, or
   wait 300 seconds and then look at the page. While no recipe is open, compare instead: the key set of each running
   food task has the new `kid`, and each running recipe-service task names the new secret. The rotation is not finished
   before this step.
4. The old key is dead when no food service has the old `kid` in the key set of its current task definition or of a
   running task. A service scaled to zero counts, and so does a rolled-back one. Read the key set in the environment of
   each of those task definitions. After a leak, make sure of this by hand before you close the incident.
5. A week later, delete the old secret by hand. First make sure that no recipe-service deployment at this base stage,
   previews included, has a task definition that names it. Without this check, such tasks can never start again.

From food's deploy until recipe's deploy, and for up to 300 seconds more in the CDN, a public page shows the recipe with
each line's own words, without matched food names and without nutrition. It says for how many ingredients nutrition is
missing. The recipe itself stays. If recipe's deploy fails or is rolled back, this lasts until a later deploy succeeds.

No deploy script guards the order, because this is all that a mistake costs and one more deploy repairs it. Nothing
reports such a mistake by itself, so step 3 is part of every rotation. If a signed-in read ever uses this token, a check
in the deploy is needed first. After a rotation, never go back by an old task definition: add another new key.

The first deploy ever has the same order: global, then food, then recipe.

## Food: public-reader routes

Two internal routes. Each answers the existing request and response schemas of its public twin, so recipe's food
gateways parse them unchanged.

| Route                                       | Twin                               |
| ------------------------------------------- | ---------------------------------- |
| `POST /api/v1/internal/foods/refs/resolve`  | `POST /api/v1/foods/refs/resolve`  |
| `GET /api/v1/internal/foods/nutrition?ids=` | `GET /api/v1/foods/nutrition?ids=` |

- Both sit under `/api/v1/internal/*`, which the production edge already passes through (ADR-0020 trap 3).
- Both answer `Cache-Control: private, no-store`. No `/v1` alias.
- The controller carries `PublicReaderGuard` and is not covered by `FoodAuthGuard`. The `internalRouteGuards` guard
  fails the build for an internal controller with no token guard.
- The requester is `svc_public-reader`. Food's existing authorship gate already answers a private food as `absent` to a
  requester that is not its author.
- A public read holds no root. This is an exception to ADR-0040, which lists `POST /refs/resolve` among the routes
  that hold; the ADR of T002 records it. The controller of these routes has no hold to call. That is safe because any real cook who bound a root already holds
  it through their own signed-in answers.
- `@kitchensink/food-service-client` takes `apiPrefix: '/api/v1/foods' | '/api/v1/internal/foods'`. Today its paths
  are fixed in the code.
