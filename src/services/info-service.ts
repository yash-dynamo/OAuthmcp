// Services layer — all read-path SDK calls go through here.
//
// Every method routes through the StateManager singleton:
//   tool → infoService.getX(ctx, args) → StateManager.get(key, fetcher) → ctx.info.X(...)
//
// Benefits:
//   - Per-endpoint TTL and SWR without touching tool code
//   - Inflight dedupe: two sessions asking for the same ticker within 1 s share one SDK call
//   - Execution-triggered invalidation (from exchange-service) clears the right keys
//   - Tools never call ctx.info.* directly

import { getStateManager }       from "../cache/state-manager.ts";
import {
  mktTicker, mktBbo, mktOrderbook, mktChart,
  acctSummary, acctPositions, acctOrders,
} from "../cache/keys.ts";
import {
  getInstrumentsPayload,
  type InstrumentsPayload,
} from "../helpers/resolvers.ts";
import type { HotstuffContext } from "../context.ts";
import type { ChartResolution } from "../constants.ts";

const sm = () => getStateManager();

const INTERVAL_SECONDS: Record<string, number> = {
  "1m": 60,
  "5m": 300,
  "15m": 900,
  "1h": 3600,
  "4h": 14400,
  "1d": 86400,
  "1w": 604800,
};

// ── Market data ────────────────────────────────────────────────────────────

/** Ticker: price, 24h change, funding rate, OI. TTL 1 s. */
export async function getTicker(ctx: HotstuffContext, symbol: string): Promise<unknown> {
  return sm().get(mktTicker(symbol), () => ctx.info.ticker({ symbol }));
}

/** Best bid/offer. TTL 250 ms. */
export async function getBbo(ctx: HotstuffContext, symbol: string): Promise<unknown> {
  return sm().get(mktBbo(symbol), () => ctx.info.bbo({ symbol }));
}

/** Order book depth. TTL 100 ms / max 200 ms stale. */
export async function getOrderbook(
  ctx:    HotstuffContext,
  symbol: string,
  depth:  number,
): Promise<unknown> {
  return sm().get(mktOrderbook(symbol, depth), () => ctx.info.orderbook({ symbol, depth }));
}

/**
 * OHLCV candles. TTL scales by interval:
 *   1m/5m/15m → 30 s   |   1h/4h → 2 min   |   1d/1w → 10 min
 *
 * @param instrumentId  Numeric ID (resolve via resolveInstrumentId before calling)
 * @param interval      User-facing interval string ("1m", "1h", etc.) — used for cache key + TTL lookup
 * @param resolution    SDK resolution string — must satisfy ChartResolution ("1", "60", "1D", etc.)
 * @param chartType     "mark" | "ltp" | "index"
 * @param from          Unix seconds start
 * @param to            Unix seconds end
 */
export async function getChart(
  ctx:          HotstuffContext,
  instrumentId: number,
  interval:     string,
  resolution:   ChartResolution,
  chartType:    "mark" | "ltp" | "index",
  from:         number,
  to:           number,
): Promise<unknown> {
  const seconds = INTERVAL_SECONDS[interval] ?? Math.max(1, to - from);
  const bucketedTo = Math.floor(to / seconds) * seconds;
  const bucketedFrom = bucketedTo - (to - from);

  return sm().get(
    mktChart(instrumentId, interval, chartType, bucketedFrom, bucketedTo),
    () => ctx.info.chart({ instrument_id: instrumentId, resolution, chart_type: chartType, from, to }),
  );
}

// ── Account data ───────────────────────────────────────────────────────────

/** Account equity, collateral, margin. TTL 8 s. */
export async function getAccountSummary(
  ctx:  HotstuffContext,
  addr: string,
): Promise<unknown> {
  return sm().get(acctSummary(addr), () => ctx.info.accountSummary({ user: addr as `0x${string}` }));
}

/** All open positions. TTL 8 s. */
export async function getPositions(
  ctx:  HotstuffContext,
  addr: string,
): Promise<unknown> {
  return sm().get(acctPositions(addr), () => ctx.info.positions({ user: addr as `0x${string}` }));
}

/** Paginated open orders. TTL 3 s. */
export async function getOpenOrders(
  ctx:   HotstuffContext,
  addr:  string,
  page:  number,
  limit: number,
): Promise<unknown> {
  return sm().get(
    acctOrders(addr, page, limit),
    () => ctx.info.openOrders({ user: addr as `0x${string}`, page, limit }),
  );
}

// ── Reference data ─────────────────────────────────────────────────────────

/**
 * Full instruments list. TTL 15 min.
 * Also keeps the module-level symbolMap in resolvers.ts up-to-date
 * (hydrate is called inside getInstrumentsPayload).
 */
export async function getInstruments(ctx: HotstuffContext): Promise<InstrumentsPayload> {
  return getInstrumentsPayload(ctx);
}
