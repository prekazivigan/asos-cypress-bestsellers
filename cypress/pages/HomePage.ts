import { BasePage } from './BasePage';
import { MegaMenu } from '../components/MegaMenu';

/** The ASOS Women landing page (`/women/`). */
export class HomePage extends BasePage {
  readonly menu = new MegaMenu();

  /**
   * Open the Women landing page.
   * @param womenPath path to the women's page; resolves to the configured
   *   `baseUrl` (which is `https://www.asos.com/women/`). Defaults to `/women/`.
   */
  open(womenPath = '/women/'): void {
    // Warm up the session first so Akamai can set its clearance cookie, which
    // is then reused on the women's page within the same browser session.
    cy.warmUpSession();
    this.visitPath(womenPath);
    cy.url().should('include', '/women');
  }
}
