import { HomePage } from '../pages/HomePage';
import { BestsellersPage } from '../pages/BestsellersPage';
import { SavedItemsPage } from '../pages/SavedItemsPage';

interface TestData {
  womenPath: string;
  priceRange: { min: number; max: number };
  productsToSave: number;
}

describe('ASOS Women — Bestsellers, Saved Items, and Bag validation', () => {
  const home = new HomePage();
  const plp = new BestsellersPage();
  const saved = new SavedItemsPage();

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

  it('Steps 1–3: navigates Women → Clothing → Bestsellers and shows products', () => {
    goToBestsellers();
  });

  // Kept as a strict src-change assertion per requirement. ASOS swaps the tile
  // to a second image via CSS :hover, which synthetic events can't trigger —
  // so this passes under real hover (headed: `npm run cy:open`), not headless.
  it('Step 4: hovering a product changes its image', () => {
    goToBestsellers();
    plp.verifyHoverChangesImage();
  });

  // Step 5 drives ASOS's custom drag slider; see PriceFilter for the headless
  // precision limitation.
  it('Steps 5–6: filters 40–400 EUR and all displayed prices are within range', () => {
    goToBestsellers();
    plp.priceFilter.setRange(data.priceRange.min, data.priceRange.max); // Step 5
    plp.assertAllPricesWithinRange(data.priceRange.min, data.priceRange.max); // Step 6
  });

  // Steps 7–8 — the guest wishlist flow. ASOS persists "Save for later" for an
  // anonymous customer (no sign-in): the save POSTs to the Saved Items API and
  // the items appear on /saved-lists/. This works in automation because
  // `chromeWebSecurity: false` lets ASOS's silent cross-origin OAuth complete and
  // mint the anonymous token the save SDK needs (see cypress.config.ts).
  it('Steps 7–8: save four products and confirm them in Saved Items (guest)', () => {
    goToBestsellers();

    // Step 7 — save four products (each waits on the Saved Items POST).
    plp.saveProducts(data.productsToSave);

    // Step 8 — open Saved Items via the heart icon and confirm four products.
    plp.header.openSavedItems();
    saved.assertLoaded();
    saved.assertContains(data.productsToSave);
  });

  // Steps 9–10 (move the saved items into the bag) run against ASOS's real
  // saved-lists markup in their own spec, `asos-saved-to-bag-live.cy.ts`: the live
  // guest save renders the genuine page, then only the Akamai-WAF-blocked bag
  // write is stubbed so ASOS's own JS completes the move. Steps 11–15 (the bag)
  // are likewise covered in `asos-bag-stubbed.cy.ts`. Both run with
  // `CYPRESS_STUB_COMMERCE=1` (`npm run cy:run:stub`).
});
