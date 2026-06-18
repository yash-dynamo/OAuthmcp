// PURPOSE: The "help" tool — the first tool every new user should call.
//          Returns a grouped capability list with one-line descriptions.
//
// DESIGN: Minimal tokens. The LLM doesn't need Zod schemas or SDK calls —
//         just a static JSON object describing what the server can do.
//         This is the cheapest possible tool call.
// ═══════════════════════════════════════════════════════════════════════════

import { z }        from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { ok }            from "../helpers/results.ts";
import { READ_ANNOTATION } from "../constants.ts";
import { TOOL_NAMES }    from "../alias.ts";

/**
 * Register the help tool on the McpServer instance.
 * Called once from tools/index.ts during server setup.
 *
 * server.tool() signature:
 *   name        — the canonical tool name (what the LLM calls)
 *   description — shown to the LLM in its tool list (keep it concise)
 *   inputSchema — Zod shape describing accepted arguments
 *   options     — annotations, etc.
 *   handler     — async function that receives validated args
 */
export function registerHelp(server: McpServer) {
  server.tool(
    "help",

    // Description shown to the LLM — tells it when to use this tool
    "List all available Hotstuff tools grouped by purpose. Call this first to discover capabilities.",

    {
      // user_intent is the global augmentation field — every tool has it.
      // The LLM forwards the user's raw phrase here; our alias engine can use it.
      user_intent: z.string().optional().describe(
        "Optional: the raw phrase the user typed. Used for routing."
      ),
    },

    // READ_ANNOTATION: this tool is safe, read-only, bounded output
    READ_ANNOTATION,

    // Handler: no async work needed — pure static object
    async () => ok({
      totalTools: TOOL_NAMES.length,    // 18 tools total

      // Groups mirror the JSON spec: capabilities / market / account / trading
      groups: {
        capabilities: [
          "help — this command",
        ],

        market: [
          "search_markets  — find instruments (perps/spot/all) by optional query",
          "analyze_market  — real-time ticker, BBO, funding, OI, sentiment for one symbol",
          "analyze_markets_batch — compare 2–10 symbols in parallel with optional thesis",
          "show_orderbook  — live bid/ask depth (up to 100 levels) for a symbol",
          "show_chart      — OHLCV candles: 1m/5m/15m/30m/1h/4h/1d, mark/ltp/index",
          "show_market_overview — quick BTC-PERP/ETH-PERP/SOL-PERP snapshot",
        ],

        account: [
          "get_portfolio        — equity, positions, collateral [needs accountAddress]",
          "view_open_orders     — paginated open order list [needs accountAddress]",
          "show_portfolio_chart — position allocation breakdown by notional [needs accountAddress]",
        ],

        trading: [
          "suggest_trade        — build a trade signal card (entry, TP, SL) [widget]",
          "market_picks         — ranked list of 1–5 trade ideas [widget]",
          "execute_order        — place signed order(s) on exchange [needs agentPrivateKey]",
          "cancel_order         — cancel by oid/cloid/instrument/all [needs agentPrivateKey]",
          "update_leverage      — two-phase leverage change [needs agentPrivateKey]",
          "close_position       — generate close payload [needs agentPrivateKey]",
          "close_positions_batch— close multiple positions [needs agentPrivateKey]",
          "modify_position      — add/modify/remove TP/SL on a position [needs agentPrivateKey]",
        ],
      },

      // Helpful tips right in the response — the LLM relays these to the user
      tips: [
        "Read tools (market/account) are free — no signing key needed.",
        "Account tools need accountAddress: add x-hotstuff-account-address to .cursor/mcp.json.",
        "Write tools need agentPrivateKey: add x-hotstuff-agent-private-key to .cursor/mcp.json.",
        "Widget tools (suggest_trade, market_picks) show interactive cards in ChatGPT Apps only.",
        "Use analyze_market before suggest_trade so the LLM has real price data.",
      ],
    })
  );
}