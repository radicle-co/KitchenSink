# 003A Signed-out Reading: rules that are easy to get wrong

These notes moved from `CLAUDE.md` on 2026-11-13. The cache and token rules changed on 2026-11-26 to follow the owner
rulings of 2026-11-20 and 2026-11-21. Read them before you work on this feature.

**003A Signed-out Reading**. Plan: [`specs/003A-signed-out-reading/plan.md`](plan.md)

The first delivery slice of 021: one public recipe, read signed out, on web and native. Planned, not built. Three rules
that are easy to get wrong:

- **It ships dark on purpose.** Every input of the open-to-web rule is a required reading, and the ones 016 and 020
  own read `unknown`, which is closed. Do not "light" it with a switch or a test-only door. The owner ruled on 2026-11-09
  that it stays dark until 016 and 020 ship.
  It also stays dark until #664 is built (typed lines read numbers in the device's region) and its acceptance examples
  hold, and the CDN cost of region addresses is priced and accepted.
  It also stays dark until the closure plan's U3b erasure worker ships. Nothing else sets `recipes.author_erased`, so
  until then an erased cook's recipe would show under a pseudonym and not as "a former member".
- **The web page is the only cache, and the CDN holds it.** The server renders the page with no ISR, and
  `Vercel-CDN-Cache-Control` caches it at the CDN (owner 2026-11-20, plan D1). The API is always `no-store`. Do not
  turn on `cacheComponents` for it: its default `expire` is a year.
- **A public read holds no catalog root** (an exception to ADR-0040, for the ADR of T002): do not give its food controller the hold. The food call uses a recipe-signed
  token with one audience, food's, on `/api/v1/internal/*`, never a credential on the web tier. A public read makes no
  identity call.
