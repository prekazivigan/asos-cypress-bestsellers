# CLAUDE.md — context for working on this repo

> Cypress + TypeScript (Page Object Model) E2E automation of the **ASOS Women →
> Bestsellers → Saved Items → Bag** 15-step journey. It's a take-home QA exercise
> that runs against the **live** `https://www.asos.com` site (no local app). The
> deliverable is the clean, green-as-far-as-possible suite + the mochawesome
> report, to be sent to a reviewer.

This file records the **hard-won, non-obvious knowledge** discovered over a long
investigation. Read it before changing tests — most of these facts cost many live
recon runs to establish. See also `README.md` and `docs/TEST-DOCUMENTATION.md`.

---

## TL;DR / current status

- **All 15 steps live in ONE ordered spec** — `cypress/e2e/asos-women-journey.cy.ts` (one top-level `describe`, steps 1→15 in order). Steps 1–8 run as a **single ordered `it`** (so the expensive live Women → Bestsellers navigation happens once, not once per step); steps **9–15** run as a **single stub-gated `it`** (one nested `describe`, `describe.skip` without `STUB_COMMERCE`). This replaced the old three-spec split (`asos-bestsellers` / `asos-saved-to-bag-live` / `asos-bag-stubbed`), whose alphabetical run order jumbled the report.
- **Default run (`npm run cy:run`)**: 1 passing (the consolidated steps 1–8 live test), 1 pending (the stub-gated steps 9–15 `describe`), 0 failing.
- **Stub run (`npm run cy:run:stub`)**: **2 passing** (steps 1–8 + steps 9–15, one `it` each), **0 pending**, 0 failing. ← the fullest green run; use this for the report.
- Steps **1–8 run live and pass** (incl. the full guest wishlist).
- Steps **9–15 run as ONE continuous journey** (the "Steps 9–15" block): the live guest save renders ASOS's REAL saved page, the 4 items are moved into the bag (steps 9–10, only the WAF-blocked write stubbed), then the **same** bag is opened and steps 11–15 run on it (bold prices, qty, subtotal, remove-all). **The bag mirrors the wishlist:** the 4 real saved products (name/price/image) are captured from the PLP and rendered in the stubbed bag (`setCapturedProducts`), not the bag.json placeholders. The bag opens at **count 4** (each moved item qty 1). Step 13 updates two quantities **on the bag**: it changes the qty select **and clicks the row's UPDATE button** to commit — ASOS then POSTs `…/product/{id}/update` (stubbed), re-renders the row with the new qty + recomputed subtotal, and clears the edit mask (count → 7). Step 14 then verifies `subtotal = Σ(price × qty)` for the now-updated quantities; step 15 removes all. Live-dependent → leans on `runMode` retries.
- TypeScript must stay clean: `node ./node_modules/typescript/bin/tsc --noEmit`.

---

## How to run (and environment quirks — IMPORTANT)

This is a **Windows** machine; the agent shell is **git-bash** (plus a PowerShell tool).

- **`npx cypress` / `npx tsc` do NOT resolve** the local binaries in this git-bash. Use the Node entry points directly:
  - Cypress: `node ./node_modules/cypress/bin/cypress run --headed --browser chrome`
  - tsc: `node ./node_modules/typescript/bin/tsc --noEmit`
  - `npm run <script>` works fine (use the package scripts when possible).
