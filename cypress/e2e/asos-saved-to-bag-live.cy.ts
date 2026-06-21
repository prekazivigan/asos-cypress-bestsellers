import { HomePage } from '../pages/HomePage';
import { BestsellersPage } from '../pages/BestsellersPage';
import { SavedItemsPage } from '../pages/SavedItemsPage';
import { stubCommerceBag } from '../support/commerceStub';

interface TestData {
  womenPath: string;
  productsToSave: number;
}

const stubMode = Boolean(Cypress.env('STUB_COMMERCE'));

(stubMode ? describe : describe.skip)('ASOS Saved Items → Bag (Steps 9–10) — real page, stubbed move', () => {
  const home = new HomePage();
  const plp = new BestsellersPage();
  const saved = new SavedItemsPage();
  let data: TestData;

  before(() => {
    cy.fixture('testData').then((d: TestData) => {
      data = d;
    });
  });

  it('Steps 9–10: move four saved items to the bag (ASOS markup, stubbed bag write)', () => {
    // Stub the commerce bag (empty) BEFORE any bag call fires. The only thing
    // mocked is the WAF-blocked bag write (POST .../products/save) plus the bag
    // reads; ASOS's own server-rendered saved-lists page renders live and drives
    // the move client-side (proven by recon to update optimistically — the item
    // leaves the list with no reload).
    stubCommerceBag({ startEmpty: true });

    // Each "Move to bag" also PATCHes the savedlists item (to drop it from the
    // saved list). That call isn't WAF-blocked, but letting four rapid real
    // PATCHes through is unreliable, so stub them to a clean 204 — this keeps the
    // optimistic row-removal deterministic. (The save POST in step 7 is a
    // different method and is untouched.)
    cy.intercept('PATCH', '**/savedlists/**', { statusCode: 204, body: '' }).as('savedPatch');
    cy.intercept('DELETE', '**/savedlists/**', { statusCode: 204, body: '' });

    // Live steps 1–8: reach Bestsellers, save four, open the REAL Saved Items page.
    home.open(data.womenPath);
    home.menu.openBestsellers();
    plp.assertLoaded();
    plp.saveProducts(data.productsToSave);
    plp.header.openSavedItems();
    saved.assertLoaded();
    saved.assertContains(data.productsToSave);

    // Step 9 — size + move each saved item to the bag; the row leaves the list as
    // the stubbed bag write resolves (the list-shrink assertion is the async wait).
    saved.addAllToBag();

    // Step 10a — the saved list is now empty.
    saved.assertEmpty();

    // Step 10b — confirm all four items were moved INTO the bag. ASOS's saved page
    // fires one bag-write (POST .../products/save) per move — the exact call the
    // WAF blocks live — which the stub fulfils. The header badge can't be used: it
    // is server-rendered from the REAL bag, and the stubbed write never fills it
    // server-side. So assert the four bag-writes fired (each item moved to the bag);
    // the saved list emptying above already gates on each write succeeding.
    cy.get('@bagMove.all').should('have.length', data.productsToSave);
  });
});
