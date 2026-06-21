/**
 * The top navigation mega-menu. Handles hovering the "Clothing" entry to
 * reveal its flyout and clicking "Bestsellers".
 *
 * Two pitfalls handled here:
 * - The exact text "Clothing" also matches hidden submenu links (e.g. "New in
 *   Clothing" panels are `display:none`). We restrict to **visible** top-level
 *   nav items.
 * - CSS `:hover` flyouts can't be fully opened by synthetic events, so we hover
 *   to reveal and then force-click the (in-DOM) "Bestsellers" link.
 */
export class MegaMenu {
  // ASOS top-level nav items are `button[data-testid="primarynav-button"]`.
  private static readonly TOP_NAV =
    '[data-testid="primarynav-button"], nav a:visible, nav button:visible';
  // The hovered category's submenu renders into the shared secondary-nav flyout.
  private static readonly FLYOUT =
    '[data-testid="secondarynav-flyout"], [data-testid="secondarynav-container"]';

  /** Hover "Clothing", then click "Bestsellers" inside its flyout. */
  openBestsellers(): void {
    // Visible top-level "Clothing" only (exact text excludes "New in Clothing").
    // Use a real (CDP) hover so the CSS :hover flyout actually opens — the same
    // mechanism the product image-swap relies on; a synthetic `mouseover` does
    // not reliably reveal it.
    cy.get(MegaMenu.TOP_NAV).contains(/^clothing$/i).realHover();

    // Click "Bestsellers" WITHIN the revealed Clothing flyout — not document-wide.
    // A bare `cy.contains('a', /bestsellers/)` would match the first Bestsellers
    // link anywhere (another category's panel, the footer, …), so the test could
    // pass while navigating the wrong path. Scoping to the flyout keeps the hover
    // and the click causally linked; retry-ability waits for the flyout to
    // populate after the hover. This is a full-page nav to a server-rendered PLP,
    // so the load wait lives in BestsellersPage.assertLoaded().
    cy.get(MegaMenu.FLYOUT, { timeout: 15000 })
      .contains('a', /^bestsellers$/i)
      .click({ force: true });
  }
}
