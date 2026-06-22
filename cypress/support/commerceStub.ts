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
 *  - move:   POST      commerce/bag .../products/save [{variantId,…}]   -> add a line
 *  - qty:    POST      commerce/bag .../product/{id}/update {quantity}  -> set line qty (UPDATE btn)
 *  - remove: DELETE    commerce/bag .../product/{id}                    -> drop item
 *
 * The `move` route backs the merged steps 9–15 block in `asos-women-journey.cy.ts`:
 * ASOS's own saved-lists page POSTs each "Move to bag" to `.../products/save` (the
 * exact call the WAF blocks live), starting from an empty bag seeded via
 * `stubCommerceBag({ startEmpty: true })`. Each move adds one full-shape catalog
 * line at qty 1; the catalog is the REAL saved products captured from the PLP (via
 * `setCapturedProducts`), so the bag mirrors the wishlist, and steps 11–15 then run
 * on that same bag.
 */

interface StubItem {
  id: string;
  price: { current: { value: number } };
  quantity: number;
}

let bagShell: Record<string, unknown> | null = null;
let items: StubItem[] = [];
// The products that may be added to the bag. `items` is the live bag; `catalog`
// is the source the `move` route copies a full-shape line from; `templates` keeps
// the original full-shape fixture lines so captured real products can be rendered
// by overriding only name/price/image on a template (so the bag app still renders).
let catalog: StubItem[] = [];
let templates: StubItem[] = [];

const money = (value: number) => ({ xrp: Math.round(value * 0.7234 * 100) / 100, value: Math.round(value * 100) / 100, text: `€${value.toFixed(2)}` });

/**
 * Replace the add-able catalog with the REAL products captured from the live
 * Bestsellers/Saved page, so the stubbed bag mirrors what was wishlisted instead
 * of showing the bag.json placeholders. Each captured product overrides only the
 * visible fields (name, current price, image) on a full-shape fixture template;
 * everything else (delivery options, reservation state, …) is kept so the bag app
 * renders. Lines are seeded at quantity 1 — the real "move one item" semantics.
 */
export function setCapturedProducts(products: Array<{ name?: string; price?: number; image?: string }>): void {
  if (!templates.length) {
    return;
  }
  catalog = products.map((p, i) => {
    const tpl = JSON.parse(JSON.stringify(templates[i % templates.length])) as Record<string, unknown>;
    tpl.id = `stub-item-${i + 1}`;
    tpl.quantity = 1;
    if (p.name) {
      tpl.name = p.name;
    }
    if (typeof p.price === 'number' && p.price > 0) {
      const m = money(p.price);
      const price = (tpl.price as Record<string, unknown>) || {};
      price.current = { ...((price.current as object) || {}), value: m.value, xrp: m.xrp, text: m.text };
      price.previous = { value: m.value, text: m.text };
      price.isMarkedDown = false;
      tpl.price = price;
    }
    if (p.image) {
      tpl.images = [{ url: p.image, type: 'Standard1' }];
    }
    return tpl as unknown as StubItem;
  });
}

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
 *   become the add-able `catalog` instead of pre-seeded lines). The merged
 *   steps 9–15 flow uses this and fills the bag one "Move to bag" at a time.
 *   Omitting it keeps the pre-seeded fixture bag (branch retained but currently
 *   unused, since the bag steps now run on the moved items).
 */
export function stubCommerceBag(options: { startEmpty?: boolean } = {}): void {
  cy.fixture('bag.json').then((fx: { bag: Record<string, unknown> & { items: StubItem[] } }) => {
    const { items: fixtureItems, ...shell } = fx.bag;
    bagShell = shell;
    catalog = JSON.parse(JSON.stringify(fixtureItems));
    templates = JSON.parse(JSON.stringify(fixtureItems)); // full-shape lines for setCapturedProducts
    items = options.startEmpty ? [] : JSON.parse(JSON.stringify(fixtureItems));

    // Reads (getbag, currency PUT) — register first so the specific item routes
    // below take precedence (Cypress uses the most-recently-defined match).
    cy.intercept({ url: '**/commerce/bag/**' }, (req) => req.reply(buildResponse())).as('bagRead');

    // Move-from-saved write: POST .../products/save with [{ variantId, savedItemId }].
    // This is the exact bag-mutation ASOS's Akamai WAF blocks live; stubbing it
    // lets ASOS's own (server-rendered) saved-lists page complete the move. Each
    // array entry adds one full-shape catalog line to the in-memory bag.
    cy.intercept({ method: 'POST', url: '**/commerce/bag/**/products/save**' }, (req) => {
      const body = (typeof req.body === 'string' ? safeParse(req.body) : req.body) as
        | Array<{ variantId?: number; savedItemId?: number }>
        | null;
      const entries = Array.isArray(body) ? body : [];
      // Add one full-shape catalog line per moved entry, in order, at qty 1 (the
      // real "move one item" semantics → the bag opens at count 4). The catalog is
      // normally the REAL saved products (via setCapturedProducts), so the bag
      // mirrors the wishlist; the moved variantIds themselves don't matter (step 10
      // is verified by the @bagMove call count, not the bag contents).
      entries.forEach(() => {
        const next = catalog[items.length % catalog.length];
        if (next) {
          items.push(JSON.parse(JSON.stringify(next)) as StubItem);
        }
      });
      req.reply(buildResponse());
    }).as('bagMove');

    // Quantity update — the bag fires this when a row's UPDATE button is clicked:
    // POST .../product/{id}/update with body { quantity, variantId }. (Confirmed via
    // recon — it is NOT a PUT to .../product/{id}.) Update the line's quantity and
    // reply with the recomputed bag, so ASOS re-renders the new qty + subtotal and
    // clears the row's edit mask. The trailing `/update**` makes this win over the
    // broad read route.
    cy.intercept({ method: 'POST', url: '**/commerce/bag/**/product/**/update**' }, (req) => {
      const id = decodeURIComponent(req.url.split('/product/')[1].split('/update')[0]);
      const body = (typeof req.body === 'string' ? safeParse(req.body) : req.body) as { quantity?: number } | null;
      const item = items.find((it) => it.id === id);
      if (item && body && typeof body.quantity === 'number') {
        item.quantity = body.quantity;
      }
      req.reply(buildResponse());
    }).as('bagUpdate');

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
