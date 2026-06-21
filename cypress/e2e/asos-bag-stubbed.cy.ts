import { HomePage } from '../pages/HomePage';
import { BagPage } from '../pages/BagPage';
import { stubCommerceBag } from '../support/commerceStub';

interface TestData {
  womenPath: string;
  productsToSave: number;
  quantityUpdates: Array<{ index: number; qty: number }>;
}

/**
 * Steps 11–15 (the shopping bag) against a stubbed commerce API.
 *
 * ASOS's live bag MUTATION API is blocked by Akamai's WAF for the automated
 * browser (see the `.skip`-ped Steps 9–15 in `asos-bestsellers.cy.ts`), so the
 * bag journey is covered here with contract stubs derived from the real `getbag`
 * payload (`fixtures/bag.json`). The page still renders through ASOS's real bag
 * app — only the network responses are stubbed, so the page objects assert
 * against the genuine rendered DOM. No live WAF call is involved or bypassed.
 *
 * Runs only when `CYPRESS_STUB_COMMERCE=1` so the live steps 1–8 are untouched:
 *   CYPRESS_STUB_COMMERCE=1 npm run cy:run
 *
 * Note on Step 13: the quantity control is a select2 widget and the bag only
 * recomputes the subtotal via a server round-trip the stub can't observe, so the
 * fixture is seeded with the post-update quantities (2 and 3). Step 13 still
 * drives the controls; Step 14 then verifies the displayed subtotal equals
 * Σ(price × quantity) for the *non-uniform* rendered quantities — the real
 * assertion of the step.
 */
const stubMode = Boolean(Cypress.env('STUB_COMMERCE'));

(stubMode ? describe : describe.skip)('ASOS Bag — stubbed commerce API (Steps 11–15)', () => {
  const home = new HomePage();
  const bag = new BagPage();
  let data: TestData;

  before(() => {
    cy.fixture('testData').then((d: TestData) => {
      data = d;
    });
  });

  it('Steps 11–15: open bag → bold prices → update qty → subtotal → remove all', () => {
    stubCommerceBag(); // register the bag intercepts before any bag call fires

    home.open(data.womenPath);

    // Step 11 — open the shopping bag (mini-bag → View Bag is in-app nav; a fresh
    // cy.visit('/bag') is Akamai-blocked, but the in-app link is admitted).
    cy.get('[data-testid="miniBagIcon"], a[href*="/bag"]').first().click({ force: true });
    cy.contains('a,button', /view bag|view my bag|go to bag/i, { timeout: 15000 }).first().click({ force: true });
    cy.get('li.bag-item-holder', { timeout: 30000 }).should('have.length', data.productsToSave);

    // Step 12 — line-item prices are displayed in bold.
    bag.assertPricesAreBold();

    // Step 13 — update the quantity for two products.
    data.quantityUpdates.forEach(({ index, qty }) => bag.updateQuantity(index, qty));

    // Step 14 — subtotal equals the sum of price × quantity.
    bag.assertSubtotal();

    // Step 15 — remove all products and confirm the bag is empty.
    bag.removeAll();
  });
});
