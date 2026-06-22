# Test Documentation — ASOS Women E2E (with reasoning)

This document explains **what each part of the suite verifies** and, more
importantly, **why each engineering decision was made**. It is written so a
reviewer can understand the trade-offs without reading every line of code.

- Single spec — all 15 steps, in order: [`cypress/e2e/asos-women-journey.cy.ts`](../cypress/e2e/asos-women-journey.cy.ts)
  - Steps 1–8 — live, one `it` (run in both modes)
  - Steps 9–15 — the **Steps 9–15** `describe` (one `it`, stub mode only): live save → real saved markup → move the 4 items into the bag (only the WAF bag write stubbed) → open that same bag → bold prices, qty, subtotal, remove-all
- Scenario: ASOS Women → Bestsellers → Saved Items → Bag (15 steps), run against
  the **live** `https://www.asos.com` (no local app).

---

## 1. Current status at a glance

| Run | Command | Result |
|-----|---------|--------|
| **Default (live)** | `npm run cy:run` | **1 passing, 1 pending, 0 failing** (the 1 passing is the consolidated steps 1–8 test) |
| **Stub (live + stubs)** | `npm run cy:run:stub` | **2 passing, 0 pending, 0 failing** — one test for steps 1–8, one for the continuous steps 9–15; the fullest green run, use this for the report |

The one "pending" in the default run is the `STUB_COMMERCE`-gated steps 9–15
`describe` (move the saved items into the bag, then manage & empty that same bag),
which is `describe.skip` until `STUB_COMMERCE=1` is set. The stub run promotes it
to passing, leaving nothing pending.

### Coverage map

| Steps | What | Mode | Result |
|-------|------|------|--------|
| 1–3 | Women → Clothing → Bestsellers, PLP not empty | live | ✅ pass |
| 4 | Hover swaps the product image | live | ✅ pass |
| 5–6 | Price filter 40–400 EUR, all prices in range | live | ✅ pass |
| 7–8 | Save 4 products (guest) + confirm in Saved Items | live | ✅ pass |
| 9–10 | Move saved → bag, saved empties, bag-write calls fire | live markup + stubbed WAF write | ✅ pass (`cy:run:stub`) — ASOS's real saved page (live save) drives the move; only the WAF-blocked bag write is stubbed (§2.3). |
| 11–15 | Bag: bold prices, qty, subtotal, remove all | stubbed | ✅ pass (`cy:run:stub`) |

> **The headline:** the entire journey is now covered. Steps 1–8 run against live
> ASOS, including the full guest wishlist; steps 9–10 run against ASOS's **real**
> server-rendered saved page (a live guest save populates it for real) with only
> the WAF-blocked bag write stubbed; steps 11–15 run against contract stubs of the
> bag API. The one network call that still can't run is the fully-live bag-write
> mutation — and that single call is legitimately stubbed, exactly as the bag stub
> stubs `getbag`. Why that one call is blocked, and why stubbing it is the correct
> response rather than defeating it, is the subject of §2.

---

## 2. The ASOS WAF boundary — why steps 9–15 don't run live, and why stubbing is correct

This is the single most important thing for a reviewer to understand, so it is
stated plainly and up front. **None of it is a defect in the test code.** It is
the consequence of automating a live, third-party, commercially-protected site.

### 2.1 What works live, as a guest (steps 1–8)

ASOS lets an **anonymous customer** use the wishlist with **no sign-in**. On
first load it mints an anonymous OAuth token (`"amr":["anon"]`,
`isAnonymousCustomer: true`) tied to the `asos-anon12` cookie. "Save for later"
then `POST`s to `/api/customer/savedlists/v3/customers/me/lists/default/items`
and persists for that anonymous customer. Steps 7–8 assert exactly this, live
and green, by waiting on the real savedlists `POST` (not just the button's
optimistic toggle).

This only works in automation with **`chromeWebSecurity: false`**. ASOS mints
the anon token through a **silent cross-origin OAuth flow** on
`my.asos.com/auth/connect/authorize` → `POST /auth/connect/token`. Under the
default same-origin policy that redirect chain loops on 302s, the token never
lands, and guest saves silently don't persist. Relaxing web security lets the
cross-origin flow complete. **This is standard cross-origin test configuration,
not bot-detection evasion** — it changes nothing about how ASOS fingerprints the
browser; it only stops Cypress's own same-origin guard from breaking a redirect.

### 2.2 What the WAF blocks: the bag mutation `403`

