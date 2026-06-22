import { HomePage } from '../pages/HomePage';
import { BestsellersPage } from '../pages/BestsellersPage';
import { SavedItemsPage } from '../pages/SavedItemsPage';
import { BagPage } from '../pages/BagPage';
import { ProductCard } from '../components/ProductCard';
import { stubCommerceBag, setCapturedProducts } from '../support/commerceStub';

interface TestData {
  womenPath: string;
  priceRange: { min: number; max: number };
  productsToSave: number;
  quantityUpdates: Array<{ index: number; qty: number }>;
}

/**
 * The full ASOS Women journey, steps 1–15, in one ordered spec.
 *
 * Steps 1–8 run fully LIVE against https://www.asos.com (nav, hover image-swap,
 * price filter, guest wishlist) and run in BOTH modes.
 *
 * Steps 9–15 touch ASOS's commerce bag API, whose MUTATION endpoints are
 * Akamai-WAF-blocked for the automated browser (see CLAUDE.md / TEST-DOCUMENTATION
 * §2). They therefore run only under stub mode and are wrapped in `describe`s that
 * become `describe.skip` without it:
 *   - Steps 9–10: ASOS's REAL server-rendered saved-lists markup (driven by a live
 *     guest save), with only the WAF-blocked bag write (+ savedlists PATCH/DELETE)
 *     stubbed so ASOS's own JS performs the move. Live-dependent → leans on
 *     `runMode` retries.
 *   - Steps 11–15: ASOS's real bag app fed contract stubs from the real `getbag`
 *     payload (`fixtures/bag.json`). No live WAF call is involved or bypassed.
 *
 * Enable steps 9–15 with `CYPRESS_STUB_COMMERCE=1` (`npm run cy:run:stub`).
 */
const stubMode = Boolean(Cypress.env('STUB_COMMERCE'));
const stubDescribe = stubMode ? describe : describe.skip;

