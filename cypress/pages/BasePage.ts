import { Header } from '../components/Header';
import { BROWSER_HEADERS } from '../support/commands';

/**
 * Shared behaviour for every page object: navigation that also clears the
 * cookie banner, a network-wait helper, and access to the global Header.
 */
export abstract class BasePage {
  /** The site-wide header (wishlist + bag), available on every page. */
  readonly header = new Header();

  /**
   * Visit a path using the Akamai failover strategy: tolerate a non-2xx
   * security response (`failOnStatusCode: false`), send browser-like headers,
   * assert the page rendered, then dismiss the consent banner.
   */
  protected visitPath(path: string): void {
    cy.visit(path, { failOnStatusCode: false, headers: BROWSER_HEADERS });
    // Ensure the page has loaded despite any initial security check.
    cy.get('body').should('be.visible');
    cy.acceptCookies();
  }
}
