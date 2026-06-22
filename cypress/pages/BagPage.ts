import { BasePage } from './BasePage';
import { parsePrice, calcSubtotal } from '../utils/price';

/** The shopping bag page. */
export class BagPage extends BasePage {
  // Confirmed from the live /bag DOM (Knockout-rendered): each line item is an
  // <li class="bag-item-holder">; the price is span.bag-item-price--current; each
  // row has a size <select> (1 option) and a quantity <select> (opts 1–10) — the
  // qty one is last; remove is button.bag-item-remove; the order subtotal carries
  // data-testid="bag-list-subtotal". Component classes are otherwise hashed.
  private static readonly ROW =
    'li.bag-item-holder, article[data-auto-id="bagItem"], [data-testid="bagListItem"]';
  private static readonly PRICE =
    '.bag-item-price--current, .bag-item-price, [data-auto-id="productPrice"]';
  private static readonly QTY = 'select.bag-item-quantity, select[data-testid="quantity"]';
  // Changing the qty puts the row into "edit" mode (the row gains `is-being-edited`
  // + a `bag-editing-mask-infront` overlay) and reveals a confirm UPDATE button —
  // which must be clicked to commit, or the row stays masked and greys the page.
  private static readonly UPDATE_BTN =
    'button.bag-item-edit-update, button[data-testid="updateQuantity"]';
  private static readonly EDITING_CLASS = 'is-being-edited';
  private static readonly SUBTOTAL =
    '[data-testid="bag-list-subtotal"], [data-auto-id="subtotal"]';
  // No CSS4 `i` flag — REMOVE_BTN is used inside jQuery `.find()` (Sizzle), which
  // rejects it. The confirmed hooks are exact-case anyway.
  private static readonly REMOVE_BTN =
    'button.bag-item-remove, button[aria-label="Delete this item"], button[aria-label*="Remove"], button[aria-label*="remove"]';
  private static readonly EMPTY_MSG =
    /your bag is empty|bag is empty|nothing in your bag|no items in your bag/i;

  /** Step 12 — every line-item price is rendered in bold (font-weight >= 700). */
  assertPricesAreBold(): void {
    // Iterate rows and scope the price lookup with `.find()` per row. A combined
    // `${ROW} ${PRICE}` string mis-resolves: CSS splits it on commas into
    // independent selectors, so it would match whole-row containers and any
    // page-wide price (e.g. the Total panel) instead of each line-item price.
    cy.get(BagPage.ROW)
      .should('have.length.gt', 0)
      .each(($row) => {
        cy.wrap($row)
          .find(BagPage.PRICE)
          .first()
          .should(($el) => {
            const weight = parseInt($el.css('font-weight'), 10);
            expect(weight, `font-weight of "${$el.text().trim()}"`).to.be.gte(700);
          });
      });
  }

  /** Step 13 — set the quantity for the line item at `index`, on the bag. */
  updateQuantity(index: number, qty: number): void {
    // Scope to the Nth row, then `.find()` its quantity select. The control is a
    // select2 widget whose native <select> is visually hidden, so `force: true`
    // is required; select2 propagates the change to ASOS's bag-update handler.
    cy.get(BagPage.ROW).eq(index).find(BagPage.QTY).first().select(`${qty}`, { force: true });
    cy.get(BagPage.ROW).eq(index).find(BagPage.QTY).first().should('have.value', `${qty}`);

    // Changing the qty reveals a confirm UPDATE button and masks the row. CLICK IT
    // to commit: ASOS POSTs `.../product/{id}/update` (stubbed), then re-renders the
    // row with the new quantity + recomputed subtotal and clears the mask. Without
    // this the row stays "is-being-edited", greying the page and blocking remove-all.
    cy.get(BagPage.ROW).eq(index).find(BagPage.UPDATE_BTN).first().click({ force: true });
    // Wait for the commit to land: the edit mask clears and the qty sticks.
    cy.get(BagPage.ROW).eq(index).should('not.have.class', BagPage.EDITING_CLASS);
    cy.get(BagPage.ROW).eq(index).find(BagPage.QTY).first().should('have.value', `${qty}`);
  }

  /**
   * Step 14 — the displayed Subtotal equals the sum of price x qty over all
   * line items (computed independently from the DOM).
   */
  assertSubtotal(): void {
    // Retry-safe: recompute Σ(price × qty) from the rows and compare to the
    // displayed subtotal inside a `.should()` callback, so the read self-heals
    // while the page re-renders after the Step 13 quantity changes. `.first()`
    // pins the subtotal to one element (the selector may match more than one,
    // and jQuery `.text()` would otherwise concatenate them).
    cy.get(BagPage.SUBTOTAL)
      .first()
      .should(($subtotal) => {
        const items: Array<{ price: number; qty: number }> = [];
        cy.$$(BagPage.ROW).each((_, row) => {
          const $row = Cypress.$(row);
          const price = parsePrice($row.find(BagPage.PRICE).first().text());
          const qtyVal = $row.find(BagPage.QTY).first().val();
          const qty = qtyVal ? parseInt(String(qtyVal), 10) : 1;
          items.push({ price, qty });
        });
        const expected = calcSubtotal(items);
        expect(parsePrice($subtotal.text()), 'subtotal').to.be.closeTo(expected, 0.01);
      });
  }

  /** Step 15 — remove every line item and confirm the bag is empty. */
  removeAll(): void {
    cy.get(BagPage.ROW)
      .its('length')
      .then((count) => {
        for (let i = 0; i < count; i++) {
          cy.get(BagPage.ROW).first().find(BagPage.REMOVE_BTN).first().click({ force: true });
          // Retry-ability waits for the removal round-trip — one fewer row each
          // pass — without guessing the remove endpoint's verb/path.
          cy.get(BagPage.ROW).should('have.length', count - i - 1);
        }
      });
    this.assertEmpty();
  }

  /** Confirm the empty-bag state. Internal — only `removeAll()` calls it. */
  private assertEmpty(): void {
    cy.get(BagPage.ROW).should('have.length', 0);
    // Best-effort copy check: only assert the empty-state message when ASOS
    // actually renders one matching our pattern, so unconfirmed copy can't fail
    // a genuinely empty bag. The length-0 check above is the authoritative gate.
    cy.get('body').then(($body) => {
      if (BagPage.EMPTY_MSG.test($body.text())) {
        cy.contains(BagPage.EMPTY_MSG).should('be.visible');
      }
    });
  }
}
