/// <reference types="cypress" />

// ---------------------------------------------------------------------------
// Custom command type declarations
// ---------------------------------------------------------------------------
declare global {
  namespace Cypress {
    interface Chainable {
      /**
       * Set ASOS country / currency cookies so the storefront renders prices
       * in EUR (Ireland is a EUR region). Must run BEFORE `cy.visit`.
       */
      forceEurCurrency(): Chainable<void>;

      /**
       * Accept the cookie-consent banner if it is present.
       * No-op when the banner is absent, so it is always safe to call.
       */
      acceptCookies(): Chainable<void>;

      /**
       * Warm-up visit to a lighter page so the origin can set its own cookies
       * naturally. Tolerant of non-2xx so a transient block does not abort the
       * run; the resulting cookies persist and are reused on later visits in
       * the same session. This is ordinary browsing behaviour — it does not
       * inject, replay, or forge any value.
       */
      warmUpSession(): Chainable<void>;
    }
  }
}

/**
 * Browser-like request headers reused by warm-up and page visits.
 * - `X-Cypress-Test` honestly labels the traffic as automated, so a server /
 *   WAF can allow-list or branch on it.
 * - `Accept-Language: en-IE` keeps us in a EUR region (alongside the currency
 *   cookies set by `forceEurCurrency`).
 */
export const BROWSER_HEADERS = {
  Accept:
    'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
  'Accept-Encoding': 'gzip, deflate, br',
  'Accept-Language': 'en-IE,en;q=0.9',
  'X-Cypress-Test': 'true',
};

// ---------------------------------------------------------------------------
// Implementations
// ---------------------------------------------------------------------------

// ASOS persists the browse country / currency in cookies. Forcing them avoids
// the brittle country-selector flow and guarantees EUR pricing for step 5/6.
Cypress.Commands.add('forceEurCurrency', () => {
  const eurCookies: Record<string, string> = {
    browseCountry: 'IE',
    browseCurrency: 'EUR',
    currency: 'EUR',
    geocountry: 'IE',
    'asos-b-sff': 'IE',
  };
  Object.entries(eurCookies).forEach(([name, value]) => {
    cy.setCookie(name, value, { domain: '.asos.com' });
  });
});

// The consent provider may render as OneTrust or as a data-testid banner.
// We probe the DOM first so the command stays a no-op when nothing is shown.
Cypress.Commands.add('acceptCookies', () => {
  cy.get('body', { timeout: 20000 }).then(($body) => {
    if ($body.find('#onetrust-accept-btn-handler').length) {
      cy.get('#onetrust-accept-btn-handler').click({ force: true });
    } else if ($body.find('[data-testid="cookie-accept"]').length) {
      cy.get('[data-testid="cookie-accept"]').click({ force: true });
    } else if ($body.find('button:contains("Accept")').length) {
      cy.contains('button', 'Accept', { matchCase: false }).click({ force: true });
    }
    // else: no banner present — nothing to do.
  });
});

// Warm up the session: hit a lighter page first so the origin can set its own
// cookies, which then persist and are reused on later visits in the session.
// Tolerant of a non-2xx (failOnStatusCode: false) so a transient block doesn't
// abort the run in a hook. This is plain browsing — nothing is injected.
Cypress.Commands.add('warmUpSession', () => {
  cy.visit('/', { failOnStatusCode: false, headers: BROWSER_HEADERS });
  cy.get('body').should('be.visible');
  cy.acceptCookies();
});

export {};