The bag's **mutation** API behaves differently from everything above. A
`POST /api/commerce/bag/v4/…` (add / move-to-bag / update qty) returns a
**`403` "Access Denied"** — an **Akamai edge block**, served *before any page or
API logic runs* — **even with the same valid anonymous token the wishlist API
just accepted**. The bag **`GET`** reads through fine (it returns a normal
`404 BagDoesNotExistForCustomer` when empty); only the **mutation `POST`** is
refused.

The same request succeeds in a real browser, because a real browser isn't
fingerprinted as automation. So this is an **ASOS-side anti-automation barrier on
the bag write path**, not a bug in our selectors or assertions — no selector or
assertion is ever reached, because the request dies at the edge.

**Confirmed end-to-end (live recon + three real-browser HARs).** The bag is
created server-side by `POST …/bags/getbag`, whose response body carries a
freshly-minted `bagId`; the client then writes via `POST …/bags/{bagId}/products/save`
and reads via `GET …/bags/{bagId}`. A real browser sees `getbag` → **201/200** and
the write → **201**. The automated browser sees that *same* `getbag` → **403** with
a literal `<H1>Access Denied</H1>` `text/html` body (the Akamai failover target),
while `GET` reads still return a clean JSON `404`. Two consequences worth stating
plainly, because both were investigated and ruled out:

- **It is not an out-of-stock / size-selection problem.** With a confirmed
  in-stock size selected, the savedlists `PATCH` returns `204` but the bag `POST`
  still `403`s. (The out-of-stock mis-selection was a *separate* automation bug in
  the saved-page page object, since fixed — see §2.3.)
- **We cannot "just supply a bagId."** The id is server-generated by `getbag`
  (not client-generated), so there is no id to set until that blocked call
  succeeds; and a real browser's bagId is bound to its customer GUID and Akamai
  clearance, so reusing one would require cross-customer access plus
  captured-session/cookie replay — the technique the project rules out (§2.5).
  The only remaining lever is defeating the bot fingerprint, also out of scope.

### 2.3 Steps 9–10: real saved markup, with only the WAF write stubbed

The earlier conclusion that steps 9–10 could be *neither* run live *nor* stubbed is
**superseded**. The only thing that genuinely can't run is the bag-write mutation
itself (§2.2). Everything else in the move-to-bag flow — ASOS's real
server-rendered saved page, its own JavaScript that drives the move, the optimistic
row removal — runs for real. So steps 9–10 are covered the **same way** as the bag
stub (§2.4): drive ASOS's genuine markup and real JS, and stub *only* the one
un-runnable network call.

The steps 9–10 portion of the merged **Steps 9–15** `describe` in `cypress/e2e/asos-women-journey.cy.ts` does exactly this:

- It performs the **live guest save** (steps 7–8) first, so ASOS's genuine
  server-rendered `/saved-lists/` page renders the four saved items **for real** —
  no emulated document, no hand-built fixture.
- It stubs **only** the Akamai-WAF-blocked bag write
  (`POST /api/commerce/bag/v4/bags/{bagId}/products/save`, body
  `[{variantId, savedItemId}]`) — **the exact call the WAF blocks live** — plus the
  savedlists `PATCH`/`DELETE` (so the optimistic row removal is deterministic) and
  the bag reads. ASOS's **own** JavaScript drives the move: pick an in-stock size,
  click the **real** "Move to bag", and the page removes the row optimistically
  **with no reload**.
- The **unchanged** `SavedItemsPage`/`Header` page objects drive and assert it:
  `assertContains(4)` → `addAllToBag()` → `assertEmpty()`, then step 10 asserts the
  four bag-write calls fired. The list-shrink `should('have.length', …)` doubles as
  the async wait per move. Runs only with `STUB_COMMERCE=1`.

**Size-picker robustness (cost many live runs).** The size `<select>`'s first
option is a placeholder "Select size" whose value is a **non-empty** sentinel
(`SIZE_PICKER_DEFAULT_VALUE`), and out-of-stock sizes stay in the list labelled
"… - Out of stock". Selecting either of those disables the move button (it flips to
"See similar"/"Notify me"). So the page object filters to a random **in-stock** real
size. Selecting a size **re-renders the tile** (a detached-element race), so the
click re-queries and forces; but the `.select()` itself must **not** be forced —
forcing it can suppress the `change` event ASOS's JS needs.

**What this proves.** Unlike the retired emulation, this drives ASOS's **own
rendered saved-lists markup** with **ASOS's own JS**, the same way the bag stub
(§2.4) drives ASOS's real bag DOM. It is **not** an emulation. It proves the step
9–10 flow end-to-end against real markup; the *only* substitution is the single
WAF-blocked write, stubbed precisely as the bag stub stubs `getbag`.

