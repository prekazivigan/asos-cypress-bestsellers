/**
 * A single product tile on a listing page, plus the helpers needed to act on
 * the grid of tiles (read prices, verify the hover image swap, save to
 * wishlist). Selectors target ASOS's `data-auto-id` / `data-testid` hooks.
 */
export class ProductCard {
  // ASOS tiles are <li id="product-{id}"> containing a product-detail (`/prd/`)
  // link — both far more stable than the hashed `productTile_*` class names.
  static readonly TILE =
    'li[id^="product-"], article[data-auto-id="productTile"], [data-testid="productTile"], li:has(a[href*="/prd/"])';
  // Price is exposed on an aria-label ("...current price: €59.99") rather than
  // a data-testid, so target that instead of the hashed price span class.
  // NB: no CSS4 `i` flag — these are used inside jQuery `.find()` (Sizzle),
  // which doesn't support it; the real attributes are already lower-case/exact.
  static readonly PRICE =
    '[aria-label*="current price"], [data-auto-id="productTilePrice"]';
  // Confirmed from live DOM: <button data-testid="saveForLater"
  // aria-label="Save for later">. data-testid leads (most stable — immune to
  // copy/localization/A-B); aria-label kept as fallback. No CSS4 `i` flag — this
  // is used inside jQuery `.find()` (Sizzle), which rejects it.
  static readonly SAVE_BTN =
    'button[data-testid="saveForLater"], button[aria-label="Save for later"], button[aria-label*="Save"]';

  /** All product tiles currently in the grid. */
  static all(): Cypress.Chainable<JQuery<HTMLElement>> {
    return cy.get(ProductCard.TILE);
  }

  /** Save the tile at `index` to the wishlist, waiting for the save to persist. */
  static saveByIndex(index: number): void {
    // The guest save persists via a POST to the Saved Items API (confirmed
    // endpoint: /api/customer/savedlists/.../items). A real (CDP) hover + click
    // fires ASOS's React handler reliably.
    cy.intercept('POST', '**/savedlists/**').as('saveItem');

    const tile = () => ProductCard.all().eq(index);

    // `scrollBehavior: 'center'` brings the tile to the MIDDLE of the viewport
    // before the real hover + click. The previous `scrollIntoView()` aligned it to
    // the TOP, which parked the Save button under ASOS's sticky header — so the
    // real click landed on the header, fired no save POST, and timed out the wait
    // (the flake we hit). Centering also stops the page visibly jumping to the top
    // before every save: the first-row tiles share one position, so the grid
    // settles after the first save and holds steady for the rest.
    tile().realHover({ scrollBehavior: 'center' });
    tile().find(ProductCard.SAVE_BTN).first().realClick({ scrollBehavior: 'center' });

    // Harden: confirm the click actually landed by waiting (retry-able) for the
    // tile's optimistic "saved" toggle, THEN confirm the server persisted it. If a
    // click ever misses, this now fails fast with a clear message instead of a
    // cryptic `@saveItem` wait-timeout — and the centered click means it shouldn't.
    tile()
      .find('button')
      .should(($btns) => {
        const saved = [...$btns].some(
          (b) =>
            b.getAttribute('aria-pressed') === 'true' ||
            /saved/i.test(b.getAttribute('aria-label') ?? ''),
        );
        expect(saved, 'product tile toggled to its saved state').to.be.true;
      });
    cy.wait('@saveItem').its('response.statusCode').should('be.lt', 400);
  }

  /**
   * Verify hovering the first tile swaps its image to the alternate shot.
   * Uses retry-ability: the `should('not.eq', ...)` polls until the src
   * changes (or times out).
   */
  static verifyHoverChangesImage(): void {
    // ASOS tiles hold two <img>s: the default (view 1) and an alternate
    // (view 2). On hover the alternate is revealed — its `display` flips from
    // `inline` to `block` (and it gains a `show_*` class). We use a real (CDP)
    // hover so CSS :hover actually fires, then assert that change.
    const firstTile = () => ProductCard.all().first();
    const altImg = () => firstTile().find('a[href*="/prd/"] img').eq(1);

    altImg().then(($img) => {
      const displayBefore = $img.css('display'); // 'inline'

      // Center the tile (clear of the sticky header) for a clean, consistent
      // hover — same scroll behaviour as the save flow.
      firstTile().realHover({ scrollBehavior: 'center' });

      altImg().should(($after) => {
        expect($after.css('display'), 'alternate (view 2) image display after hover').to.not.eq(
          displayBefore,
        );
      });
    });
  }
}