describe('ASOS Women — full Bestsellers → Saved Items → Bag journey (Steps 1–15)', () => {
  const home = new HomePage();
  const plp = new BestsellersPage();
  const saved = new SavedItemsPage();
  const bag = new BagPage();

  let data: TestData;

  before(() => {
    cy.fixture('testData').then((d: TestData) => {
      data = d;
    });
  });

  /** Reach the Bestsellers PLP (steps 1–3 worth of navigation). */
  const goToBestsellers = () => {
    home.open(data.womenPath); // Step 1 + Step 2 warm-up + cookies
    home.menu.openBestsellers(); // Step 2
    plp.assertLoaded(); // Step 3
  };

  // ───────────────────────── Steps 1–8 — live (both modes) ─────────────────────

  // Steps 1–8 run as ONE ordered test so the (expensive, live) Women → Bestsellers
  // navigation happens just ONCE for the whole live journey instead of once per
  // step. `testIsolation` stays on, so each top-level test is still isolated — the
  // stub-gated 9–10 / 11–15 blocks below are unaffected and `runMode` retries still
  // re-run this block cleanly as a self-contained unit.
  it('Steps 1–8: navigate → hover image-swap → filter 40–400 → save 4 → Saved Items (live, guest)', () => {
    // Steps 1–3 — navigate Women → Clothing → Bestsellers; PLP shows products.
    goToBestsellers();

    // Step 4 — hovering a product swaps its image. ASOS does this via CSS :hover,
    // which synthetic events can't trigger, so it relies on real (CDP) hover under
    // headed Chrome (`npm run cy:run` / `cy:open`), not headless. Timing-flaky →
    // this is why the suite keeps `runMode` retries.
    plp.verifyHoverChangesImage();

    // Steps 5–6 — filter to 40–400 EUR (keyboard-driven slider) and assert every
    // displayed price is within range. The filter stays applied for the save below,
    // so step 7 saves from the filtered results (a realistic ordering).
    plp.priceFilter.setRange(data.priceRange.min, data.priceRange.max); // Step 5
    plp.assertAllPricesWithinRange(data.priceRange.min, data.priceRange.max); // Step 6

    // Steps 7–8 — the guest wishlist flow. ASOS persists "Save for later" for an
    // anonymous customer (no sign-in): each save POSTs to the Saved Items API and
    // the items appear on /saved-lists/. This works in automation because
    // `chromeWebSecurity: false` lets ASOS's silent cross-origin OAuth complete and
    // mint the anonymous token the save SDK needs (see cypress.config.ts).
    plp.saveProducts(data.productsToSave); // Step 7 — each save waits on the savedlists POST
    plp.header.openSavedItems(); // Step 8 — open Saved Items via the heart icon
    saved.assertLoaded();
    saved.assertContains(data.productsToSave);
  });

  // ─────────── Steps 9–15 — move saved items to bag, then manage & empty it ──────

  // One continuous, stub-gated journey: do the live guest save so ASOS's REAL
  // server-rendered saved page renders the four items, move them into the bag
  // (steps 9–10 — only the WAF-blocked write is stubbed), then open THAT SAME bag
  // and run the bag steps on it (11–15). The move write adds each product with its
  // catalog quantity (2,3,1,1), so the bag holds 4 products totalling 7 units. A
  // live qty change in the bag fires no stubbable network call (the recompute is a
  // WAF-blocked round-trip), so step 13 re-applies those quantities against the
  // already-consistent bag and step 14 verifies the real non-uniform subtotal. Only
  // the un-runnable WAF network is stubbed; the saved page and bag app are ASOS's
  // genuine rendered DOM + JS throughout.
  stubDescribe('Steps 9–15 — move saved items to bag, then manage & empty the bag', () => {
    it('Steps 9–15: move 4 saved → bag → bold prices → update qty → subtotal → remove all', () => {
      // Empty bag seeded before any bag call; the move write fills it one product at
      // a time (each keeping its catalog quantity). Only the WAF-blocked bag write
      // (POST .../products/save) + bag reads are stubbed — ASOS's own saved page +
      // bag app drive the rest.
      stubCommerceBag({ startEmpty: true });

      // Each "Move to bag" also PATCHes the savedlists item; stub those to a clean
      // 204 so the optimistic row-removal stays deterministic. (Step 7's save POST is
      // a different method and is untouched.)
      cy.intercept('PATCH', '**/savedlists/**', { statusCode: 204, body: '' }).as('savedPatch');
      cy.intercept('DELETE', '**/savedlists/**', { statusCode: 204, body: '' });

      // Open the stubbed bag via the admitted in-app path: women page → mini-bag →
      // "View Bag". NB: the SAVED page's mini-bag is a full-nav <a href="/bag"> that
      // renders the REAL (empty) bag, so route through the women page instead.
      const openBag = () => {
        home.open(data.womenPath);
        cy.get('[data-testid="miniBagIcon"], a[href*="/bag"]').first().click({ force: true });
        cy.contains('a,button', /view bag|view my bag|go to bag/i, { timeout: 15000 }).first().click({ force: true });
        cy.get('li.bag-item-holder', { timeout: 30000 }).should('have.length', data.productsToSave);
      };

      // Steps 1–8 setup (live): reach Bestsellers, save four, open the REAL saved page.
      home.open(data.womenPath);
      home.menu.openBestsellers();
      plp.assertLoaded();
      plp.saveProducts(data.productsToSave);

      // Capture the 4 products we just saved (name / current price / image from the
      // PLP tiles) and feed them to the bag stub, so the stubbed bag renders THESE
      // real items instead of the bag.json placeholders — the bag mirrors the
      // wishlist. (Falls back to the fixture values per field if a tile can't be read.)
      const captured: Array<{ name?: string; price?: number; image?: string }> = [];
      cy.get(ProductCard.TILE)
        .then(($tiles) => {
          for (let i = 0; i < data.productsToSave; i++) {
            const $t = $tiles.eq(i);
            const $price = $t.find(ProductCard.PRICE).first();
            const label = ($price.attr('aria-label') || $price.text() || '').replace(/\s+/g, ' ').trim();
            const name =
              (label.split(/,\s*(?:Original price|current price)/i)[0] || '').trim() ||
              $t.find('p').first().text().trim() ||
              undefined;
            const norm = label.replace(/,/g, '');
            const pm =
              norm.match(/current price[^\d€£$]*[€£$]?\s*(\d+(?:\.\d+)?)/i) ||
              norm.match(/[€£$]\s?(\d+(?:\.\d+)?)/);
            const price = pm ? parseFloat(pm[1]) : undefined;
            const rawImg = $t.find('img').first().attr('src') || '';
            const image = rawImg
              ? rawImg.replace(/^https?:\/\//, '').replace(/^\/\//, '').split('?')[0]
              : undefined;
            captured.push({ name, price, image });
          }
        })
        .then(() => setCapturedProducts(captured));

      plp.header.openSavedItems();
      saved.assertLoaded();
      saved.assertContains(data.productsToSave);

      // Step 9 — size + move each saved item to the bag; each row leaves the list as
      // the stubbed bag write resolves (the list-shrink is the async wait).
      saved.addAllToBag();

      // Step 10a — the saved list is now empty.
      saved.assertEmpty();

      // Step 10b — all four items were POSTed to the bag write (the exact WAF-blocked
      // call the stub fulfils). This is the move verification.
      cy.get('@bagMove.all').should('have.length', data.productsToSave);

      // Step 11 — open the bag we just filled: the 4 moved products, each at qty 1,
      // so the bag shows the SAME items as the wishlist with a header count of 4.
      openBag();

      // The bag mirrors the wishlist — every line is a product we actually saved.
      cy.get('li.bag-item-holder').then(($rows) => {
        const bagText = $rows.text().toLowerCase();
        captured.forEach((p) => {
          if (p.name) {
            expect(bagText, `bag shows wishlisted item "${p.name.slice(0, 40)}"`).to.include(
              p.name.toLowerCase().slice(0, 25),
            );
          }
        });
      });

      // Step 12 — line-item prices are displayed in bold.
      bag.assertPricesAreBold();

      // Step 13 — update the quantity for two products ON THE BAG. `updateQuantity`
      // drives the bag's qty control AND clicks the row's UPDATE button to commit:
      // ASOS POSTs `.../product/{id}/update` (stubbed), re-renders the row with the
      // new quantity + recomputed subtotal, and clears the edit mask. (The wishlist
      // only ever sets size.)
      data.quantityUpdates.forEach(({ index, qty }) => bag.updateQuantity(index, qty));

      // Step 14 — subtotal equals Σ(price × quantity) for the now-updated quantities.
      bag.assertSubtotal();

      // Step 15 — remove all products and confirm the bag is empty.
      bag.removeAll();
    });
  });
});
