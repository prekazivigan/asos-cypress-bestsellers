# ASOS Women — Cypress + TypeScript E2E

End-to-end automation of the **ASOS Women → Bestsellers → Saved Items → Bag**
journey, written in **Cypress + TypeScript** using the **Page Object Model**.

> Mini-project requirements: built-in Mocha/Chai runner, Page Object Model,
> `cy.should` / `expect` assertions, retry-ability + `cy.intercept()` for
> waiting on network activity (no `cy.wait(ms)`), screenshot-on-failure, and an
> optional `cypress-mochawesome-reporter` HTML report.

---

## Prerequisites

- Node.js 20+ (`.nvmrc` provided — `nvm use`)
- Google Chrome (the spec runs in Chrome by default)

## Setup

```bash
npm install
```

## Running the tests

The suite runs **headed** by default and uses `cypress-real-events` for genuine
CDP hover/drag (required for the hover image-swap and the price slider).

```bash
# Interactive runner (great for debugging selectors against the live site)
npm run cy:open

# Headed run (default) — opens a real Chrome window. Every run writes a
# self-contained Mochawesome report to cypress/reports/index.html.
npm run cy:run

# Headed run + the stub-gated steps 9–15 block (move saved → bag → manage → empty)
npm run cy:run:stub

# Headless escape hatch (Steps 4 & 5 need real input, so prefer headed)
npm run cy:run:headless
```

Latest runs:

- **`npm run cy:run`** (live): **1 passing, 1 pending, 0 failing** (the one passing test is the consolidated steps 1–8 live journey; the pending one is the stub-gated steps 9–15 block).
- **`npm run cy:run:stub`** (live + stubs): **2 passing, 0 pending, 0 failing** — one test for steps 1–8, one for the continuous steps 9–15; the fullest green run, use this for the report.

All 15 steps live in one ordered spec, `cypress/e2e/asos-women-journey.cy.ts`
(steps 1→15 in declaration order). The default-run "pending" is its single
stub-gated block — the **Steps 9–15** `describe` (move the saved items into the
bag, then manage & empty that same bag) — which is `describe.skip` until
`STUB_COMMERCE=1`. The stub run promotes it to passing, leaving nothing pending.

Steps **1–8 pass live** — including the full **guest** wishlist (save four →
Saved Items shows four), with no sign-in. That works because `chromeWebSecurity:
false` lets ASOS mint the anonymous OAuth token its Saved Items SDK needs (a
silent cross-origin flow the default same-origin policy otherwise breaks). This
is standard cross-origin test config, **not** bot-detection evasion.

The live bag mutation `POST /api/commerce/bag/…` is refused by ASOS's Akamai WAF
for the automated browser (a **403 “Access Denied”**, even with the same valid
anonymous token the wishlist API accepts) — an ASOS-side anti-automation barrier,
not a defect. So steps 9–15 run as **one continuous, stub-gated journey** — the
**Steps 9–15** block in `cypress/e2e/asos-women-journey.cy.ts` — with only the
un-runnable WAF network stubbed:

- **Steps 9–10 — move the saved items into the bag, against ASOS's real
  saved-lists markup.** A **live** guest save makes ASOS's genuine server-rendered
  saved page render the four items, then **only** the Akamai-WAF-blocked bag write
  (`POST .../products/save`) — plus the savedlists PATCH/DELETE (for deterministic
  row removal) and the bag reads — is stubbed. ASOS's **own JavaScript** drives the
  move (select a size, click "Move to bag", optimistic row removal). Step 10 is
  verified by the four bag-write calls firing (`@bagMove`) and the saved list
  emptying. **The bag mirrors the wishlist:** the four real saved products
  (name/price/image) are captured from the listing and rendered in the stubbed bag,
  each at quantity 1 — so the bag shows the *same* items you wishlisted, count 4.
- **Steps 11–15 — manage and empty that same bag.** The bag of moved items is
  opened (women page → mini-bag → "View Bag") and the real `BagPage` methods assert
  against ASOS's **genuine rendered bag DOM** — bold prices, quantity, subtotal
  math, remove-all — fed the stubbed data. No live WAF call is involved or bypassed.
  *Quantity & subtotal:* the bag opens at count 4 (each moved item qty 1). Step 13
  updates two quantities **on the bag**: it changes the qty select **and clicks the
  row's UPDATE button** to commit. ASOS then POSTs `.../product/{id}/update` (stubbed),
  re-renders the row with the new quantity + recomputed subtotal, and clears the row's
  edit mask (count → 7). Clicking UPDATE is essential — without it the row stays masked
  and greys the page. Step 14 then verifies `subtotal = Σ(price × quantity)` for the
  updated quantities. (The wishlist, by contrast, only ever sets size.)

*Honesty note:* this block is **live-dependent** — it needs the real guest save on
each run, so it relies on the config's `runMode: 2` retries rather than being a
pure deterministic stub. The only thing still un-runnable is the fully-live bag
write, and that is legitimately stubbed — it is **not** an emulation.