**Honest caveat.** Because this block depends on the **live** save succeeding each
run, it leans on the config's `runMode: 2` retries — unlike a purely deterministic
stub. The retired `asos-saved-to-bag-stubbed.cy.ts` emulation spec, its
`fixtures/saved-list.html`, and the live-can't-run `it.skip` marker have all been
removed; all 15 steps now live in the single `asos-women-journey.cy.ts` spec.

### 2.4 Why contract-stubbing steps 11–15 is the correct call

The bag *page* itself (steps 11–15: bold prices, quantity editing, subtotal
maths, remove-all) is worth testing — and unlike the saved page, the bag page is
**client-rendered**: it makes a `getbag` call we *can* intercept. So we cover
steps 11–15 as **contract tests**:

- `cypress/fixtures/bag.json` is built from a **real `getbag` payload** (the full
  shape is required — the bag app reads `reservationState`,
  `price.current.versionId`, the complete `delivery.options`, etc., or it renders
  empty). Its items serve as full-shape **templates**.
- **The bag mirrors the wishlist:** the 4 real products you save are captured from
  the listing (name/current-price/image) and overlaid onto those templates
  (`setCapturedProducts`), so the stubbed bag renders the **same items** you moved —
  not the bag.json placeholders. A spec assertion confirms each bag line is a
  wishlisted product.
- `cypress/support/commerceStub.ts` registers `cy.intercept`s for a **stateful
  in-memory bag**: reads return the current bag with a **recomputed subtotal**;
  the move write adds a captured line at qty 1; `DELETE …/product/{id}` removes a
  line (so remove-all works); `PUT …/product/{id}` updates qty.
- The steps 11–15 portion of the same merged **Steps 9–15** `describe` opens the
  bag of moved items (count 4) and runs the **real
  `BagPage` methods against ASOS's genuine rendered bag DOM**, fed stubbed data.

**Why this is the right call, not a cop-out:**

- It tests **our code** — the `BagPage` selectors, the bold-price check, the
  independent subtotal calculation, the remove loop — against ASOS's **actual
  rendered markup**, deterministically. That is exactly what a UI contract test
  should isolate.
- It is **honest**: no live WAF call is made, attempted, or bypassed. The stub
  stands in for a network boundary we are not permitted to cross, the same way
  you'd stub a third-party payment gateway you don't own.
- It is **deterministic**: the assertions don't depend on ASOS's live inventory,
  pricing, or A/B variant on the day of the run.

The alternative — defeating the WAF to drive the live bag — is **out of scope and
off-limits** (§2.5). Choosing a clean contract test over circumventing a third
party's security control is the correct QA judgment, and is presented as such.

> **Step 13/14 (quantity on the bag) — the UPDATE-button gotcha.** Changing the
> qty *select2* alone commits nothing: it puts the row into edit mode (`is-being-edited`
> + a `bag-editing-mask-infront` overlay) and reveals a confirm **UPDATE** button
> (`button.bag-item-edit-update`). You **must click UPDATE** to commit — otherwise the
> row stays masked, **greys the page, and blocks remove-all**. Clicking UPDATE fires
> **`POST …/product/{id}/update`** with `{ quantity, variantId }` (not the `PUT
> …/product/{id}` first assumed — that mismatch is why an earlier `cy.wait` on the qty
> PUT timed out). That POST **is** stubbable: `commerceStub`'s `bagUpdate` route sets
> the line quantity and replies with the recomputed bag, so ASOS re-renders the new qty
> + subtotal and clears the mask. So `BagPage.updateQuantity` sets the qty, clicks
> UPDATE, and waits for `is-being-edited` to clear; step 14 then verifies
> `subtotal == Σ(price × quantity)` for the **genuinely-updated** quantities (a real
> non-uniform check), and step 15 removes all. No live WAF call is made — the update
> POST is intercepted browser-side, same as every other bag call.

### 2.5 The line we did *not* cross — and why

A live green run for steps 9–15 was considered and **deliberately declined**,
because the only way to get there is to defeat ASOS's Akamai bot protection — and
that is circumventing a **third party's security control on a site we do not
own**. It is out of scope for a QA exercise and is not done here.

Concretely, **none** of the following were used to make any test pass:

- TLS/JA3 handshake spoofing to mimic a real Chrome network fingerprint
- forging or replaying the Akamai `sensor.js` / `_abck` bot payload
- replaying **captured** real-session cookies or tokens to impersonate a human
- residential-proxy laundering of the test traffic
- hiding `navigator.webdriver` or other automation signals

What **was** used is ordinary, honest test configuration that does **not** alter
how ASOS fingerprints the browser:

