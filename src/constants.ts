// ═══════════════════════════════════════════════════════════════════════════
// src/constants.ts
//
// PURPOSE: All shared literal values in one place.
//          No logic here — just named constants.
//
// CATEGORIES:
//   MCP annotations    — tell the host how each tool behaves (read/write/widget)
//   Widget URIs        — MCP resource URIs for the HTML widget files
//   Chart intervals    — maps user-facing interval strings to SDK params
//   Overview symbols   — the 3 symbols shown by show_market_overview
//   Exchange op codes  — mirrors SDK op codes for signing diagnostics
//   Network label      — reflects HOTSTUFF_NETWORK ("mainnet" | "testnet")
// ═══════════════════════════════════════════════════════════════════════════

import { resolveNetwork, type Network } from "./config.ts";

// ── MCP Tool Annotations ───────────────────────────────────────────────────
// Annotations are hints to the MCP host about what a tool does.
// They don't gate access — they inform UI and safety layers.

/**
 * READ_ANNOTATION: tool only reads data, never mutates.
 * readOnlyHint: true  → host can show "safe to run" indicator
 * openWorldHint: false → tool has a defined, bounded set of outputs
 */
export const READ_ANNOTATION = {
    readOnlyHint:  true,
    openWorldHint: false,
  } as const;
  
  /**
   * WRITE_ANNOTATION: tool mutates state (places/cancels orders).
   * destructiveHint: true → host should prompt user confirmation in some UIs
   */
  export const WRITE_ANNOTATION = {
    readOnlyHint:    false,
    destructiveHint: true,
    openWorldHint:   false,
  } as const;
  
  /**
   * WIDGET_ANNOTATION: tool renders a UI widget. Not destructive on its own
   * (the widget has a confirm button that calls execute_order).
   */
  export const WIDGET_ANNOTATION = {
    readOnlyHint:    false,
    destructiveHint: false,
    openWorldHint:   false,
  } as const;
  
  // ── Widget Resource URIs ───────────────────────────────────────────────────
  // These are MCP resource URIs — the host fetches the HTML from the server
  // when it needs to display a widget. See server.ts resource registration.
  
  export const WIDGET_URIS = {
    credentials: "ui://widget/credentials.html",   // Credential input form
    portfolio:   "ui://widget/portfolio.html",      // Account + positions display
    tradeSignal: "ui://widget/trade-signal.html",   // Trade signal card + confirm button
  } as const;
  
  // ── Chart Interval Map ────────────────────────────────────────────────────
  // Maps the user-facing interval string to the SDK's resolution + seconds.
  // resolution values mirror the SDK `SupportedChartResolutions` union EXACTLY:
  //   "1" | "5" | "15" | "60" | "240" | "1D" | "1W"   (note: no "30").
  // seconds: used to calculate `from` timestamp: from = now - (limit * seconds)
  
  export type ChartResolution = "1" | "5" | "15" | "60" | "240" | "1D" | "1W";
  
  export const INTERVAL_MAP: Record<string, { resolution: ChartResolution; seconds: number }> = {
    "1m":  { resolution: "1",   seconds: 60      },  // 1 minute candles
    "5m":  { resolution: "5",   seconds: 300     },  // 5 minute candles
    "15m": { resolution: "15",  seconds: 900     },  // 15 minute candles
    "1h":  { resolution: "60",  seconds: 3600    },  // 1 hour candles (most common)
    "4h":  { resolution: "240", seconds: 14400   },  // 4 hour candles
    "1d":  { resolution: "1D",  seconds: 86400   },  // Daily candles
    "1w":  { resolution: "1W",  seconds: 604800  },  // Weekly candles
  };
  
  // ── Exchange Op Codes ──────────────────────────────────────────────────────
  // Used in buildSigningDiagnostic() to tag what operation is being signed.
  // Mirrors the SDK's internal EXCHANGE_OP_CODES constant.
  // Used for signing diagnostics — hash + sign the msgpack payload for verification.
  
  export const EXCHANGE_OP_CODES = {
    placeOrder:            1,   // execute_order
    cancelAll:            10,   // cancel_order method=all
    cancelByOid:          11,   // cancel_order method=oid
    cancelByCloid:        12,   // cancel_order method=cloid
    updateLeverage:       20,   // update_leverage
  } as const;
  
  // ── Network Label ─────────────────────────────────────────────────────────
  // Display label shown in tool outputs. Reflects HOTSTUFF_NETWORK so testnet
  // and mainnet responses are clearly distinguishable. Resolved once at module
  // load from the same parser config.ts uses, keeping a single source of truth.
  
  export const NETWORK: Network = resolveNetwork();