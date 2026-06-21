import './commands';
import 'cypress-mochawesome-reporter/register';
// Real Chrome DevTools Protocol input (realHover / real mouse drag) so CSS
// :hover swaps and the price slider behave like genuine user interaction.
import 'cypress-real-events';

// Before every test: force EUR pricing so the storefront renders prices in EUR.
// Must run before cy.visit.
beforeEach(() => {
  cy.forceEurCurrency();
});

// ---------------------------------------------------------------------------
// Requirement: capture a screenshot on failure via an afterEach hook.
// This complements `screenshotOnRunFailure: true` (which only fires in run
// mode) so failures are captured in interactive/open mode as well.
// ---------------------------------------------------------------------------
afterEach(function () {
  if (this.currentTest?.state === 'failed') {
    cy.screenshot(`FAILED -- ${this.currentTest.fullTitle()}`, {
      capture: 'runner',
    });
  }
});

// ASOS bundles 3rd-party scripts that occasionally throw uncaught errors.
// Those are unrelated to our assertions, so they must not fail the run.
Cypress.on('uncaught:exception', () => false);