- **The Cypress binary may need installing** (the npm package alone isn't enough): `node ./node_modules/cypress/bin/cypress install` (downloads ~the Electron app to `AppData\Local\Cypress\Cache`). If `cypress verify` says "No version of Cypress is installed", run install first.
- **Fast iteration:** prepend `CYPRESS_RETRIES=0` to disable the config's `retries: { runMode: 2 }` (otherwise failing tests re-run 3×, which is slow). The env var maps to `Cypress.env`. Use the real retries (no override) for the authoritative/report run — **Step 4 (hover) is timing-flaky and relies on the retries to pass.**
- **Stub mode:** `--env STUB_COMMERCE=1` (or `npm run cy:run:stub`) enables the commerce block in `asos-women-journey.cy.ts` (the single steps 9–15 `describe`); without it it's `describe.skip`. Note this block still does a **live** guest save (it only stubs the bag write), so it needs the live site + headed Chrome like steps 1–8.
- **Headed is required** — `cypress-real-events` drives genuine CDP hover/drag (Step 4 image-swap, Step 5 slider) and the live site behaves best from a real (residential) headed Chrome.
- **git-bash cwd drifts:** a `cd` inside a compound `&&` Bash command persists and has repeatedly broken later relative-path commands here. Prefer absolute paths or `cd /c/Users/User/source/asos-cypress-bestsellers && …` at the start of each command.
- **Mochawesome report:** config has `overwrite: false`, so it **merges old runs**. Always `rm -rf cypress/reports cypress/screenshots` before a run you want a clean report from. Output: `cypress/reports/index.html` (self-contained; gitignored).

---

## ASOS reality (the expensive findings — do not re-derive)

**Guest wishlist genuinely works — no login.** ASOS issues an **anonymous OAuth token** (`"amr":["anon"]`, `isAnonymousCustomer: true`) tied to the `asos-anon12` cookie. Saving a product POSTs to `/api/customer/savedlists/v3/customers/me/lists/default/items` and it persists for the anonymous customer. Steps 7–8 are green live.

**`chromeWebSecurity: false` is REQUIRED** (in `cypress.config.ts`) and must stay. ASOS mints that anon token via a **silent cross-origin OAuth flow** on `my.asos.com/auth/connect/authorize` → `POST /auth/connect/token`. With the default same-origin policy the flow loops on 302s and the token never lands, so guest saves silently don't persist. Disabling web security lets it complete. **This is standard cross-origin test config, NOT bot-detection evasion.**

**The bag MUTATION API is Akamai-WAF-blocked for automation.** `POST /api/commerce/bag/v4/...` returns a `403` **"Access Denied"** HTML page (Akamai edge block), even with the *same* valid anon token the wishlist accepts. The bag **GET** reads through (normal `404 BagDoesNotExistForCustomer` when empty); only the **mutation POST** is blocked. It works in a real browser (not fingerprinted as automation). So the bag write is the one call that must be **stubbed** (never bypassed).

> **Re-verified live 2026-06-20 (don't re-litigate):** a fully-live move was run with no stub. With an **in-stock** size selected (UK 4), the savedlists `PATCH` returned `204` but `POST .../bags/getbag` returned **`403`** with a literal `<H1>Access Denied</H1>` `text/html` body (×3), while `GET .../countries/IE/bag` returned a clean JSON `404`. So: (a) the 403 is a genuine Akamai block, **not** a size/out-of-stock problem (the OOS mis-selection was a *separate* automation bug, since fixed); and (b) **fully-live 9–10 or 11–15 is impossible** — the page reads the bag via `POST .../bags/getbag` (403) and every bag mutation is a POST/PUT/DELETE (403). The only path to live-green would be defeating Akamai → off-limits.
>
> **The "but my real browser uses `GET .../bags/{bagId}`" question (asked 2026-06-20):** correct — a real browser reads an **already-established** bag via `GET /api/commerce/bag/v4/bags/{bagId}` (the bagId comes from a `BagId:ROW:XK` cookie + an `asos-bag-session-token`, both set by a *prior successful write*). That GET reads through (GETs always do). But it doesn't help automation: with no bag yet, the SDK must first **establish** one via the `POST getbag`/write path — which is the 403'd step. Reading works; *creating* the bag is blocked.
>
> **Full creation lifecycle, settled via a real-browser HAR (2026-06-20):** a fresh session shows `GET …/bag` (404, no bag) → **`POST …/bags/getbag` → 201** (the response **body** contains the server-minted `bagId`; nothing is client-generated and there's no `Set-Cookie`) → `POST …/bags/{bagId}/products/save` → 201. The automated browser gets **403** on that very `getbag`. So: the bagId is **server-generated by `getbag`** (can't be fabricated client-side), `getbag` is the one Akamai-blocked call for automation, and a real browser's bagId is bound to *its* customer GUID + Akamai clearance (so it can't be borrowed without cross-customer access + captured-session replay = forbidden). **Conclusion: fully-live bag is impossible by any legitimate means; stub the bag.** Don't re-investigate — this has been confirmed from three real-browser HARs + live automation recon.

**The `/saved-lists` page is server-rendered** — on navigation it makes **no client-side savedlists data call** (the saved items are baked in server-side). But this DOESN'T block steps 9–10, because we don't need to stub the saved data: **run the live guest save (steps 7–8) and the genuine page renders the 4 items for real.** (Superseded 2026-06-20: an earlier emulated-document stub was retired once the real-markup approach below was proven.)

**Steps 9–10 CAN run against ASOS's real markup** (the "Steps 9–10" block in `asos-women-journey.cy.ts`, proven 2026-06-20). Recipe: live save → real saved page → stub **only** the WAF-blocked bag write (`POST .../products/save`, see below) + the savedlists `PATCH`/`DELETE` + bag reads, then let ASOS's own JS drive the move. The page removes each row **optimistically (no reload)** when the (stubbed) write succeeds. This is the same philosophy as the bag stub: real DOM, only the un-runnable network stubbed — not an emulation. The **move write** is `POST /api/commerce/bag/v4/bags/{bagId}/products/save` with body `[{ variantId, savedItemId }]` (this is the exact WAF-blocked call).

**Move gotchas (cost many live runs — see `SavedItemsPage`):**
- The size `<select>`'s first option is a **placeholder** "Select size" whose value is a **non-empty sentinel** (`SIZE_PICKER_DEFAULT_VALUE`), so a `Boolean(value)` filter does NOT exclude it — picking it selects no real size and leaves "Move to bag" **disabled**. Out-of-stock sizes also stay in the list labelled "… - Out of stock" and disable the button. → Filter to a **real in-stock** size (exclude placeholder text/value + "out of stock"), then pick.
- Selecting a size **re-renders the tile**, so a chained `.should(...).click()` hits a **detached** element. → Assert visible+enabled, then **re-query and force-click**.
- Do **not** force the `.select()` — force can set the value without firing the `change` event ASOS needs, leaving the button disabled.
- The header bag **badge can't be asserted** for the move: the count lives in `aria-label="Bag N items"` (the inner `<span>` is the glyph, empty) AND it's **server-rendered from the REAL (empty) bag** — a stubbed getbag doesn't change it, and a full-page nav to `/bag` (via the mini-bag `<a href>`) renders an empty bag. So step 10 is verified by the **4 bag-write calls** (`@bagMove`) + the saved list emptying, not the badge.

**Net:** the only thing still un-runnable is the **fully-live** move (the real WAF write) — and that one call is legitimately stubbed, exactly like the bag stub stubs getbag. Everything else in 9–10 is ASOS's genuine page + JS.

### HARD CONSTRAINT — do NOT do this
**Never implement an Akamai/WAF bypass or bot-detection evasion** (TLS/JA3 spoofing, forging the `sensor.js`/`_abck` payload, replaying captured session cookies/tokens to look like a real user, residential-proxy laundering, hiding `navigator.webdriver`, etc.). The user explicitly asked about this; it was declined and must stay declined — it's circumventing a third party's security control. Legitimate test config (realistic UA, standard headers, `chromeWebSecurity:false`, real CDP events, API **stubbing**) is fine; defeating the bot-detection is not.

> **Removed 2026-06-19:** a `seedAkamaiClearance()` helper + `AKAMAI_COOKIES` captured-cookie-injection branch (the replay technique above) was deleted from `support/commands.ts`/`e2e.ts`. **No injection/evasion path remains** — the only session helper left is `warmUpSession()` (a plain warm-up visit that injects nothing). Both runs were re-verified green after the removal (`cy:run` 4/2/0, `cy:run:stub` 5/1/0 — historical counts; current counts are 1/1/0 and 2/0/0 after the steps 1–8 consolidation + the steps 9–15 merge landed, see TL;DR). Don't re-add it.

---

## 15-step coverage map

| Steps | Where | Mode | Notes |
|---|---|---|---|
All 15 live in one spec, `asos-women-journey.cy.ts` (steps 1→15 in order).

| Steps | Block in `asos-women-journey.cy.ts` | Mode | Notes |
|---|---|---|---|
| 1–3 nav → Bestsellers | single Steps 1–8 `it` | live ✅ | `MegaMenu.openBestsellers` uses `realHover` + scopes the click to `[data-testid="secondarynav-flyout"]` |
| 4 hover image swap | single Steps 1–8 `it` | live ✅ | `realHover`; timing-flaky → needs `runMode` retries |
| 5–6 price filter 40–400 | single Steps 1–8 `it` | live ✅ | slider is **keyboard-driven** (see below), not pixel-drag |
| 7–8 save 4 + Saved Items | single Steps 1–8 `it` | live ✅ | guest/anonymous; each save waits on the savedlists `POST` |
| 9–15 move saved → bag, then manage & empty | "Steps 9–15" `describe` (one `it`) | live + stubbed write ✅ | live save renders ASOS's REAL saved page; the 4 items move into the bag (only the WAF-blocked `products/save` + savedlists `PATCH`/`DELETE` stubbed); the bag **mirrors the wishlist** (real products captured → `setCapturedProducts`) and opens at count 4; then steps 11–15 run on it — step 13 bumps two qty selects to 2/3 and clicks UPDATE to commit (stubbed `…/product/{id}/update` → re-render, count → 7), step 14 verifies the updated subtotal, step 15 removes all. Runs only with `CYPRESS_STUB_COMMERCE=1`. |

---

## Confirmed live DOM selectors (verified by recon — trustworthy)

- **Top nav / flyout:** `button[data-testid="primarynav-button"]` (text "Clothing"); flyout `[data-testid="secondarynav-flyout"]`.
- **Product tile (PLP):** `li[id^="product-"]` (contains an `a[href*="/prd/"]`). Tile price: `[aria-label*="current price"]` → e.g. "€59.99". **Markdown/"Deal" tiles:** the visible *text* shows only the sale price (e.g. "€33.00"), but the price element's **`aria-label` carries both** — `"… Original price €55.00 current price €33.00, Discount: Deal"`. ASOS's price facet filters on the **original** price, so a discounted item legitimately appears with a sale price *below* the filter min. → Step 6 (`assertAllPricesWithinRange`) reads the **aria-label** and validates the **highest** price on the tile (the original), not the visible sale price — else a "Deal" item in the 40–400 results trips the in-range check (cost a red run on 2026-06-22 when the bestsellers data refreshed with a €33 deal).
- **Save button:** `button[aria-label="Save for later"]` — **no `data-testid`** (hashed class `saveForLater_*`); after saving, `aria-pressed="true"` / `aria-label="Item saved"`.
- **Price slider:** handles `[data-testid="minIndicator"]` / `[data-testid="maxIndicator"]` are `role="slider" tabindex="0"`; **arrow keys move them, step = 5**. `aria-valuemax` is the data ceiling (≈380 on Bestsellers), so 400 is unreachable and the max handle rests at the ceiling. Facet opened via `[data-testid="filter-button-desktop"]` → `button[data-auto-id="currentprice"]`. (The old pixel-drag was flaky and was replaced by keyboard.)
- **Header:** saved `[data-testid="savedItemsIcon"]` (→ `/saved-lists/`); bag `[data-testid="miniBagIcon"]` (an `<a href="/bag">`). **Bag count lives in the icon's `aria-label="Bag N items"`** (e.g. "Bag 7 items"); the inner `<span>` is the glyph and is empty — so read the count from the aria-label, not span text. The badge is **server-rendered from the real bag**, so a stubbed getbag won't change it.
- **Saved Items page:** item = `li:has(select[aria-label="Size"])`; size = `select[aria-label="Size"]`; move = `button:contains("Move to bag")`; remove = `button[aria-label="Delete"]`. **Size `<select>`:** option 0 is a placeholder "Select size" with value `SIZE_PICKER_DEFAULT_VALUE` (NOT empty); real sizes carry a numeric variantId value; out-of-stock sizes stay in the list as "… - Out of stock". Selecting the placeholder or an OOS size **disables** "Move to bag" (it flips to "See similar"/"Notify me"). Selecting a size **re-renders the tile** (detach race). The move fires `POST .../products/save` with `[{variantId, savedItemId}]`.
- **Bag page (Knockout-rendered):** row = `li.bag-item-holder`; price = `span.bag-item-price--current`; qty = `select.bag-item-quantity` (a **select2** widget — native select is hidden, so `cy.select(..., { force: true })`); subtotal = `[data-testid="bag-list-subtotal"]`; remove = `button.bag-item-remove` (`aria-label="Delete this item"`). **Quantity edit is two-step:** changing the qty select puts the row into edit mode (`li` gains `is-being-edited` + `bag-editing-mask-infront`) and reveals `button.bag-item-edit-update` ("UPDATE") + `button.bag-item-edit-cancel` ("Cancel"); you **must click UPDATE to commit** (it POSTs `…/product/{id}/update {quantity}`) or the row stays masked and greys the page. The bag **does not honour `getbag`'s stored quantity on render** — it always renders selects at 1 and recomputes the subtotal from the qty controls/update responses, so a qty change must go through the UPDATE click, not a stubbed `getbag` value.
- **Reaching `/bag` in automation:** a fresh `cy.visit('/bag')` is Akamai-blocked (ESOCKETTIMEDOUT); navigate **in-app** instead — click the mini-bag icon, then the "View Bag" link. (Note: from the *saved* page the mini-bag icon is an `<a href="/bag">` that does a full nav and renders the real, empty bag — so don't use it to read a stubbed bag.)

### Selector gotchas (bugs that already bit this repo)
- **`realClick`/`realHover` must scroll to `center`, not top.** ASOS's header is **sticky** and overlays the top of the viewport. The default scroll (and the old `scrollIntoView()`, which top-aligns) parks a PLP tile's **Save button under that header**, so the real (CDP) click lands on the header → **no savedlists POST fires** → the `@saveItem` wait times out (the save then only passes on a `runMode` retry). It also makes the page visibly **jump to the top before every save**. Fix: pass `{ scrollBehavior: 'center' }` to `realHover`/`realClick` (see `ProductCard.saveByIndex` / `verifyHoverChangesImage`) — the button clears the header, the click lands, and the first-row tiles share one centered position so the grid scrolls once and holds. After this, steps 1–8 pass first-attempt (no retry; ~54s vs ~90s).
- **Comma-list concatenation mis-resolves.** `` `${ROW} ${PRICE}` `` where both are comma-separated lists is parsed by CSS as *separate* selectors (the space only binds the last term of ROW to the first of PRICE), so it matches the wrong elements. Always iterate rows and `.find(PRICE)` per row. (`BagPage` originally had this bug.)
- **No CSS4 `i` flag inside jQuery `.find()`** (Sizzle rejects it → "unrecognized expression"). `cy.get(...)` (querySelectorAll) supports `i`; `.find(...)` does not. Keep selectors used in `.find()` exact-case.
- macOS `._*` AppleDouble files and `.DS_Store` were strewn through the repo (it was authored on a Mac); `._*` and `.DS_Store` are gitignored. If they reappear, delete them.

---

## Stub architecture (steps 9–15)

Steps 9–15 are ONE stub-gated `describe`/`it` in `asos-women-journey.cy.ts`, gated by `CYPRESS_STUB_COMMERCE=1`, using `commerceStub.ts` + `bag.json`. It **drives ASOS's genuine rendered DOM** — only the WAF-blocked network is stubbed (no emulated pages anywhere).

**Shared:**
- `cypress/fixtures/bag.json` — bag fixture built from the **real `getbag` payload**; the full/complete shape is required or the bag app renders empty (it reads fields like `reservationState`, `price.current.versionId`, full `delivery.options`). Its 4 items serve as full-shape **templates**: `setCapturedProducts` overrides only name/current-price/image on a template with the REAL saved product, keeping the rest so the bag app renders.
- `cypress/support/commerceStub.ts` — `stubCommerceBag({ startEmpty? })` registers `cy.intercept`s for a **stateful in-memory bag**: reads (getbag/currency) return the current bag with a **recomputed subtotal**; `POST …/products/save` (the move-from-saved write) **adds** a full-shape catalog line (qty 1); `POST …/product/{id}/update` (the qty-commit fired by the row's UPDATE button) sets the line qty; `DELETE …/product/{id}` removes a line. The exported **`setCapturedProducts(products)`** rebuilds the catalog from the real captured saved products (so the moved bag mirrors the wishlist). The merged 9–15 flow uses `startEmpty: true` and fills the bag via the 4 moves. (The no-arg pre-seeded branch is retained but currently unused.) Register read-first so the specific routes (added after) win. **Glob gotcha:** the move URL has a query string (`…/products/save?expand=…`), so its matcher needs a trailing `**` (`**/commerce/bag/**/products/save**`) or the broad read route swallows it.

**Steps 9–10 (move saved → bag), in the merged `it`:**
- `stubCommerceBag({ startEmpty: true })` + stub the savedlists `PATCH`/`DELETE` (204) for deterministic row removal, then do the **live guest save** so ASOS's **real** server-rendered saved page renders the 4 items, then run the unchanged `SavedItemsPage`.
- `addAllToBag()` selects a **random in-stock size** (skipping the placeholder + out-of-stock options — see the move gotchas above) and clicks ASOS's real "Move to bag"; the page POSTs `…/products/save` (→ stubbed) and removes the row optimistically. `assertEmpty()` then confirms the list drained.
- **Step 10 verification:** `cy.get('@bagMove.all').should('have.length', 4)` — all four items were POSTed to the bag write. (The header badge is SSR from the real empty bag, so it can't be used; see selectors.)
- Before the moves, the spec **captures** the 4 saved products (name/current-price/image from the PLP tiles) and calls `setCapturedProducts`, so the moved bag renders **those real items at qty 1** (count 4) — mirroring the wishlist, not the bag.json placeholders. A spec assertion confirms each bag line is a wishlisted product.

**Steps 11–15 (bag), continuing in the same `it`:**
- Opens the **same** bag (the moved items) via women page → mini-bag → "View Bag" — NOT the saved-page mini-bag (that's a full-nav `<a href="/bag">` to the REAL empty bag). Then runs the real `BagPage` methods against ASOS's **genuine rendered DOM** fed the stubbed data. No live WAF call is made or bypassed.
- **Step 13/14 (qty on the bag) — the UPDATE-button gotcha:** changing the qty `<select>` alone commits nothing — it puts the row into **edit mode** (`is-being-edited` + a `bag-editing-mask-infront` overlay) and reveals a confirm **UPDATE** button (`button.bag-item-edit-update`, plus a `bag-item-edit-cancel`). You **must click UPDATE** or the row stays masked, **greys the page, and blocks remove-all**. Clicking UPDATE fires **`POST …/product/{id}/update`** with body `{ quantity, variantId }` (NOT a `PUT …/product/{id}` — that mismatch is why an earlier `cy.wait` on the qty PUT timed out). That POST **is** stubbable: `commerceStub`'s `bagUpdate` route updates the line's quantity and replies with the recomputed bag, so ASOS re-renders the new qty + subtotal and clears the mask. → `BagPage.updateQuantity` selects the qty, asserts the select value, clicks UPDATE, then waits for `is-being-edited` to clear. Step 14 then verifies `subtotal = Σ(price × quantity)` for the genuinely-updated quantities (real non-uniform check); step 15 removes all (mask gone).
- **Honesty:** this is the bag stub's philosophy applied end-to-end — ASOS's genuine markup + JS, with only the un-runnable WAF write stubbed. It is **not** an emulation. Cost: it's **live-dependent** (needs the real save each run) so it leans on `runMode` retries, unlike a pure stub.

---

## Conventions / requirements (from the brief)

- Page Object Model: `cypress/pages/` (destinations) + `cypress/components/` (Header, MegaMenu, PriceFilter, ProductCard). Selectors are `static readonly` constants at the top of each class for one-place maintenance.
- **No `cy.wait(ms)`** — use `cy.intercept().as()` + `cy.wait('@alias')` and retry-ability (`.should()`). Only alias-waits exist (`@filtered` product-search, `@saveItem` savedlists POST).
- Screenshot-on-failure: `screenshotOnRunFailure: true` + an `afterEach` hook in `support/e2e.ts`.
- EUR pricing forced via cookies in `support/commands.ts` (`forceEurCurrency`) before `cy.visit`; session warm-up + browser-like headers in `BasePage.visitPath` / `warmUpSession` (warm-up injects nothing — see the HARD CONSTRAINT note).
- Test data (price range, product count, qty updates) lives in `cypress/fixtures/testData.json`, not hard-coded.

---

## Don't bother re-investigating (settled)

- Whether guest wishlist works → **yes** (anonymous token). Whether the bag *write* works in automation → **no** (WAF — must be stubbed). Whether steps 9–10 can run against ASOS's **real saved-page markup** → **yes** (done — the "Steps 9–10" block in `asos-women-journey.cy.ts`: live save + stub only the WAF write; real DOM + JS, no emulation). Whether to bypass Akamai → **no** (off-limits). An earlier emulated-document stub (`asos-saved-to-bag-stubbed.cy.ts` + `fixtures/saved-list.html`) was **retired 2026-06-20** once the real-markup spec was proven — don't re-add it.
- `_recon*.cy.ts` / a `cypress/recon/` dir / `recon-*.txt`/`_recon-output.json` at root are **throwaway** — delete any that reappear; they must not ship.
- Nothing is committed yet (fresh repo, everything staged for the first commit). Commit only when the user asks. New untracked files to add when committing: `cypress/e2e/asos-women-journey.cy.ts` (the single consolidated 1–15 spec), `cypress/support/commerceStub.ts`, `cypress/fixtures/bag.json`, `CLAUDE.md`, `docs/superpowers/`.
