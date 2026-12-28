# 0114: A read may be public, and it is opened and bounded at the network and in the service

- **Status:** Accepted
- **Date:** 2026-12-28
- **Relates to:** [ADR-0020](0020-cloudfront-edge-and-internal-alb-hostnames.md) (the production edge and what it lets
  through), [ADR-0011](0011-api-version-prefix.md) (the two spellings of a path).
- **Drivers:** a person with no account who reads a shared recipe must be able to see which public food databases its
  nutrition numbers come from. The list of those databases was behind sign-in, like every food route.

## Context

Every food route but the health probe needed a session, and the production edge verified the token before the service
saw the request. A person who reads a shared recipe has no session.

## Decision

1. **The data sources list is public.** `GET /api/v1/foods/sources` and its `/v1` alias need no session and read no
   token. The answer is the same for everybody, and its handler takes no parameter.
2. **In the service**, the two routes are one constant that names each path and its method. The auth middleware excludes
   exactly that list, and the integration harness reads the same constant. An entry without a method would open every
   method on a path that `:id` also matches.
3. **At the network**, `PUBLIC_READ_PATH_PATTERNS` lists the exact paths, per service. `EdgeStack` gives each a behavior
   with no verifier. How long an answer is kept stays where it is said for every path, in `EDGE_POLICY`: these two are in
   the shared cache, as nutrition and the catalog search are.
4. **The limit is in the service**, 300 requests a minute for each address, for signed-in callers and readers together.
   The address is the one our outermost proxy wrote, read by the same function as the auth shedder, and an IPv6 network
   counts as one. The answer carries no rate-limit header, because the network serves it to other callers.
5. **The service keeps the answer for one minute**, one entry, and callers that ask at the same moment share one read. A
   new query string or `Origin` misses the network's cache, so without this a flood would read the database once for
   each request.

A public read is a fourth kind of path at the network. It differs from the three exemptions of ADR-0020: it is not a
probe, a preflight or a service-principal route.

## Not chosen

- A second controller for the public route: the auth middleware is bound to each path of a controller, and `:id` matches
  `sources`, so an exclusion is needed either way.
- A limit at the network: the production edge has no rule engine for this service, and one that did would not count the
  requests that reach the service from elsewhere.

## Consequences

- The network lets every method through on these two paths, and the service refuses all of them but `GET`.
- Many addresses together can still make the service do a little work for each request, up to the limit of each. It costs
  the database one read a minute for each task.
- A wrong or empty list, or an old shape after a contract change, stays up to an hour for everybody. Rolling the service
  back does not clear it. An invalidation of the two paths at the network does.
- A new public read is a decision: it goes in both lists, and `edgeSharedCacheRoutes.test.ts` refuses one whose handler
  reads the caller.
