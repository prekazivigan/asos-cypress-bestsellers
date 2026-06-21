import { BasePage } from './BasePage';

/** The Saved Items (wishlist) page. */
export class SavedItemsPage extends BasePage {
  // Confirmed from the live Saved Items DOM: each saved product is an <li> that
  // contains a Size <select> (aria-label="Size"); the move-to-bag control is a
  // <button>Move to bag</button> and remove is <button aria-label="Delete">.
  // The component classes are hashed (productTile_*, toBagButton_*), so we anchor
  // on stable semantics/text instead.
  private static readonly ITEM = 'li:has(select[aria-label="Size"])';
  private static readonly SIZE_SELECT = 'select[aria-label="Size"]';
  private static readonly ADD_TO_BAG = 'button:contains("Move to bag")';
  // Size options ASOS keeps in the <select> but can't be added (e.g.
  // "XS - EU 32-34 - Out of stock"); these must be skipped when picking a size.
  private static readonly OUT_OF_STOCK = /out of stock/i;
  // The first <option> is a placeholder ("Select size") whose value is a sentinel
  // (e.g. "SIZE_PICKER_DEFAULT_VALUE"), NOT an empty string — so it must be
  // excluded explicitly or it gets picked and the "Move to bag" button stays
  // disabled. Real sizes carry a numeric variantId value.
  private static readonly SIZE_PLACEHOLDER = /select size|please select|choose|default/i;
  private static readonly EMPTY_MSG =
    /no saved items|haven.?t saved|nothing saved|saved list is empty/i;

  /** Step 8 — the wishlist page loaded (URL confirms the heart icon navigated). */
  assertLoaded(): void {
    cy.url({ timeout: 30000 }).should('match', /\/saved-lists/);
  }

  /** Step 8 — the page shows exactly `count` saved products. */
  assertContains(count: number): void {
    cy.get(SavedItemsPage.ITEM, { timeout: 30000 }).should('have.length', count);
  }

  /**
   * Step 9 — for every saved product: select a size, add it to the bag, and
   * verify the item is removed from the saved list afterwards. The list
   * shrinks each iteration, so we always act on the first remaining item.
   */
  addAllToBag(): void {
    cy.get(SavedItemsPage.ITEM)
      .its('length')
      .then((total) => {
        for (let i = 0; i < total; i++) {
          this.addFirstItemToBag(total - i);
        }
      });
  }

  private addFirstItemToBag(remaining: number): void {
    cy.get(SavedItemsPage.ITEM)
      .first()
      .within(() => {
        // Pick a random IN-STOCK size. ASOS keeps out-of-stock sizes in the
        // <select> (labelled "… - Out of stock"), and the first option is usually
        // a placeholder. Selecting an out-of-stock size flips the tile to "Size
        // out of stock" and replaces "Move to bag" with "See similar"/"Notify me"
        // — so we must skip the placeholder and any out-of-stock option. Probe the
        // item's own DOM with jQuery so an item without a select is a no-op.
        cy.root().then(($item) => {
          const $select = $item.find(SavedItemsPage.SIZE_SELECT).first();
          if (!$select.length) {
            return;
          }
          const options = $select.find('option').toArray() as unknown as HTMLOptionElement[];
          const inStock = options.filter((opt) => {
            const text = (opt.textContent || '').trim();
            return (
              // A real, selectable size: has a value, isn't the placeholder
              // (by sentinel value or text), isn't disabled, isn't out of stock.
              Boolean(opt.value) &&
              !opt.disabled &&
              !SavedItemsPage.SIZE_PLACEHOLDER.test(opt.value) &&
              !SavedItemsPage.SIZE_PLACEHOLDER.test(text) &&
              !SavedItemsPage.OUT_OF_STOCK.test(text)
            );
          });
          expect(inStock.length, 'in-stock sizes for the saved item').to.be.greaterThan(0);
          const choice = inStock[Math.floor(Math.random() * inStock.length)];
          // Select without force: the size <select> is a visible native control,
          // and a forced select can set the value without firing the change event
          // ASOS listens to — which would leave "Move to bag" disabled. (Scroll
          // alignment is 'center' via cypress.config.ts so the pick doesn't jump
          // the page under ASOS's sticky header.)
          cy.wrap($select).select(choice.value);
        });
        // Selecting an in-stock size enables the real "Move to bag" button
        // (out-of-stock shows "See similar" instead) but also re-renders the tile.
        // Wait for the button to settle as visible+enabled, then RE-QUERY and force
        // the click: splitting the query from the click and forcing it avoids the
        // "element detached during the actionability wait" race the re-render causes.
        cy.get(SavedItemsPage.ADD_TO_BAG).first().should('be.visible').and('not.be.disabled');
        cy.get(SavedItemsPage.ADD_TO_BAG).first().click({ force: true });
      });

    // Retry-ability: the item leaves the saved list once it's in the bag. This
    // is both the Step 9 verification AND the wait for the move to complete — no
    // guess at the add-to-bag endpoint's verb/path is needed.
    cy.get(SavedItemsPage.ITEM).should('have.length', remaining - 1);
  }

  /** Step 10 — the saved list is now empty. */
  assertEmpty(): void {
    cy.get(SavedItemsPage.ITEM).should('have.length', 0);
    // Best-effort copy check (see BagPage.assertEmpty): only assert the message
    // when ASOS renders one matching our pattern; length 0 is the real gate.
    cy.get('body').then(($body) => {
      if (SavedItemsPage.EMPTY_MSG.test($body.text())) {
        cy.contains(SavedItemsPage.EMPTY_MSG).should('be.visible');
      }
    });
  }
}