Stub run: **2 passing** (steps 1–8 live + the continuous steps 9–15), 0 pending.

A live green run for steps 9–15 was **deliberately not pursued**, because the
only route to it is defeating ASOS's Akamai bot protection — circumventing a
third party's security control on a site we don't own, which is out of scope for
this exercise. Contract-stubbing steps 11–15 is the correct, honest response. The
full reasoning — what works as a guest, what the WAF blocks, why steps 9–10 are a
dead end, why stubbing is right, and the line we did not cross — is in
[§2 of the test documentation](docs/TEST-DOCUMENTATION.md#2-the-asos-waf-boundary--why-steps-915-dont-run-live-and-why-stubbing-is-correct).

Screenshots for failed tests are saved under `cypress/screenshots/`.

---

## Project structure

```
asos-cypress-bestsellers/
├── cypress/
│   ├── e2e/
│   │   └── asos-women-journey.cy.ts      # all 15 steps, one ordered spec:
│   │                                     #   steps 1–8  live (nav, hover, price filter, guest save) — one it
│   │                                     #   steps 9–15 move saved → bag → manage → empty, one continuous it
│   │                                     #            (live save + real markup; only the WAF bag write stubbed; STUB_COMMERCE=1)
│   ├── pages/                       # full-page objects
│   │   ├── BasePage.ts              # shared visit/wait + global Header
│   │   ├── HomePage.ts
│   │   ├── BestsellersPage.ts
│   │   ├── SavedItemsPage.ts
│   │   └── BagPage.ts
│   ├── components/                  # reusable widgets (component objects)
│   │   ├── MegaMenu.ts              # Clothing → Bestsellers
│   │   ├── Header.ts                # wishlist (Saved Items) link
│   │   ├── PriceFilter.ts           # 40–400 EUR facet
│   │   └── ProductCard.ts           # tile: image swap, price, save
│   ├── support/
│   │   ├── commands.ts              # forceEurCurrency(), acceptCookies()
│   │   ├── commerceStub.ts          # stateful bag-API stub (add/qty/remove) for steps 9–15
│   │   └── e2e.ts                   # global hooks + afterEach screenshot
│   ├── fixtures/
│   │   ├── testData.json            # price range, product count, qty updates
│   │   └── bag.json                 # bag stub fixture (from the real getbag payload)
│   └── utils/
│       └── price.ts                 # price parsing + subtotal math
├── docs/
│   └── TEST-DOCUMENTATION.md        # per-step docs + reasoning for each approach
├── cypress.config.ts
├── tsconfig.json
├── package.json
└── README.md
```

---

> 📘 For the reasoning behind every step and design choice, see
> [`docs/TEST-DOCUMENTATION.md`](docs/TEST-DOCUMENTATION.md).

## Scenario coverage (15 steps)

| # | Step | Where | Technique |
|---|------|-------|-----------|
| 1 | Navigate to `/women/` | `HomePage.open` | `forceEurCurrency` cookies + `cy.visit` + `acceptCookies` |
| 2 | Clothing → Bestsellers | `MegaMenu.openBestsellers` | hover + click, `intercept` PLP |
| 3 | PLP shown & not empty | `BestsellersPage.assertLoaded` | grid visible + tile count `> 0` |
| 4 | Hover changes image | `ProductCard.verifyHoverChangesImage` | capture `src`, `realHover`, `should('not.eq')` |
| 5 | Price filter 40–400 EUR | `PriceFilter.setRange` | keyboard-driven slider (arrow keys, no number inputs) + `intercept` filtered results |
| 6 | Prices within range | `BestsellersPage.assertAllPricesWithinRange` | parse each price, `expect.within` |
| 7 | Save 4 products | `BestsellersPage.saveProducts` | click save, `intercept` save API |
| 8 | Open Saved, confirm 4 | `Header.openSavedItems` + `SavedItemsPage.assertContains` | `have.length` |
| 9 | Size → bag → leaves list | `SavedItemsPage.addAllToBag` | ASOS's real saved markup + JS; pick random in-stock size, "Move to bag", optimistic row removal; only the bag write stubbed (Steps 9–15 block) |
| 10 | Saved empty + bag write fired | `SavedItemsPage.assertEmpty` + `@bagMove` | empty state + assert the 4 bag-write calls fired (badge is server-rendered, not asserted) |
| 11 | Open the moved bag (mirrors wishlist, count 4) | Steps 9–15 block (inline) | women page → mini-bag icon → "View Bag"; assert each line is a wishlisted item |
| 12 | Prices bold | `BagPage.assertPricesAreBold` | `font-weight >= 700` |
| 13 | Update qty on 2 items (on the bag) | `BagPage.updateQuantity` | set qty select to 2 & 3, click the row's **UPDATE** button to commit (stubbed `…/product/{id}/update`), wait for the edit mask to clear |
| 14 | Subtotal correct | `BagPage.assertSubtotal` | Σ price×qty vs displayed, `closeTo` |
| 15 | Remove all, bag empty | `BagPage.removeAll` | loop remove + empty state |

> **Mode:** steps **1–8 run live** ✅; steps **9–15 run as one continuous block**
> ✅ — the live guest save renders the genuine SSR saved page, ASOS's own JS moves
> the 4 items into the bag (only the WAF-blocked bag write stubbed), then steps
> 11–15 run on that same bag (`npm run cy:run:stub`). See
> [§2 of the test documentation](docs/TEST-DOCUMENTATION.md#2-the-asos-waf-boundary--why-steps-915-dont-run-live-and-why-stubbing-is-correct)
> for why.

---

## Design decisions

- **Page Object Model + component objects.** Pages model destinations; the
  header, mega-menu, price filter and product card are reused across pages, so
  they are modelled as components.
- **Selector strategy.** ASOS ships hashed CSS-module class names that change on
  every deploy. Every selector targets stable hooks instead —
  `data-testid`, `data-auto-id`, `aria-label`, `href`, or accessible
  role + text (`cy.contains`). Selectors are declared as `static readonly`
  constants at the top of each page/component for one-place maintenance.
- **Waiting.** No `cy.wait(ms)`. Network-driven steps use
  `cy.intercept(...).as(alias)` + `cy.wait('@alias')`, and UI assertions rely on
  Cypress retry-ability (`should`) to poll until the DOM settles.
- **EUR pricing.** `forceEurCurrency()` sets ASOS country/currency cookies
  before `cy.visit` so prices render in EUR deterministically (no flaky
  country-selector clicking).
- **Guest session / `chromeWebSecurity: false`.** ASOS persists the guest
  wishlist for an *anonymous customer*, authorising it with an anonymous OAuth
  token minted via a silent **cross-origin** flow on `my.asos.com`. The default
  same-origin policy makes that flow loop and never complete, so the token never
  lands and guest saves don't persist. Disabling web security lets it complete —
  required for the Saved Items steps. The save then waits on the real Saved Items
  `POST` (`cy.intercept`), not just the optimistic button toggle.
- **Screenshots on failure.** `screenshotOnRunFailure: true` **and** an
  `afterEach` hook in `support/e2e.ts`, covering both run and open modes.
- **Retries.** `runMode: 2` to absorb ASOS network jitter without hiding genuine
  failures (`openMode: 0`).

---

## Known limitations / notes for the reviewer

ASOS is a heavily protected, frequently-changing commercial site, so a few
realities are worth calling out:

1. **Anti-bot — and the line this suite does not cross.** ASOS sits behind
   Akamai bot protection. The bag *mutation* API (`POST /api/commerce/bag/…`) is
   refused with a `403 “Access Denied”` for the automated browser, even with the
   same valid anonymous token the wishlist API accepts. A live green run for the
   bag steps would require **defeating** that protection — circumventing a third
   party's security control on a site we don't own — which is **deliberately out
   of scope**. No TLS/JA3 spoofing, `sensor.js`/`_abck` forging, captured-cookie
   or token replay, residential-proxy laundering, or `navigator.webdriver`
   hiding is used. Only honest config (realistic UA, standard headers incl. an
   explicit `X-Cypress-Test: true`, `chromeWebSecurity: false`, real CDP events,
   and API **stubbing**) — none of which changes how ASOS fingerprints the
   browser. Full rationale:
   [§2.5 of the test documentation](docs/TEST-DOCUMENTATION.md#25-the-line-we-did-not-cross--and-why).
2. **Selectors are best-effort and centralised.** The `data-*` hooks here match
   ASOS's structure at time of writing. If ASOS has shifted an attribute, update
   the single `static readonly` constant in the relevant page/component — no
   test-body changes needed. Use `npm run cy:open` + DevTools to confirm the
   live `data-testid`/`data-auto-id` values and intercept URLs.
3. **Guest wishlist works live; only the WAF-blocked bag write is stubbed.**
   Saving to the wishlist persists for an anonymous customer, so steps 7–8 pass as
   a guest (live). Steps 9–15 then run as **one continuous block** (`npm run
   cy:run:stub`): the live guest save makes ASOS's **real saved-page markup** render
   the four items, ASOS's own JS moves them into the bag (**only** the WAF-blocked
   bag write, plus the savedlists PATCH/DELETE and bag reads, stubbed), and steps
   11–15 then assert against that same bag's genuine rendered DOM (bold prices,
   quantity, subtotal, remove-all). It is no longer an `it.skip` or an emulation.
   Being live-dependent, it relies on the config's `runMode: 2` retries. See
   [§2 of the test documentation](docs/TEST-DOCUMENTATION.md#2-the-asos-waf-boundary--why-steps-915-dont-run-live-and-why-stubbing-is-correct).

---

## Delivery

```bash
# create the GitHub repo and push (requires the gh CLI, or push to an existing remote)
gh repo create asos-cypress-bestsellers --private --source=. --remote=origin --push

# or with an existing remote
git remote add origin <your-repo-url>
git push -u origin main
```

Then email the repository link (and, optionally, the generated
`cypress/reports/index.html`) as requested in the assignment.
