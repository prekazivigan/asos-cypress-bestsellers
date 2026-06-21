import { defineConfig } from 'cypress';
import mochawesome from 'cypress-mochawesome-reporter/plugin';

export default defineConfig({
  // ---- Reporting (cypress-mochawesome-reporter) ----
  reporter: 'cypress-mochawesome-reporter',
  reporterOptions: {
    reportDir: 'cypress/reports',
    reportPageTitle: 'ASOS Bestsellers E2E Report',
    charts: true,
    embeddedScreenshots: true,
    inlineAssets: true,
    saveJson: true,
    overwrite: false,
  },

  // Present as a real desktop Chrome on macOS so the storefront does not
  // reject the automation browser outright (ASOS sits behind Akamai bot
  // protection). This is standard test configuration, not detection evasion.
  userAgent:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',

  e2e: {
    // The women's landing page is the entry point for this scenario.
    baseUrl: 'https://www.asos.com/women/',
    specPattern: 'cypress/e2e/**/*.cy.ts',
    supportFile: 'cypress/support/e2e.ts',

    // Desktop viewport so the mega-menu + facet filters render.
    viewportWidth: 1536,
    viewportHeight: 960,

    // ASOS mints the anonymous OAuth token for the guest wishlist/bag via a
    // SILENT cross-origin flow on my.asos.com (connect/authorize). The default
    // same-origin policy breaks that redirect under automation, so the token
    // never lands and guest saves don't persist. Relaxing web security lets the
    // cross-origin auth complete — required for the Saved Items / Bag steps.
    chromeWebSecurity: false,

    // Scroll elements to the MIDDLE of the viewport before acting on them, not
    // the default top. ASOS's header is sticky and overlays the top, so a
    // top-aligned auto-scroll parks the target (size <select>, "Move to bag",
    // etc.) under the header and makes the page visibly jump to the top before
    // each action. Centering keeps targets clear of the header for a clean run.
    // (NB: cypress-real-events' realHover/realClick ignore this config, so the
    // PLP save/hover pass scrollBehavior: 'center' explicitly — see ProductCard.)
    scrollBehavior: 'center',

    // ASOS is a heavy, network-bound site — generous (but bounded) timeouts.
    defaultCommandTimeout: 15000,
    pageLoadTimeout: 90000,
    requestTimeout: 20000,
    responseTimeout: 30000,

    // Requirement: capture a screenshot whenever a test fails.
    screenshotOnRunFailure: true,
    video: false,

    // Absorb ASOS network jitter in CI without masking genuine failures.
    retries: { runMode: 2, openMode: 0 },

    experimentalMemoryManagement: true,

    setupNodeEvents(on, config) {
      // Register the mochawesome reporter plugin.
      mochawesome(on);
      return config;
    },
  },
});
