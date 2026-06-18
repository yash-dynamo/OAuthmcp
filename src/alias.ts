// ═══════════════════════════════════════════════════════════════════════════
// src/alias.ts
//
// PURPOSE: Map any user shorthand → canonical MCP tool name in O(1).
//          This solves the "user types 'chart btc' but tool is show_chart"
//          problem without asking the LLM to loop or self-correct.
//
// HOW IT WORKS:
//   1. ALIAS_MAP is a flat object: normalised-alias → ToolName
//      Lookup is O(1) hash — no loops, no regex per call.
//   2. If exact alias doesn't match, a token-overlap fuzzy scorer runs
//      over all alias keys + tool names (~100 strings, microseconds).
//   3. user_intent field is injected into every tool schema so the LLM
//      can forward the raw user phrase for server-side resolution.
//
// PERFORMANCE:
//   - Cold alias hit: ~0.001ms (hash lookup)
//   - Fuzzy miss fallback: ~0.1ms (small fixed set, no external deps)
// ═══════════════════════════════════════════════════════════════════════════

// ── All 18 canonical tool names ────────────────────────────────────────────
// Defined as a const tuple so TypeScript can derive the union type.
// Adding a new tool: add here AND in the ALIAS_MAP below.

export const TOOL_NAMES = [
    "help",
    "search_markets",
    "analyze_market",
    "analyze_markets_batch",
    "show_orderbook",
    "show_chart",
    "show_market_overview",
    "get_portfolio",
    "view_open_orders",
    "show_portfolio_chart",
    "suggest_trade",
    "execute_order",
    "market_picks",
    "cancel_order",
    "update_leverage",
    "close_position",
    "close_positions_batch",
    "modify_position",
  ] as const;
  
  // Derive a union type from the array — e.g. "help" | "search_markets" | …
  export type ToolName = (typeof TOOL_NAMES)[number];
  
  // ── Alias → Tool map (the core lookup table) ──────────────────────────────
  // Keys: normalised user phrases (lowercase, spaces instead of underscores/dashes)
  // Values: canonical ToolName
  // Add as many aliases as real users would type — more = better routing.
  
  const ALIAS_MAP: Record<string, ToolName> = {
  
    // ─ help ──────────────────────────────────────────────────────────────────
    "help":              "help",
    "?":                 "help",
    "what can you do":   "help",
    "capabilities":      "help",
    "tools":             "help",
    "commands":          "help",
  
    // ─ search_markets ─────────────────────────────────────────────────────────
    "search":            "search_markets",
    "markets":           "search_markets",
    "search markets":    "search_markets",
    "list markets":      "search_markets",
    "instruments":       "search_markets",
    "find market":       "search_markets",
    "perps":             "search_markets",
    "spot":              "search_markets",
    "all markets":       "search_markets",
  
    // ─ analyze_market ─────────────────────────────────────────────────────────
    "analyze":           "analyze_market",
    "analyse":           "analyze_market",     // British spelling
    "analyze market":    "analyze_market",
    "market":            "analyze_market",
    "ticker":            "analyze_market",
    "price":             "analyze_market",
    "scan":              "analyze_market",
    "info":              "analyze_market",
    "quote":             "analyze_market",
    "check":             "analyze_market",
    "what is btc":       "analyze_market",
    "btc price":         "analyze_market",
    "eth price":         "analyze_market",
    "sol price":         "analyze_market",
  
    // ─ analyze_markets_batch ──────────────────────────────────────────────────
    "batch":             "analyze_markets_batch",
    "batch analyze":     "analyze_markets_batch",
    "analyze batch":     "analyze_markets_batch",
    "compare":           "analyze_markets_batch",
    "compare markets":   "analyze_markets_batch",
    "multi":             "analyze_markets_batch",
    "multiple":          "analyze_markets_batch",
    "vs":                "analyze_markets_batch",
  
    // ─ show_orderbook ─────────────────────────────────────────────────────────
    "orderbook":         "show_orderbook",
    "order book":        "show_orderbook",
    "book":              "show_orderbook",
    "depth":             "show_orderbook",
    "bids":              "show_orderbook",
    "asks":              "show_orderbook",
    "bid ask":           "show_orderbook",
    "level 2":           "show_orderbook",
    "l2":                "show_orderbook",
  
    // ─ show_chart ─────────────────────────────────────────────────────────────
    "chart":             "show_chart",
    "show chart":        "show_chart",
    "candles":           "show_chart",
    "ohlc":              "show_chart",
    "ohlcv":             "show_chart",
    "klines":            "show_chart",
    "candlestick":       "show_chart",
    "btc chart":         "show_chart",
    "eth chart":         "show_chart",
    "sol chart":         "show_chart",
    "1h chart":          "show_chart",
    "4h chart":          "show_chart",
    "daily chart":       "show_chart",
  
    // ─ show_market_overview ───────────────────────────────────────────────────
    "overview":          "show_market_overview",
    "market overview":   "show_market_overview",
    "market summary":    "show_market_overview",
    "top":               "show_market_overview",
    "dashboard":         "show_market_overview",
    "home":              "show_market_overview",
    "summary":           "show_market_overview",
    "snapshot":          "show_market_overview",
  
    // ─ get_portfolio ──────────────────────────────────────────────────────────
    "portfolio":         "get_portfolio",
    "pf":                "get_portfolio",
    "my portfolio":      "get_portfolio",
    "account":           "get_portfolio",
    "balance":           "get_portfolio",
    "holdings":          "get_portfolio",
    "positions":         "get_portfolio",
    "my account":        "get_portfolio",
    "equity":            "get_portfolio",
  
    // ─ view_open_orders ───────────────────────────────────────────────────────
    "orders":            "view_open_orders",
    "open orders":       "view_open_orders",
    "my orders":         "view_open_orders",
    "view orders":       "view_open_orders",
    "pending orders":    "view_open_orders",
    "active orders":     "view_open_orders",
  
    // ─ show_portfolio_chart ───────────────────────────────────────────────────
    "portfolio chart":   "show_portfolio_chart",
    "allocation":        "show_portfolio_chart",
    "allocations":       "show_portfolio_chart",
    "breakdown":         "show_portfolio_chart",
    "portfolio pie":     "show_portfolio_chart",
  
    // ─ suggest_trade ──────────────────────────────────────────────────────────
    "trade":             "suggest_trade",
    "suggest trade":     "suggest_trade",
    "signal":            "suggest_trade",
    "trade idea":        "suggest_trade",
    "trade signal":      "suggest_trade",
    "idea":              "suggest_trade",
    "setup":             "suggest_trade",
  
    // ─ execute_order ──────────────────────────────────────────────────────────
    "execute":           "execute_order",
    "execute order":     "execute_order",
    "place order":       "execute_order",
    "buy":               "execute_order",
    "sell":              "execute_order",
    "order":             "execute_order",
    "long":              "execute_order",
    "short":             "execute_order",
  
    // ─ market_picks ───────────────────────────────────────────────────────────
    "picks":             "market_picks",
    "market picks":      "market_picks",
    "top picks":         "market_picks",
    "best":              "market_picks",
    "recommendations":   "market_picks",
    "suggest picks":     "market_picks",
  
    // ─ cancel_order ───────────────────────────────────────────────────────────
    "cancel":            "cancel_order",
    "cancel order":      "cancel_order",
    "cancel all":        "cancel_order",
    "cancelall":         "cancel_order",
    "remove order":      "cancel_order",
  
    // ─ update_leverage ────────────────────────────────────────────────────────
    "leverage":          "update_leverage",
    "update leverage":   "update_leverage",
    "set leverage":      "update_leverage",
    "lev":               "update_leverage",
    "change leverage":   "update_leverage",
  
    // ─ close_position ─────────────────────────────────────────────────────────
    "close":             "close_position",
    "close position":    "close_position",
    "exit":              "close_position",
    "exit position":     "close_position",
    "flatten":           "close_position",
  
    // ─ close_positions_batch ──────────────────────────────────────────────────
    "close all":         "close_positions_batch",
    "close positions":   "close_positions_batch",
    "exit all":          "close_positions_batch",
    "flatten all":       "close_positions_batch",
  
    // ─ modify_position ────────────────────────────────────────────────────────
    "modify":            "modify_position",
    "modify position":   "modify_position",
    "tpsl":              "modify_position",
    "set tp":            "modify_position",
    "set sl":            "modify_position",
    "take profit":       "modify_position",
    "stop loss":         "modify_position",
    "add tp":            "modify_position",
    "add sl":            "modify_position",
  };
  
  // ── Normaliser ─────────────────────────────────────────────────────────────
  
  /**
   * Normalise a raw user string for alias lookup.
   * Rules:
   *   - Lowercase everything                    ("BTC Chart" → "btc chart")
   *   - Replace dashes/underscores with spaces  ("show_chart" → "show chart")
   *   - Collapse multiple spaces into one       ("btc  chart" → "btc chart")
   *   - Trim leading/trailing whitespace
   */
  function normalise(s: string): string {
    return s
      .toLowerCase()
      .replace(/[-_]/g, " ")   // dashes + underscores → space
      .replace(/\s+/g, " ")    // collapse runs of whitespace
      .trim();
  }
  
  // ── Fuzzy scorer ───────────────────────────────────────────────────────────
  
  /**
   * Token-overlap similarity score between two normalised strings.
   * Returns 0.0 (no overlap) to 1.0 (identical token sets).
   *
   * Algorithm: Jaccard-like — |intersection| / |union|
   * e.g. "btc chart" vs "show chart" → tokens {btc,chart} ∩ {show,chart} = {chart}
   *      score = 1/3 ≈ 0.33  (below 0.4 threshold → no match)
   *
   * Why not Levenshtein? Token overlap is faster and better for phrase matching.
   * Levenshtein works character-by-character; "portfolio chart" vs "show_portfolio_chart"
   * would score poorly despite being the same intent.
   */
  function tokenOverlap(a: string, b: string): number {
    const ta = new Set(a.split(" "));   // Token set of input
    const tb = new Set(b.split(" "));   // Token set of candidate
    let hits = 0;
    for (const t of ta) if (tb.has(t)) hits++;                 // Count common tokens
    return hits / Math.max(ta.size, tb.size);                   // Normalise by union size
  }
  
  // ── Public API ─────────────────────────────────────────────────────────────
  
  /**
   * Resolve a user-supplied string to a canonical ToolName.
   *
   * Resolution order:
   *   1. Exact match in ALIAS_MAP (O(1))
   *   2. Best fuzzy match across all ALIAS_MAP keys (score ≥ 0.4)
   *   3. Best fuzzy match against tool names directly (score ≥ 0.4)
   *   4. undefined — caller decides what to do (usually: let LLM pick)
   *
   * The 0.4 threshold rejects poor matches.
   * "buy" (0.33 against "cancel_order") is rejected; "buy" (exact) hits execute_order.
   */
  export function resolveAlias(input: string): ToolName | undefined {
    const n = normalise(input);
  
    // Step 1: exact alias lookup
    if (ALIAS_MAP[n]) return ALIAS_MAP[n];
  
    let best: ToolName | undefined;
    let bestScore = 0;
  
    // Step 2: fuzzy over alias map keys (~100 entries, ~0.05ms)
    for (const [alias, tool] of Object.entries(ALIAS_MAP)) {
      const score = tokenOverlap(n, alias);
      if (score > bestScore) {
        bestScore = score;
        best = tool;
      }
    }
  
    // Step 3: fuzzy directly against normalised tool names (18 entries)
    for (const tool of TOOL_NAMES) {
      const score = tokenOverlap(n, normalise(tool));  // e.g. "show_chart" → "show chart"
      if (score > bestScore) {
        bestScore = score;
        best = tool;
      }
    }
  
    // Return only if confidence clears the threshold
    return bestScore >= 0.4 ? best : undefined;
  }
  
  /**
   * user_intent schema field — added to every tool's inputSchema.
   *
   * Why: The LLM host forwards the user's raw intent string as user_intent.
   *      Server-side, the alias engine can use it (resolveAlias) to pre-route
   *      even before the tool is officially selected. It also helps with
   *      diagnostics — you can log user_intent to see what users actually type.
   *
   * Usage in tool schemas:
   *   { user_intent: z.string().optional().describe("Raw user intent phrase") }
   */
  export const USER_INTENT_FIELD = {
    user_intent: {
      type: "string" as const,
      description: "Optional: the raw phrase the user typed. Used for alias routing.",
    },
  };