/**
 * Parse a displayed price string into a number.
 * Handles currency symbols, thousands separators and sale strings. For a sale
 * string the price actually paid follows a "now"/"current" marker, so that is
 * preferred over the (struck-through) RRP regardless of order:
 *   "€42.00" -> 42, "€1,234.50" -> 1234.5,
 *   "Now €42.00 Was €60.00" -> 42, "Was €60.00 Now €42.00" -> 42.
 * (An unmarked multi-price string still falls back to the first currency number.)
 */
export function parsePrice(text: string): number {
  const normalised = text.replace(/,/g, '').trim();
  // Prefer the price following a now/current marker (the price paid) so a
  // struck-through RRP earlier in the string isn't read as the effective price.
  const marked = normalised.match(/(?:now|current(?:\s+price)?)\b[^€£$\d]*[€£$]?\s*(\d+(?:\.\d+)?)/i);
  if (marked) {
    return parseFloat(marked[1]);
  }
  // Otherwise prefer a number attached to a currency symbol so product names
  // containing digits (e.g. "3d corsage") don't get mistaken for the price.
  const currency = normalised.match(/[€£$]\s*(\d+(?:\.\d+)?)/);
  if (currency) {
    return parseFloat(currency[1]);
  }
  const fallback = normalised.match(/(\d+(?:\.\d+)?)/);
  if (!fallback) {
    throw new Error(`Could not parse a price from: "${text}"`);
  }
  return parseFloat(fallback[1]);
}

/**
 * Sum a list of { price, qty } line items and round to 2 decimal places,
 * avoiding floating-point drift (e.g. 0.1 + 0.2).
 */
export function calcSubtotal(items: Array<{ price: number; qty: number }>): number {
  const total = items.reduce((sum, item) => sum + item.price * item.qty, 0);
  return Math.round(total * 100) / 100;
}
