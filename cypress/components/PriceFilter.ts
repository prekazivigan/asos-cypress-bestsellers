/**
 * The "Price Range" facet inside the ASOS Filter panel.
 *
 * ASOS implements it as a **two-handle slider** (`role="slider"` divs, no number
 * inputs). The handles are keyboard-addressable (`tabindex="0"`, arrow keys step
 * by 5), which is far more reliable than dragging this custom React slider by
 * pixel — so we open the facet, focus each handle, and arrow it to the target.
 *   - min handle: `[data-testid="minIndicator"]`
 *   - max handle: `[data-testid="maxIndicator"]`
 *
 * Each handle clamps to the slider's own data range: on the Bestsellers PLP no
 * product exceeds ~380 EUR, so `aria-valuemax` is 380 and the upper handle rests
 * at that ceiling (already <= the requested 400). No `cy.wait(ms)`; filtered
 * results are awaited via `cy.intercept`.
 */
export class PriceFilter {
  private static readonly FILTER_BTN =
    '[data-testid="filter-button-desktop"], button:contains("Filter")';
  private static readonly PRICE_FACET = 'button[data-auto-id="currentprice"]';
  private static readonly MIN_HANDLE = '[data-testid="minIndicator"]';
  private static readonly MAX_HANDLE = '[data-testid="maxIndicator"]';
  private static readonly APPLY =
    'button:contains("View items"), button:contains("Apply")';

  /** Open the Filter panel and expand the Price Range facet. */
  open(): void {
    // Use the VISIBLE filter button (there is a hidden mobile duplicate) and a
    // real, actionable click so it isn't fired before the panel is interactive.
    cy.get(PriceFilter.FILTER_BTN).filter(':visible').first().scrollIntoView().click();
    cy.get(PriceFilter.PRICE_FACET, { timeout: 15000 }).click({ force: true });
    cy.get(PriceFilter.MIN_HANDLE, { timeout: 15000 }).should('be.visible');
  }

  /** Most arrow presses needed to cross the full 0–max range (step is 5). */
  private static readonly MAX_PRESSES = 120;

  /**
   * Set the price range via the sliders' keyboard support (reliable where the
   * pixel drag was flaky). The lower handle is driven *up to* `>= min` so no
   * cheaper item slips through; the upper handle *down to* `<= max`. Each handle
   * clamps to its own data range, so an unreachable target (e.g. 400 when the
   * data tops out at 380) simply rests at that ceiling. Then apply + wait.
   */
  setRange(min: number, max: number): void {
    cy.intercept('GET', '**/product/search/**').as('filtered');

    this.open();
    this.driveHandle(PriceFilter.MIN_HANDLE, min, 'atLeast');
    this.driveHandle(PriceFilter.MAX_HANDLE, max, 'atMost');

    cy.get(PriceFilter.APPLY).filter(':visible').first().realClick();
    cy.wait('@filtered');
  }

  /** Step a handle with arrow keys to the target, then assert it got there. */
  private driveHandle(sel: string, target: number, mode: 'atLeast' | 'atMost'): void {
    this.nudge(sel, target, mode, PriceFilter.MAX_PRESSES);
    cy.get(sel).should(($h) => {
      const now = Number($h.attr('aria-valuenow'));
      const ceiling = Number($h.attr('aria-valuemax'));
      const floor = Number($h.attr('aria-valuemin'));
      if (mode === 'atLeast') {
        // Satisfied at/above target, or pinned to the data ceiling (target unreachable).
        expect(now >= target || now >= ceiling, `min handle >= ${target} (now ${now}, ceiling ${ceiling})`).to.be.true;
      } else {
        // Satisfied at/below target, or pinned to the data floor.
        expect(now <= target || now <= floor, `max handle <= ${target} (now ${now}, floor ${floor})`).to.be.true;
      }
    });
  }

  /** Press one arrow toward the target and recurse until satisfied or out of budget. */
  private nudge(sel: string, target: number, mode: 'atLeast' | 'atMost', budget: number): void {
    if (budget <= 0) {
      return;
    }
    cy.get(sel).then(($h) => {
      const now = Number($h.attr('aria-valuenow'));
      const ceiling = Number($h.attr('aria-valuemax'));
      const floor = Number($h.attr('aria-valuemin'));
      if (mode === 'atLeast') {
        if (now >= target || now >= ceiling) {
          return;
        }
        cy.get(sel).focus().type('{rightarrow}');
      } else {
        if (now <= target || now <= floor) {
          return;
        }
        cy.get(sel).focus().type('{leftarrow}');
      }
      this.nudge(sel, target, mode, budget - 1);
    });
  }
}
