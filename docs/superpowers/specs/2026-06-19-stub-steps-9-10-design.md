# Design — Stubbed Steps 9–10 (move Saved Items → Bag)

**Date:** 2026-06-19
**Status:** SUPERSEDED 2026-06-20 — historical record only.

> **Superseded.** This design built a *document-level emulation stub*
> (`asos-saved-to-bag-stubbed.cy.ts` + `fixtures/saved-list.html`) that intercepted
> the SSR `/saved-lists/` document and served a hand-built page. It worked, but on
> 2026-06-20 it was replaced by a more faithful approach: run the **live guest
> save** so ASOS's *real* saved page renders, then stub **only** the WAF-blocked bag
> write (`POST .../products/save`) and let ASOS's own JS drive the move — the same
> philosophy as the bag stub, against ASOS's genuine markup (no emulated page). The
> emulation spec, its fixture, and the live `it.skip` were deleted; the new spec is
> `cypress/e2e/asos-saved-to-bag-live.cy.ts`. See CLAUDE.md "Stub architecture
> (steps 9–15)" and §2.3 of `docs/TEST-DOCUMENTATION.md` for the current design.
> The text below is kept only as a record of the original (now-retired) approach.

## Problem

Steps 9–10 of the ASOS journey (move the 4 saved wishlist items into the bag,
then confirm the saved list is empty and the bag badge shows 4) are the only
part of the 15-step scenario with no coverage. They are currently a documented
`it.skip` in `cypress/e2e/asos-bestsellers.cy.ts` because:

- **Live:** the move POSTs to the bag-mutation API, which Akamai's WAF blocks
  for the automated browser (403 "Access Denied").
- **Stub (original conclusion):** the `/saved-lists/` page is server-rendered
  and makes no client-side savedlists data XHR, so a `cy.intercept` on an API
  call cannot populate it the way the client-rendered bag page can.

## Key insight

The original investigation only tried to intercept an *API* call. The untaken
path is to intercept the **`/saved-lists/` document response itself** and serve
an emulated page. That makes a deterministic stub feasible without any live call
or evasion — the same philosophy as the existing bag stub (real page objects +
stubbed network).

## Approach (chosen: move through the stubbed bag API)

Reuse the **4 real products already in `cypress/fixtures/bag.json`** as the
emulated saved items so both stub specs tell one consistent story, and reuse the
existing `SavedItemsPage` + `Header` page objects **unchanged** so the spec
proves their real step 9–10 logic.

### Files

1. **`cypress/fixtures/saved-list.html`** (new) — self-contained emulated Saved
   Items page. Header with `[data-testid="savedItemsIcon"]` and
   `[data-testid="miniBagIcon"]` (a `<span>` badge starting at `0`). Four
   saved-item `<li>` blocks matching the exact recon selectors the page object
   uses: each contains `<select aria-label="Size">` (placeholder + a real size
   option), `<button>Move to bag</button>`, `<button aria-label="Delete">`, plus
   product name/price from `bag.json`. Inline CSS/JS only — no remote assets.
   On **Move to bag**: `fetch` POST `/api/commerce/bag/v4/.../items` with
   `{ productId }`; in the `.then`, remove that `<li>` and set the badge to
   `resp.bag.summary.totalQuantity`. **Delete** removes the `<li>` locally.

2. **`cypress/support/commerceStub.ts`** (extend, backward-compatible) —
   `stubCommerceBag({ startEmpty? })`. When `startEmpty`, seed `items = []` and
   keep the 4 fixture products as an in-memory **catalog**. New **ADD** intercept
   `POST **/commerce/bag/**/items` → look up the product in the catalog by
   `productId`, push a qty-1 copy (increment if present), reply `buildResponse()`
   with a recomputed `totalQuantity`. Registered after the general read so it
   wins for `/items`; the bag spec never POSTs to `/items`, so it is untouched.

3. **`cypress/e2e/asos-saved-to-bag-stubbed.cy.ts`** (new, gated by
   `STUB_COMMERCE=1`) — `stubCommerceBag({ startEmpty: true })`, intercept the
   `/saved-lists/` document to serve the fixture, `cy.visit('/saved-lists/')`,
   then `assertLoaded` → `assertContains(4)` → `addAllToBag` →
   `assertEmpty` → `assertBagCount(4)`.

### Data flow per move

click → fixture `fetch` POST `/items` → stub ADD handler pushes a qty-1 item and
replies the recomputed bag → fixture `.then` removes the `<li>` and writes the
badge = `totalQuantity` → `addFirstItemToBag`'s `should('have.length', n-1)`
retries until the row is gone (this is the async wait). After 4 moves: 0 rows,
badge "4".

## Docs/narrative

- Keep the live `it.skip` in `asos-bestsellers.cy.ts` (the live move genuinely
  stays WAF-blocked) but point its comment at the new stub spec — same pattern as
  steps 11–15.
- Update `CLAUDE.md`, `README.md`, `docs/TEST-DOCUMENTATION.md`: stub run becomes
  **6 passing / 1 pending** (the live 9–10 `it.skip` is kept as a marker, so it
  stays pending); revise the "9–10 can't be stubbed" finding (the document-intercept
  path supersedes it; the live move still can't run); add the two new files to the
  commit list.

## Trade-off

We author both the emulated page and the stub it calls, so the contract is
somewhat self-referential. But it is deterministic, reuses the real page
objects, and stubs exactly the WAF-blocked endpoint — the strongest honest
demonstration that 9–10 would pass live but for the WAF.

## Verification

- `node ./node_modules/typescript/bin/tsc --noEmit` clean.
- New spec only: `cypress run --env STUB_COMMERCE=1 --spec
  cypress/e2e/asos-saved-to-bag-stubbed.cy.ts` → green (no live calls).
- `npm run cy:run` (no env) unaffected — new spec is `describe.skip`.
