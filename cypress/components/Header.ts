/**
 * The persistent site header. Exposes the wishlist (Saved Items) link, reused
 * across every page via {@link BasePage}.
 *
 * Selectors favour stable `data-testid` / `href` / `aria-label` hooks over
 * ASOS's hashed CSS-module class names.
 */
export class Header {
  private static readonly SAVED_LINK =
    '[data-testid="savedItemsIcon"], a[href*="/saved-lists"], a[href*="/saved-items"], a[aria-label*="Saved" i]';

  /** Click the wishlist / heart icon to open the Saved Items page. */
  openSavedItems(): void {
    cy.get(Header.SAVED_LINK).first().click({ force: true });
  }

  // Note: there is deliberately no openBag()/bag-count helper. The bag spec opens
  // the bag inline (mini-bag icon → "View Bag"), and ASOS renders the bag count in
  // the icon's aria-label ("Bag N items") server-side from the REAL bag, so it
  // can't reflect a stubbed bag — steps 9–10 verify the move via the bag-write
  // calls instead (see the Steps 9–15 block in asos-women-journey.cy.ts).
}
