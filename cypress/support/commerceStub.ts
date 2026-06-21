/// <reference types="cypress" />
/**
 * Stateful stub of ASOS's commerce **bag** API for steps 9–15.
 *
 * The live bag MUTATION API is blocked by ASOS's Akamai WAF for automation, so
 * the bag journey is covered with contract stubs derived from the real `getbag`
 * payload. This keeps an in-memory bag and serves it on every read, recomputing
 * the subtotal/quantity so `assertSubtotal`, quantity updates and remove-all
 * behave deterministically — no live WAF call involved. Toggled by
 * `CYPRESS_STUB_COMMERCE` so the live steps 1–8 are untouched.
 *
 * Endpoints (confirmed via recon):
 *  - read:   GET/POST  commerce/bag (getbag, currency)                 -> current bag
 *  - move:   POST      commerce/bag .../products/save [{variantId,…}]  -> add a line
 *  - qty:    PUT       commerce/bag .../product/{id} with {quantity}   -> update qty
 *  - remove: DELETE    commerce/bag .../product/{id}                   -> drop item
 *
 * The `move` route backs the real-markup Steps 9–10 (the Steps 9–10 block in `asos-women-journey.cy.ts`):
 * ASOS's own saved-lists page POSTs each "Move to bag" to `.../products/save` (the
 * exact call the WAF blocks live), starting from an empty bag seeded via
 * `stubCommerceBag({ startEmpty: true })`. Each move adds a full-shape product from
 * the catalog so getbag's totalQuantity and the bag page both reflect the moves.
 */

interface StubItem {
  id: string;
  price: { current: { value: number } };
  quantity: number;
}

let bagShell: Record<string, unknown> | null = null;
let items: StubItem[] = [];
// The four products that may be added to the bag. `items` is the live bag;
// `catalog` is the source the `move` route copies a full-shape line from.
let catalog: StubItem[] = [];

const money = (value: number) => ({ xrp: Math.round(value * 0.7234 * 100) / 100, value: Math.round(value * 100) / 100, text: `€${value.toFixed(2)}` });

function buildResponse() {
  const subtotalValue = items.reduce((sum, it) => sum + it.price.current.value * it.quantity, 0);
  const totalQuantity = items.reduce((sum, it) => sum + it.quantity, 0);
  const sub = money(subtotalValue);
  const bag = {
    ...(bagShell as Record<string, unknown>),
    items,
    total: {
      totalSalesTax: null,
      asosSourcedItemsSubTotalAfterDiscount: sub,
      itemsSubTotal: sub,
      totalDiscount: money(0),
      totalDelivery: money(0),
      total: sub,
    },
    summary: {
      totalPrice: { value: sub.value, text: sub.text },
      bagId: (bagShell as { id?: string }).id,
      currency: 'EUR',
      totalQuantity,
      origin: 'EUW',
      expires: '2026-12-31T00:00:00.0000000Z',
    },
  };
  return { bag, messages: [] };
}

/**
 * Register the bag intercepts and seed state from the bag fixture.
 *
 * @param options.startEmpty start with an empty bag (the four fixture products
 *   become the add-able `catalog` instead of pre-seeded lines). Used by the
 *   Steps 9–10 stub, where the bag fills up one "Move to bag" at a time. Omit
 *   for the Steps 11–15 bag spec, which keeps the pre-seeded fixture bag.
 */
export function stubCommerceBag(options: { startEmpty?: boolean } = {}): void {
  cy.fixture('bag.json').then((fx: { bag: Record<string, unknown> & { items: StubItem[] } }) => {
    const { items: fixtureItems, ...shell } = fx.bag;
    bagShell = shell;
    catalog = JSON.parse(JSON.stringify(fixtureItems));
    items = options.startEmpty ? [] : JSON.parse(JSON.stringify(fixtureItems));

    // Reads (getbag, currency PUT) — register first so the specific item routes
    // below take precedence (Cypress uses the most-recently-defined match).
    cy.intercept({ url: '**/commerce/bag/**' }, (req) => req.reply(buildResponse())).as('bagRead');

    // Move-from-saved write: POST .../products/save with [{ variantId, savedItemId }].
    // This is the exact bag-mutation ASOS's Akamai WAF blocks live; stubbing it
    // lets ASOS's own (server-rendered) saved-lists page complete the move. Each
    // array entry adds a quantity-1 line to the in-memory bag.
    cy.intercept({ method: 'POST', url: '**/commerce/bag/**/products/save**' }, (req) => {
      const body = (typeof req.body === 'string' ? safeParse(req.body) : req.body) as
        | Array<{ variantId?: number; savedItemId?: number }>
        | null;
      const entries = Array.isArray(body) ? body : [];
      // Add a full-shape product per moved entry, taken from the catalog in order.
      // The real saved items' variantIds don't match the fixture; what matters is
      // that the bag fills with valid lines so getbag's totalQuantity and the bag
      // page reflect the moves. (Step 10 is verified by the @bagMove call count,
      // not the header badge — that badge is SSR from the real, empty bag.)
      entries.forEach(() => {
        const next = catalog[items.length % catalog.length];
        if (next) {
          items.push({ ...(JSON.parse(JSON.stringify(next)) as StubItem), quantity: 1 });
        }
      });
      req.reply(buildResponse());
    }).as('bagMove');

    // Quantity update: PUT to the line item carrying the new quantity in the body.
    cy.intercept({ method: 'PUT', url: '**/commerce/bag/**/product/**' }, (req) => {
      const id = decodeURIComponent(req.url.split('/product/')[1].split(/[?/]/)[0]);
      const body = (typeof req.body === 'string' ? safeParse(req.body) : req.body) as { quantity?: number } | null;
      const item = items.find((it) => it.id === id);
      if (item && body && typeof body.quantity === 'number') {
        item.quantity = body.quantity;
      }
      req.reply(buildResponse());
    }).as('bagQty');

    // Remove a line item.
    cy.intercept({ method: 'DELETE', url: '**/commerce/bag/**/product/**' }, (req) => {
      const id = decodeURIComponent(req.url.split('/product/')[1].split(/[?/]/)[0]);
      items = items.filter((it) => it.id !== id);
      req.reply(buildResponse());
    }).as('bagRemove');
  });
}

function safeParse(s: string): unknown {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
}
