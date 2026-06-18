// PURPOSE: Pure transform functions — convert raw Hotstuff SDK responses
//          into compact shapes that tools return to the LLM.
//
// FIELD NAMES MATCH THE SDK EXACTLY (snake_case) so the data lines up 1:1
// with the SDK response types (ITicker, IBBO, IPosition, ...). We do NOT
// invent derived fields (e.g. sentiment) — the calling AI decides on signals.
//
// RULE: Every function here is pure (no async, no side effects, no SDK calls).
// ═══════════════════════════════════════════════════════════════════════════

// ── Ticker normaliser ──────────────────────────────────────────────────────

/**
 * Compact ticker shape. Field names mirror the SDK `ITicker` exactly.
 * Numbers are parsed from the SDK's string values so the LLM gets real numbers.
 */
export interface NormalizedTicker {
  symbol:          string;   // Instrument name, e.g. "BTC-PERP"
  mark_price:      number;   // Mark price (canonical "current price" for perps)
  best_bid_price?: number;   // Best bid (from ticker, or BBO if supplied)
  best_ask_price?: number;   // Best ask
  change_24h?:     number;   // 24h price change
  volume_24h?:     number;   // 24h volume
  funding_rate?:   number;   // Perpetual funding rate
  open_interest?:  number;   // Open interest
}

// The SDK returns arrays for ticker and BBO (ITicker[] / IBBO[]).
// Accept either an array or a single object and take the first row.
function firstRow<T>(res: T[] | T | undefined): Record<string, unknown> | undefined {
  if (res == null) return undefined;
  const row = Array.isArray(res) ? res[0] : res;
  return row as Record<string, unknown> | undefined;
}

// Parse a possibly-string SDK numeric field into a number.
// Returns undefined when the field is absent so optional fields stay optional.
function num(v: unknown): number | undefined {
  if (v == null || v === "") return undefined;
  const n = Number(v);
  return Number.isNaN(n) ? undefined : n;
}

/**
 * Normalise a raw Hotstuff ticker response.
 *
 * @param symbol  Instrument name (echoed back, uppercased)
 * @param ticker  Raw `ITickerMethodResponse` (ITicker[]) from ctx.info.ticker()
 * @param bbo     Optional raw `IBBOMethodResponse` (IBBO[]) from ctx.info.bbo().
 *                When present its bid/ask override the ticker's bid/ask.
 */
export function normalizeTicker(
  symbol: string,
  ticker: unknown,
  bbo?:   unknown
): NormalizedTicker {
  const t = firstRow(ticker as Record<string, unknown>[]) ?? {};
  const b = firstRow(bbo as Record<string, unknown>[]);

  return {
    symbol:          symbol.toUpperCase(),
    // mark_price is canonical; fall back to last_price if the venue omits it.
    mark_price:      num(t.mark_price) ?? num(t.last_price) ?? 0,
    // Prefer dedicated BBO response when supplied, else the ticker's own bid/ask.
    best_bid_price:  num(b?.best_bid_price) ?? num(t.best_bid_price),
    best_ask_price:  num(b?.best_ask_price) ?? num(t.best_ask_price),
    change_24h:      num(t.change_24h),
    volume_24h:      num(t.volume_24h),
    funding_rate:    num(t.funding_rate),
    open_interest:   num(t.open_interest),
  };
}

// ── Trade size helper ──────────────────────────────────────────────────────

/**
 * Convert a notional USD trade size to asset size.
 *
 * Formula: assetSize = (notionalUsd * leverage) / markPrice
 *
 * Example: $1000 notional, 10x leverage, BTC at $65,000
 *   assetSize = (1000 * 10) / 65000 = 0.1538 BTC
 *
 * This is what execute_order.size must be — the exchange expects asset units.
 */
export function toAssetSize(
  notionalUsd: number,
  markPrice:   number,
  leverage:    number
): number {
  if (markPrice <= 0) throw new Error(`toAssetSize: markPrice must be > 0, got ${markPrice}`);
  if (leverage  <= 0) throw new Error(`toAssetSize: leverage must be > 0, got ${leverage}`);
  return (notionalUsd * leverage) / markPrice;
}
