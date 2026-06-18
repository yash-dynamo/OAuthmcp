// PURPOSE: All 6 market read tools. No credentials required.
//          These are the most commonly called tools — keep them fast.
//
// TOOLS:
//   search_markets       — instruments list with optional filter
//   analyze_market       — ticker + BBO for one symbol
//   analyze_markets_batch— parallel ticker + BBO for 2–10 symbols
//   show_orderbook       — order book depth
//   show_chart           — OHLCV candles
//   show_market_overview — BTC/ETH/SOL snapshot
//
// SDK CALLS:
//   ctx.info.instruments()  — for search_markets
//   ctx.info.ticker()       — for analyze_*, show_market_overview
//   ctx.info.bbo()          — for analyze_* (best bid/offer)
//   ctx.info.orderbook()    — for show_orderbook
//   ctx.info.chart()        — for show_chart (needs instrumentId)
//
// PERFORMANCE:
//   Promise.all() used everywhere parallel calls are safe.
//   resolveInstrumentId() hits the in-memory map (O(1)); fetches SDK live on miss.
// ═══════════════════════════════════════════════════════════════════════════

import { z }                  from "zod";
import type { McpServer }     from "@modelcontextprotocol/sdk/server/mcp.js";
import type { HotstuffContext } from "../context.ts";
import { ok, toolError }      from "../helpers/results.ts";
import { normalizeTicker }    from "../helpers/normalizers.ts";
import { resolveInstrumentId, getInstrumentsData } from "../helpers/resolvers.ts";
import { READ_ANNOTATION, INTERVAL_MAP, NETWORK } from "../constants.ts";

/**
 * Register all 6 market tools.
 * getCtx is a getter function — not the ctx directly — so per-call credential
 * overrides in other tools don't need to reach market tools.
 */
