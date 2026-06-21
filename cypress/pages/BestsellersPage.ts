import { BasePage } from './BasePage';
import { PriceFilter } from '../components/PriceFilter';
import { ProductCard } from '../components/ProductCard';
import { parsePrice } from '../utils/price';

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

  /** Step 6 — every displayed price falls within [min, max] and renders in EUR. */
  assertAllPricesWithinRange(min: number, max: number): void {
    // The scenario is denominated in EUR; confirm the storefront is rendering €
    // before checking the numbers — parsePrice strips the symbol, so without
    // this a GBP/USD fallback page would pass the range check against € amounts.
    ProductCard.all().first().find(ProductCard.PRICE).first().invoke('text').should('include', '€');

    // Iterate tiles and read each tile's own price element. (A combined
    // `${TILE} ${PRICE}` selector mis-resolves because both are comma-lists.)
    let checked = 0;
    ProductCard.all()
      .each(($tile) => {
        const priceText = $tile.find(ProductCard.PRICE).first().text();
        if (!priceText) {
          return; // tile without a parseable price element — skip
        }
        const value = parsePrice(priceText);
        expect(value, `price "${priceText.trim()}"`).to.be.within(min, max);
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
