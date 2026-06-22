import { BasePage } from './BasePage';
import { PriceFilter } from '../components/PriceFilter';
import { ProductCard } from '../components/ProductCard';
/** The Bestsellers product-listing page (PLP). */
export class BestsellersPage extends BasePage {
  readonly priceFilter = new PriceFilter();

  /** Step 3 — PLP is displayed and contains products (grid not empty). */
  assertLoaded(): void {
    // Full-page navigation to the SSR Bestsellers PLP — wait (retry) for the
    // page heading to settle, then confirm the product grid is populated.
    cy.contains('h1, h2, [data-testid="page-title"]', /bestsellers/i, {
      timeout: 30000,
    }).should('be.visible');
    ProductCard.all().its('length', { timeout: 30000 }).should('be.gt', 0);
  }

  /** Step 4 — hovering a product changes its image. */
  verifyHoverChangesImage(): void {
    ProductCard.verifyHoverChangesImage();
  }

  /** Step 6 — every displayed product falls within [min, max] and renders in EUR. */
  assertAllPricesWithinRange(min: number, max: number): void {
    // The scenario is denominated in EUR; confirm the storefront is rendering €
    // before checking the numbers, so a GBP/USD fallback page can't pass.
    ProductCard.all().first().find(ProductCard.PRICE).first().invoke('text').should('include', '€');

    // Iterate tiles and read each tile's own price element. (A combined
    // `${TILE} ${PRICE}` selector mis-resolves because both are comma-lists.)
    //
    // Read the price element's ARIA-LABEL, not just its visible text: for a
    // markdown ASOS shows only the sale price as text (e.g. "€33.00") but the
    // aria-label carries the full pricing — "…Original price €55.00 current price
    // €33.00, Discount: Deal". ASOS's price facet filters on the ORIGINAL price,
    // so a legitimately-filtered discounted item renders a sale price below the
    // min. Validate against the HIGHEST price on the tile (the original/full price
    // the filter actually uses); a genuinely out-of-range item — a single price
    // below min or any price above max — still fails.
    let checked = 0;
    ProductCard.all()
      .each(($tile) => {
        const $price = $tile.find(ProductCard.PRICE).first();
        const source = ($price.attr('aria-label') || $price.text() || '').replace(/,/g, '');
        const values = (source.match(/[€£$]\s?\d+(?:\.\d+)?/g) || []).map((s) =>
          parseFloat(s.replace(/[^\d.]/g, '')),
        );
        if (!values.length) {
          return; // tile without a parseable price — skip
        }
        const filterable = Math.max(...values); // original/full price for markdowns
        expect(filterable, `price for "${source.slice(0, 70).trim()}"`).to.be.within(min, max);
        checked += 1;
      })
      .then(() => {
        // Guard against a vacuous pass: if the price hook ever stops matching,
        // an all-skipped loop would otherwise assert nothing yet still go green.
        expect(checked, 'product prices validated within range').to.be.gt(0);
      });
  }

  /** Step 7 — save the first `count` products to the wishlist. */
  saveProducts(count: number): void {
    for (let i = 0; i < count; i++) {
      ProductCard.saveByIndex(i);
    }
  }
}