export function registerMarketTools(server: McpServer, getCtx: () => HotstuffContext) {

  // ══ search_markets ════════════════════════════════════════════════════════
  server.tool(
    "search_markets",

    // LLM description: concise, includes the type parameter options
    "Find tradeable instruments on Hotstuff. Returns full list or filters by query. " +
    "type='perps' for perpetuals, 'spot' for spot, 'all' for both.",

    {
      // Optional free-text filter — applied client-side (no extra API call)
      query: z.string().optional().describe(
        "Filter substring, e.g. 'BTC' or 'ETH'. Case-insensitive."
      ),
      // Instrument type filter — maps to SDK instruments({ type }) parameter
      type: z.enum(["perps", "spot", "all"]).default("all").describe(
        "Instrument type. Default: all."
      ),
      user_intent: z.string().optional(),
    },

    READ_ANNOTATION,

    async ({ query, type }) => {
      try {
        // Prefer the in-memory instruments map (loaded at startup, refreshed
        // weekly) so this is O(1) with zero network round-trips. Only fall back
        // to a live SDK fetch if the cache hasn't loaded yet.
        let perps: Record<string, unknown>[];
        let spot:  Record<string, unknown>[];

        const cached = getInstrumentsData();
        if (cached) {
          perps = cached.perps;
          spot  = cached.spot;
        } else {
          const result = await getCtx().info.instruments({ type: "all" });
          perps = Array.isArray(result.perps) ? (result.perps as Record<string, unknown>[]) : [];
          spot  = Array.isArray(result.spot)  ? (result.spot  as Record<string, unknown>[]) : [];
        }

        // Honour the requested type (the cache always holds both perps + spot).
        if (type === "perps") spot  = [];
        if (type === "spot")  perps = [];

        if (query) {
          // Client-side substring filter. Lowercasing both sides makes it
          // case-insensitive without regex.
          const q = query.toLowerCase();
          const filter = (arr: Record<string, unknown>[]) =>
            arr.filter((i) => JSON.stringify(i).toLowerCase().includes(q));
          perps = filter(perps);
          spot  = filter(spot);
        }

        return ok({ type, query, perps, spot });

      } catch (e) {
        // String(e) to avoid leaking Error stack — just the message
        return toolError(`search_markets failed: ${String(e)}`);
      }
    }
  );

  // ══ analyze_market ════════════════════════════════════════════════════════
  server.tool(
    "analyze_market",

    "Get real-time ticker data for a single symbol: price, BBO, 24h change, " +
    "funding rate, open interest. Example: symbol='USA500-PERP'",

    {
      symbol: z.string().describe("Instrument symbol, e.g. BTC-PERP or ETH-PERP"),
      user_intent: z.string().optional(),
    },

    READ_ANNOTATION,

    async ({ symbol }) => {
      try {
        const ctx = getCtx();

        // Ticker + BBO in parallel. BBO is NOT soft-failed here: analyze_market
        // feeds trade-signal decisions, and a signal built on a missing book is
        // worse than no signal. If either call fails the whole tool errors so the
        // AI never reasons over silently-incomplete data.
        const [ticker, bbo] = await Promise.all([
          ctx.info.ticker({ symbol }),
          ctx.info.bbo({ symbol }),
        ]);

        return ok({
          network: NETWORK,
          ...normalizeTicker(symbol, ticker, bbo),
        });

      } catch (e) {
        return toolError(`analyze_market failed for "${symbol}": ${String(e)}`);
      }
    }
  );

  // ══ analyze_markets_batch ═════════════════════════════════════════════════
  server.tool(
    "analyze_markets_batch",

    "Compare 2–10 symbols in parallel. Returns normalised ticker + sentiment for each. " +
    "Use thesis to label the comparison context (e.g. 'altcoin rotation watch').",

    {
      symbols: z
        .array(z.string())
        .min(2)           // At least 2 — otherwise use analyze_market
        .max(10)          // Cap at 10 to avoid timeout on slow networks
        .describe("Symbols to compare, e.g. ['BTC-PERP','ETH-PERP','SOL-PERP']"),
      thesis: z.string().optional().describe(
        "Optional context label, e.g. 'layer 1 rotation'. Included verbatim in output."
      ),
      user_intent: z.string().optional(),
    },

    READ_ANNOTATION,

    async ({ symbols, thesis }) => {
      try {
        const ctx = getCtx();

        // Promise.all: all symbols fetched in parallel — single round-trip latency.
        // BBO is required (no soft-fail) so comparisons used for signals always
        // carry a live book for every symbol.
        const markets = await Promise.all(
          symbols.map(async (symbol) => {
            const [ticker, bbo] = await Promise.all([
              ctx.info.ticker({ symbol }),
              ctx.info.bbo({ symbol }),
            ]);
            return normalizeTicker(symbol, ticker, bbo);
          })
        );

        return ok({
          thesis,         // Passed through as-is
          network: NETWORK,
          count:   markets.length,
          markets,        // Array of NormalizedTicker
        });

      } catch (e) {
        return toolError(`analyze_markets_batch failed: ${String(e)}`);
      }
    }
  );

  // ══ show_orderbook ════════════════════════════════════════════════════════
  server.tool(
    "show_orderbook",

    "Fetch live order book depth for a symbol. Shows bids and asks up to the requested depth.",

    {
      symbol: z.string().describe("Instrument symbol, e.g. BTC-PERP"),
      depth:  z.number().int().min(1).max(100).default(20).describe(
        "Number of price levels to fetch (1–100). Default: 20."
      ),
      user_intent: z.string().optional(),
    },

    READ_ANNOTATION,

    async ({ symbol, depth }) => {
      try {
        const ctx = getCtx();
        const orderbook = await ctx.info.orderbook({ symbol, depth });

        // SDK may return the book as an object with bids/asks,
        // or in some versions as a non-object (legacy). Wrap if needed.
        const data = typeof orderbook === "object" && orderbook !== null
          ? orderbook                    // Already an object — spread it
          : { raw: orderbook };          // Scalar/array — wrap in raw key

        return ok({
          symbol,
          network: NETWORK,
          depth,
          ...data,                       // Spreads bids, asks, etc. from SDK response
        });

      } catch (e) {
        return toolError(`show_orderbook failed for "${symbol}": ${String(e)}`);
      }
    }
  );

  // ══ show_chart ════════════════════════════════════════════════════════════
  server.tool(
    "show_chart",

    "Fetch OHLCV candles for a symbol. " +
    "interval: 1m | 5m | 15m | 1h | 4h | 1d | 1w. " +
    "chart_type: mark (mark price, default) | ltp (last traded price) | index.",

    {
      symbol: z.string().describe("Symbol, e.g. BTC-PERP"),

      interval: z.enum(["1m", "5m", "15m", "1h", "4h", "1d", "1w"])
        .default("1h")
        .describe("Candle interval. Default: 1h."),

      limit: z.number().int().min(1).max(500).default(100).describe(
        "Number of candles to fetch. Default: 100."
      ),

      chart_type: z.enum(["mark", "ltp", "index"])
        .default("mark")
        .describe("Price type. mark = mark price (recommended for perps)."),

      user_intent: z.string().optional(),
    },

    READ_ANNOTATION,

    async ({ symbol, interval, limit, chart_type }) => {
      try {
        const ctx = getCtx();

        // Look up resolution string and seconds-per-candle from our map
        const { resolution, seconds } = INTERVAL_MAP[interval];

        // Calculate time window: `to` = now, `from` = now - (limit * candle_duration)
        const to   = Math.floor(Date.now() / 1000);   // Unix timestamp in seconds
        const from = to - limit * seconds;             // Go back exactly `limit` candles

        // The chart API keys on numeric instrument_id, not a symbol string.
        // On cache hit: O(1), no network. On miss: fetches SDK live (new listings instant).
        const instrumentId = await resolveInstrumentId(ctx, symbol);

        // IChartMethodParams: { instrument_id, resolution, from, to, chart_type }
        const candles = await ctx.info.chart({
          instrument_id: instrumentId,   // SDK expects numeric ID, not "BTC-PERP"
          resolution,                    // "1" | "5" | "15" | "60" | "240" | "1D" | "1W"
          chart_type,                    // "mark" | "ltp" | "index"
          from,
          to,
        });

        return ok({
          symbol,        // Echo human-readable symbol back
          interval,
          chart_type,
          limit,
          network: NETWORK,
          candles,       // Array of OHLCV objects from SDK
        });

      } catch (e) {
        return toolError(`show_chart failed for "${symbol}": ${String(e)}`);
      }
    }
  );

  // ══ show_market_overview ══════════════════════════════════════════════════
  server.tool(
    "show_market_overview",

    "Quick ticker snapshot for a specific set of symbols (price, 24h change, " +
    "funding, OI). Pass the exact instruments you want — this tool does NOT scan " +
    "the whole market. If the user hasn't named any symbols, ask them which ones " +
    "first instead of guessing.",

    {
      // Required intent: the caller must say which instruments to snapshot.
      // Keeping this bounded avoids burning compute fetching dozens of tickers.
      symbols: z.array(z.string()).min(1).max(10).optional().describe(
        "Instruments to snapshot, e.g. ['BTC-PERP','ETH-PERP']. 1–10 symbols."
      ),
      user_intent: z.string().optional(),
    },

    READ_ANNOTATION,

    async ({ symbols }) => {
      try {
        // No symbols → don't guess. Ask the caller to specify (cheap, no SDK call).
        if (!symbols || symbols.length === 0) {
          return ok({
            network: NETWORK,
            needsInput: true,
            message:
              "Which instruments would you like an overview of? " +
              "Provide 1–10 symbols, e.g. ['BTC-PERP','ETH-PERP','SOL-PERP']. " +
              "Use search_markets to discover valid symbols.",
          });
        }

        const ctx = getCtx();

        // Fetch the requested symbols in parallel. No BBO here — overview is a
        // fast, token-efficient read; use analyze_market when a book is needed.
        const markets = await Promise.all(
          symbols.map(async (symbol) => {
            const ticker = await ctx.info.ticker({ symbol });
            return normalizeTicker(symbol, ticker);
          })
        );

        return ok({
          network: NETWORK,
          fetchedAt: new Date().toISOString(),   // Timestamp helps the LLM know data freshness
          markets,
        });

      } catch (e) {
        return toolError(`show_market_overview failed: ${String(e)}`);
      }
    }
  );
}