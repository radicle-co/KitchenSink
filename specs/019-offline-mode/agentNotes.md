# 019 Offline Mode: rules that are easy to get wrong

These notes moved word for word from `CLAUDE.md` on 2026-11-13. Read them before you work on this feature.

**019 Offline Mode** — plan: [`specs/019-offline-mode/plan.md`](plan.md)

Turns offline mode on in full, and ADR-0069's three conditions are its exit gate. Three rules that are easy to get wrong:

- **The app opens offline through our own `held` state, on web AND mobile (OQ-1, owner ruling 2026-10-29: "Our held
  state on both").** It shows stored data while Clerk loads and hands back to Clerk; it is not sign-in logic. Clerk's
  experimental offline cache is not used. Only `authenticated` sends.
- **Drain at the moment the session becomes verified.** A record parked with a `401` before Clerk could mint a token
  had no further trigger, which is the likely cause of ADR-0069's stuck reconnect.
- **Web gets the full offline start too (owner, 2026-10-25).** A service-worker shell that caches no signed-in HTML,
  the outbox and drafts in IndexedDB, and one tab draining at a time through Web Locks, so two tabs never send a change
  twice.