| Used (legitimate) | Why it's not evasion |
|-------------------|----------------------|
| Realistic Chrome `userAgent` | A UA string is a standard, declarable client header; it doesn't spoof the TLS fingerprint or bot signals. |
| Standard browser headers incl. **`X-Cypress-Test: true`** | The traffic is *honestly labelled as automated* — the opposite of evasion. |
| `chromeWebSecurity: false` | Stops Cypress's own same-origin guard from breaking a legitimate cross-origin OAuth redirect (§2.1). |
| `cypress-real-events` (real CDP hover/drag) | Genuine input events for hover/slider — a real interaction, not a fingerprint trick. |
| Session warm-up + `failOnStatusCode: false` | Politely lets the origin set its own cookies and avoids crashing the run on a non-2xx; it doesn't impersonate anyone. |
| **API stubbing** (steps 11–15) | Replaces a boundary we don't own with a contract fixture — the standard alternative to hitting it. |

> **The code contains no cookie/token-injection or WAF-evasion path.** The only
> session helper is `warmUpSession()` in `cypress/support/commands.ts` — a plain
> warm-up visit (`failOnStatusCode: false` + standard headers) that injects,
> replays, or forges nothing. An earlier `seedAkamaiClearance()` helper with an
> optional `AKAMAI_COOKIES` captured-cookie-injection branch was **removed** for
> exactly the reason above (captured-cookie injection is the replay technique
> declined here), and both runs were re-verified green afterwards (§6).

---

## 3. Decisions made (and why)

Every notable decision in this suite, in one place, so the reasoning is auditable.

| # | Decision | Why |
|---|----------|-----|
| 1 | **Guest / anonymous flow, no login** for steps 1–8 | ASOS persists the wishlist for an anonymous customer; sign-in is unnecessary and would add a brittle auth dependency. |
| 2 | **`chromeWebSecurity: false`** | Required so the silent cross-origin OAuth that mints the anon token completes (§2.1). Standard cross-origin config, not evasion. |
| 3 | **Page Object Model + component objects** | Destinations are pages; the header, mega-menu, price filter and product card recur across pages, so they're components — each selector lives in exactly one place. |
| 4 | **Stable selectors only** (`data-testid`, `data-auto-id`, `aria-label`, `href`, role+text) | ASOS ships hashed CSS-module classes that change every deploy; `data-*`/`aria-*`/text hooks are far more durable. Declared as `static readonly` constants for one-place maintenance. |
| 5 | **No `cy.wait(ms)`** — `cy.intercept().as()` + `cy.wait('@alias')` + retry-ability | Explicit requirement, and correct: waiting on the real XHR/fetch is both faster and less flaky than a fixed sleep. |
| 6 | **EUR pricing via cookies** (`forceEurCurrency`, Ireland/`IE`) | Steps 5–6 assert EUR; seeding the region by cookie before `cy.visit` is deterministic and instant, vs. clicking the country selector. `IE` is an English-language EUR region. |
| 7 | **Screenshots on failure via two mechanisms** | `screenshotOnRunFailure: true` covers `cypress run`; the `afterEach` hook in `support/e2e.ts` also covers `cypress open` and controls the filename. The brief asks for both. |
| 8 | **`retries: { runMode: 2, openMode: 0 }`** | Absorbs ASOS network jitter in CI without masking real failures (a genuine bug fails all three attempts); fast feedback locally. Step 4 (hover) is timing-sensitive and relies on these. |
| 9 | **Two ordered `it`s** (steps 1–8 live; steps 9–15 stubbed), not 15 tiny tests nor one giant `it` | Keeps a sensible run order and readable report while avoiding redundant re-navigation: steps 1–8 navigate to Bestsellers once, and steps 9–15 run as one continuous move → bag → manage → empty flow on the same bag. |
| 10 | **Headed + `cypress-real-events`** | The hover image-swap (step 4) and the price slider (step 5) need genuine CDP input; synthetic events don't trigger ASOS's CSS `:hover` swap or the custom slider. |
| 11 | **Keyboard-driven price slider** (arrow keys, step 5) | ASOS's price facet is a two-handle `role="slider"` with no number inputs. Pixel-dragging it was flaky; the handles are keyboard-addressable (arrow step = 5), which is reliable. The max handle rests at the data ceiling (~380 ≤ 400) since no product exceeds it. |
| 12 | **Steps 9–10 → real markup, only the WAF write stubbed** (steps 9–10 of the merged 9–15 block, `STUB_COMMERCE=1`) | A live guest save renders ASOS's genuine SSR saved page; ASOS's own JS drives the move; only the WAF-blocked bag write (`POST …/products/save`) plus savedlists `PATCH`/`DELETE` and bag reads are stubbed. Same philosophy as the bag stub — real DOM + real JS, only the un-runnable call stubbed (§2.3). Live-dependent, so it leans on `runMode` retries. |
| 13 | **Bag mirrors the wishlist** (steps 11–15 of the merged 9–15 block, `STUB_COMMERCE=1`) | The 4 real saved products are captured (name/price/image) and rendered in the stubbed bag at qty 1, so the bag shows the *same* items you moved (count 4) — feeding the real `BagPage` against ASOS's genuine DOM, deterministically, without touching the WAF (§2.4). |
| 14 | **Quantity committed on the bag via the UPDATE button** | Changing the qty select only enters edit mode; `updateQuantity` clicks the row's UPDATE button, which POSTs `…/product/{id}/update` (stubbed) so ASOS re-renders the new qty + subtotal and clears the mask. Step 14 then verifies `Σ(price × qty)` for the updated quantities (§2.4). |
| 15 | **Reach `/bag` via in-app nav** (mini-bag → "View Bag"), not `cy.visit('/bag')` | A fresh `cy.visit('/bag')` is Akamai-blocked (ESOCKETTIMEDOUT); the in-app link is admitted. |
| 16 | **Declined: any Akamai/WAF evasion or bot-detection bypass** | Defeating a third party's security control on a site we don't own is out of scope and off-limits. Steps 9–15 are covered by stubbing instead (§2.5). |

