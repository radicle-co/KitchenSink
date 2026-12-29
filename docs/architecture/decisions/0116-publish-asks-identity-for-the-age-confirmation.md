# 0116: Publish asks identity whether the cook confirmed the age limit

- **Status:** Accepted
- **Date:** 2026-12-29
- **Related:** ADR-0059 (a user's settings), ADR-0081 (suspension travels in the signed token), ADR-0102 (public versions)

## Context

A cook confirms once that they are 16 or over, before the first Publish. Identity keeps the record, because the confirmation belongs to the account. Recipe-service must know the answer when the cook publishes. The first design copied it into the cook's Clerk token. Identity would need a Clerk secret for that, and it has none on purpose: it is reachable from the internet. A token also carries the old answer until it is renewed.

## Decision

1. Recipe-service asks identity at Publish, over `GET /api/v1/users/me/age-assurance`, with the cook's own token. So it can ask only about the cook who is calling.
2. It asks once for each Publish, before the save's transaction, with no lock held. A repeated Publish of a finished job gets its answer without asking.
3. Identity answers the floor on record or none. Recipe-service decides what the floor allows.
4. "Not confirmed" and "could not ask" are two answers. The first shows the question. The second stops Publish with a retryable `503`. The gate never opens on a fault.
5. No service keeps a copy of the answer.

Built with this record: identity's table and its two routes. The call from recipe-service, its setting and the question come with Publish.

## The record

One row for each account. Both routes decide on the account's status in the database, not on the token. The write reads the user row `FOR SHARE` in its own transaction, so an erasure and a confirmation cannot pass each other. An erasure deletes the record. A closure and a settings reset keep it. The body is strict: an unknown field is a `400`. The first record stays. The change that first writes a lower floor or another basis also builds how a record is raised.

## Consequences

- It will be the first call from recipe-service to identity. While identity is down, nobody will be able to publish. Reading, editing and private saves do not need it.
- ADR-0081 chose the token for suspension because that check runs on every request, and that choice was made for suspension. This one runs on Publish, and later on the editor's two routes that make a recipe public.
- Identity's address becomes a required setting of recipe-service. Identity and its account-deletion handlers are live before recipe-service asks.
- The token field that carried the first design is removed in the change that follows.

## Alternatives

- The mark in the Clerk token, set by identity, by a queue or by a small function: a second holder of the Clerk secret, or an answer that is not there when the cook presses Publish again.
- A service key that can ask about any cook: more power than the question needs.
- A signed receipt that the client carries: a signing key in a public service, with expiry and replay rules.

## What would change it

A Publish without a cook's token, or a page that many people read and that needs the answer.