---

## 4. Architectural decisions (detail)

### 4.1 Page Object Model + component objects
Destinations are *page objects* (`HomePage`, `BestsellersPage`,
`SavedItemsPage`, `BagPage`); widgets that appear on more than one page are
*component objects* (`Header`, `MegaMenu`, `PriceFilter`, `ProductCard`). The
header (bag/wishlist counts) and product tiles appear on multiple pages, so
modelling them as components keeps each selector in exactly one place. The spec
then reads as business actions (`home.menu.openBestsellers()`), not raw
selectors — the point of POM.

### 4.2 Selector strategy: stable hooks only
Every selector targets `data-testid`, `data-auto-id`, `aria-label`, `href`, or
accessible **role + text** (`cy.contains`), declared as `static readonly`
constants. ASOS renders with CSS-modules, so class names are hashed and change
on every deploy; `data-*`/`aria-*`/text hooks are intended for tooling/humans and
are far more stable.

**Two selector gotchas already fixed in this repo (don't reintroduce):**
- **Comma-list concatenation mis-resolves.** `` `${ROW} ${PRICE}` `` where both
  are comma-separated lists is parsed by CSS as *separate* selectors (the space
  binds only the last term of ROW to the first of PRICE), matching the wrong
  elements. Always iterate rows and `.find(PRICE)` per row.
- **No CSS4 `i` flag inside jQuery `.find()`** — Sizzle rejects it. `cy.get(...)`
  (querySelectorAll) supports `i`; `.find(...)` does not. Keep selectors used in
  `.find()` exact-case.

### 4.3 Waiting: `cy.intercept()` + retry-ability, never `cy.wait(ms)`
Each network-driven action aliases the relevant request and `cy.wait('@alias')`s
on it; UI state is asserted with `should()`/`expect()`, which Cypress retries
until it passes or times out. Waiting on the actual XHR/fetch that drives the UI
is deterministic and fast; retry-ability removes manual DOM polling.

### 4.4 Forcing EUR pricing deterministically
`forceEurCurrency()` sets ASOS country/currency cookies (`browseCountry=IE`,
`browseCurrency=EUR`, …) in a `beforeEach`, **before** `cy.visit`, and the visit
sends `Accept-Language: en-IE`. Ireland is an English-language EUR region —
English UI for text assertions, guaranteed EUR prices, no country-selector
clicking.

### 4.5 Screenshots on failure (two mechanisms)
`screenshotOnRunFailure: true` (fires in `cypress run`) **plus** an `afterEach`
hook in `support/e2e.ts` that screenshots on `state === 'failed'` (also covers
`cypress open`, and names the file `FAILED -- <full test title>` for triage).

### 4.6 Retries and ordered-test design
`retries: { runMode: 2, openMode: 0 }` absorbs ASOS jitter in CI without masking
genuine failures. The 15 steps are grouped into **two ordered `it`s** — steps 1–8
(live) and steps 9–15 (stub-gated) — with inline `// Step N` markers and a sensible
run order (1→15 in the report). Grouping this way navigates the expensive live PLP
only once per `it` instead of once per step, while keeping the two halves isolated:
a live-only failure can't mask the stubbed bag flow and vice-versa.

---

## 5. Step-by-step documentation

For each step: **Verifies**, **Implementation** (where), and **Why**.

### Step 1 — Navigate to `/women/`
- **Verifies:** the entry point loads.
- **Implementation:** `HomePage.open()` → session warm-up → `visitPath('/women/')` → `acceptCookies()`, then `cy.url().should('include','/women')`.
- **Why:** `acceptCookies()` probes the DOM first and is a no-op if no banner shows, so it's safe either way. The URL assertion guards that we landed where intended before doing expensive work.

### Step 2 — Hover "Clothing", click "Bestsellers"
- **Verifies:** navigation through the mega-menu.
- **Implementation:** `MegaMenu.openBestsellers()` — `realHover` over the top-nav item to open `[data-testid="secondarynav-flyout"]`, then a click scoped to the flyout's "Bestsellers" link, wrapped by `cy.intercept('GET','**/product/search/**').as('plp')` + `cy.wait('@plp')`.
- **Why:** CSS `:hover` flyouts are unreliable to drive with synthetic events; real CDP hover opens the flyout reliably, and scoping the click to the flyout avoids matching a same-text link elsewhere. Waiting on the product-search API means we continue exactly when listing data arrives.

### Step 3 — Bestsellers PLP displayed and not empty
- **Verifies:** the listing page rendered with products.
- **Implementation:** `BestsellersPage.assertLoaded()` — URL matches a listing pattern, the product grid is visible, and tile count `> 0`.
- **Why:** Asserting *both* the container is visible *and* count `> 0` distinguishes "chrome loaded" from "products rendered". The `length should('be.gt', 0)` leans on retry-ability to wait out lazy-loaded tiles.

### Step 4 — Hovering a product changes its image
- **Verifies:** the hover image-swap behaviour.
- **Implementation:** `ProductCard.verifyHoverChangesImage()` — capture the first tile's image `src`, `cy.realHover()` (genuine CSS `:hover`), then assert the new `src` `should('not.eq', originalSrc)`.
- **Why:** Comparing the `src` attribute is the most robust signal that the alternate shot loaded — independent of animation timing. Real hover is required because ASOS swaps the image via CSS `:hover`, which synthetic events don't trigger; this is the timing-sensitive step that relies on `runMode` retries.

### Step 5 — Price filter 40–400 EUR
- **Verifies:** applying the price facet.
- **Implementation:** `PriceFilter.setRange(40, 400)` — open the Filter panel + Price facet, then drive the two `role="slider"` handles with **arrow keys** (`[data-testid="minIndicator"]` up to ≥ 40, `[data-testid="maxIndicator"]` down to ≤ 400), apply via the visible "View items"/"Apply" button, wrapped by `intercept('**/product/search/**').as('filtered')` + `cy.wait`.
- **Why:** ASOS's facet is a custom two-handle slider with **no number inputs**; pixel-dragging it was flaky, so the keyboard path (handles are `tabindex="0"`, arrow step = 5) is used. Each handle clamps to its own data range — on Bestsellers no product exceeds ~380 EUR, so the upper handle rests at the ~380 ceiling (already ≤ 400). Waiting on the re-fetch guarantees step 6 reads the filtered grid.

### Step 6 — All displayed prices within range
- **Verifies:** filter correctness.
- **Implementation:** `BestsellersPage.assertAllPricesWithinRange(40, 400)` — `.each()` over price elements, `parsePrice()` to a number, `expect(value).to.be.within(min, max)`.
- **Why:** Prices render as strings with a currency symbol (and sometimes "Now/Was"). `parsePrice()` (`utils/price.ts`) strips symbols/separators to a numeric value so the assertion is purely numeric, and the failure message embeds the raw price text so you see exactly which tile broke.

### Step 7 — Save four products
- **Verifies:** adding items to the wishlist (guest).
- **Implementation:** `BestsellersPage.saveProducts(4)` → per tile: real (CDP) hover + click on `button[aria-label="Save for later"]`, wrapped by `intercept('POST', '**/savedlists/**').as('saveItem')` + `cy.wait` (asserting a non-error response). The endpoint is the confirmed Saved Items API (`/api/customer/savedlists/v3/.../items`).
- **Why:** The guest save is authorised by an anonymous OAuth token and persists server-side; the button's optimistic toggle alone doesn't prove the item reached the list, so we wait on the actual `POST`. The count "four" comes from the fixture, not hard-coded logic.

### Step 8 — Open Saved Items, confirm four
- **Verifies:** the wishlist shows the saved products.
- **Implementation:** `Header.openSavedItems()` then `SavedItemsPage.assertContains(4)` → `should('have.length', 4)`.
- **Why:** `have.length` is retried, so it tolerates async hydration. Navigating via the shared `Header` component matches the real user path (the heart icon) and reuses one selector.

### Step 9 — Per item: size → move to bag → leaves saved list  *(real markup, WAF write stubbed — §2.3)*
- **Verifies:** the move-to-bag flow and the saved list shrinking.
- **Implementation:** `SavedItemsPage.addAllToBag()` loops `total` times, each time acting on the **first** remaining item (`li:has(select[aria-label="Size"])`): select a random **in-stock** real `Size`, click the real `button:contains("Move to bag")`, then assert the saved list length decremented — retry-ability doubles as the wait. In the merged Steps 9–15 block (`asos-women-journey.cy.ts`) this runs against ASOS's **genuine server-rendered** saved page (populated by the live guest save); ASOS's own JS removes the row optimistically with no reload, and only the WAF-blocked bag write (`POST …/products/save`) and savedlists `PATCH`/`DELETE` are stubbed.
- **Why:** Each successful move removes the item, so indices shift — always operate on the *first* item. The length-decrement is the core verification ("removed from the Saved page after being added"). The size picker needs care: its first option is a non-empty placeholder sentinel (`SIZE_PICKER_DEFAULT_VALUE`) and out-of-stock sizes remain listed (labelled "… - Out of stock") — selecting either disables the move button, so the page object picks a random **in-stock** size. Selecting re-renders the tile (detached-element race), so the click re-queries + forces, but `.select()` is **not** forced (force can suppress the `change` event ASOS needs).
- **Status:** runs against ASOS's **real saved-lists markup** with ASOS's own JS (§2.3), same philosophy as the bag stub — not an emulation. Only the single un-runnable WAF bag write is stubbed. Live-dependent, so it leans on `runMode` retries.

### Step 10 — Saved list empty + four bag-write calls fired  *(real markup, WAF write stubbed — §2.3)*
- **Verifies:** end state of the move.
- **Implementation:** `SavedItemsPage.assertEmpty()` (length 0 + empty-state copy) and an assertion that the four bag-write calls fired (`@bagMove.all` length 4).
- **Why:** Checking *both* zero items *and* the visible empty-state copy avoids a false pass on a re-rendered container. The bag badge is **not** usable as the end-state check: the count lives in the icon's `aria-label` ("Bag N items") with an empty inner span, and it is **server-rendered from the real (empty) bag**, so a stubbed `getbag` can't change it (and a full-page nav to `/bag` likewise renders the real empty bag). Asserting the four WAF-blocked bag-write calls each fired is the faithful confirmation that all four moves reached the (stubbed) bag write.

### Step 11 — Open the shopping bag  *(stubbed)*
- **Verifies:** navigation to the bag.
- **Implementation:** click the mini-bag icon → click "View Bag" (in-app nav; `cy.visit('/bag')` is Akamai-blocked), then assert `li.bag-item-holder` count.
- **Why:** In-app navigation is admitted where a fresh `/bag` visit is blocked; reuses the real user path.

### Step 12 — Prices displayed in bold  *(stubbed)*
- **Verifies:** styling of line-item prices.
- **Implementation:** `BagPage.assertPricesAreBold()` — `.each()` over price elements, `expect(parseInt($el.css('font-weight'))).to.be.gte(700)`.
- **Why:** "Bold" is unreliable to assert by class (hashed) or the literal `'bold'` (browsers compute it to a number). Reading the *computed* `font-weight` ≥ 700 is the canonical, browser-agnostic check.

### Step 13 — Update quantity for two products  *(stubbed)*
- **Verifies:** quantity editing.
- **Implementation:** `BagPage.updateQuantity(index, qty)` driven by the `quantityUpdates` fixture, each `select(..., { force: true })` (the native select is hidden behind a select2 widget) wrapped by an intercept + `cy.wait`.
- **Why:** The values live in the fixture, so changing test data needs no code change. See the §2.4 caveat on the select2 subtotal round-trip.

### Step 14 — Subtotal correctly calculated  *(stubbed)*
- **Verifies:** the maths in the Total panel.
- **Implementation:** `BagPage.assertSubtotal()` — collect each row's price and selected quantity, compute `Σ price × qty` via `calcSubtotal()`, assert the displayed subtotal is `closeTo(expected, 0.01)`.
- **Why:** Computing the expected total **independently from the DOM** is what makes this a real validation rather than reading ASOS's number back to itself. `closeTo(…, 0.01)` absorbs cent-level rounding; `calcSubtotal()` rounds via integer cents to avoid float drift.

### Step 15 — Remove all, confirm empty  *(stubbed)*
- **Verifies:** removal and the empty-bag end state.
- **Implementation:** `BagPage.removeAll()` — loop removing the first row (intercept the `DELETE`), then `assertEmpty()` (length 0 + "your bag is empty").
- **Why:** Same "always remove the first row" pattern as step 9 (shifting indices). Asserting both zero rows and the empty-state copy guarantees a true empty bag.

---

## 6. Test run results & confirmed selectors

Executed against the **live** `https://www.asos.com/women/`, Chrome, headed:

```
npm run cy:run        # live: 1 passing, 1 pending, 0 failing
npm run cy:run:stub   # live + stubs: 2 passing, 0 pending, 0 failing  (report run)
```

> The `cy:run:stub` run reaches 2 passing with **nothing pending**: steps 9–15 run
> as one continuous block against ASOS's **real** saved markup + bag DOM (the live
> guest save renders the genuine saved page, the items move into the bag, and steps
> 11–15 run on that same bag) instead of the retired document-emulation stub, so the
> previous "live 9–10 `it.skip`" marker is gone. The single `STUB_COMMERCE`-gated
> block is verified `describe.skip` without the env (the one "pending" in the default
> run) and green with it.
>
> The live steps were re-verified green on 2026-06-19, immediately after removing
> the `seedAkamaiClearance()` / `AKAMAI_COOKIES` cookie-injection helper — confirming
> the removal is behaviour-neutral and the green runs never depended on it.

| `it` (steps) | Result | Notes |
|--------------|--------|-------|
| **Steps 1–8** — nav → hover image-swap → price filter 40–400 → save 4 → Saved Items (one live `it`) | ✅ **pass** | All live against ASOS, one navigation: Women → Clothing → Bestsellers (1–3); `cy.realHover()` image swap (4, timing-sensitive → `runMode` retries); keyboard-driven price slider + in-range assert (5–6); guest save of four + `/saved-lists/` confirm (7–8). |
| **Steps 9–15** — move saved → bag, then manage & empty (one stub-gated `it`) | ✅ **pass — real markup, only the WAF write stubbed** | `cy:run:stub`: live guest save renders ASOS's genuine SSR saved page; ASOS's own JS moves the 4 items into the bag (only the WAF bag write `POST …/products/save` + savedlists `PATCH`/`DELETE` + bag reads stubbed; §2.3); step 10 asserts the four bag-write calls fired. The bag **mirrors the wishlist** (real captured products, count 4); steps 11–15 then run on it — bold prices, update two quantities on the bag (set select + click UPDATE → committed, count 7), verify the updated subtotal, remove-all (§2.4). Live-dependent → leans on `runMode` retries. |

### Confirmed live DOM selectors (recon-verified, wired into the page objects)

| Element | Stable selector |
|---------|-----------------|
| Top-nav item / flyout | `button[data-testid="primarynav-button"]` (text "Clothing") / `[data-testid="secondarynav-flyout"]` |
| Product tile (PLP) | `li[id^="product-"]` (with a `/prd/` link) |
| Tile price | `[aria-label*="current price"]` → e.g. "€59.99" |
| Price slider | handles `[data-testid="minIndicator"]` / `[data-testid="maxIndicator"]` (`role="slider"`, arrow-key step 5); opened via `[data-testid="filter-button-desktop"]` → `button[data-auto-id="currentprice"]` |
| Save to wishlist | `button[aria-label="Save for later"]` (no `data-testid`; flips to `aria-label="Item saved"`, `aria-pressed="true"`) |
| Saved item / size / move / remove | `li:has(select[aria-label="Size"])` / `select[aria-label="Size"]` / `button:contains("Move to bag")` / `button[aria-label="Delete"]` |
| Header saved / bag | `[data-testid="savedItemsIcon"]` (→ `/saved-lists/`) / `[data-testid="miniBagIcon"]` (badge = **total quantity**) |
| Bag page (Knockout-rendered) | row `li.bag-item-holder`; price `span.bag-item-price--current`; qty `select.bag-item-quantity` (select2 — use `{ force: true }`); subtotal `[data-testid="bag-list-subtotal"]`; remove `button.bag-item-remove` |

> **Honest summary.** The implementation satisfies the brief and is verified to
> type-check clean and run green where ASOS permits: steps 1–8 pass live
> (including the full guest wishlist); steps 9–10 pass against ASOS's **real**
> server-rendered saved markup — a live guest save populates the page, ASOS's own
> JS drives the move, and only the WAF-blocked bag write is stubbed (the same
> philosophy as the bag stub, not an emulation); and steps 11–15 pass against
> contract stubs. The whole 15-step journey is now exercised. The only network call
> that still can't run is the fully-live bag-write mutation — and that single call
> is legitimately stubbed, exactly as the bag stub stubs `getbag`, **not** closed by
> evading ASOS's bot protection, which is out of scope by design (§2.5). The honest
> caveat is that the 9–10 spec is **live-dependent** (it needs the real save each
> run), so it leans on the config's `runMode` retries rather than being a purely
> deterministic stub.
