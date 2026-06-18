// PURPOSE: Account read tools — require accountAddress but NOT a signing key.
//
// TOOLS:
//   get_portfolio        — equity, collateral, margin → widget (portfolio.html)
//   view_open_orders     — paginated open orders → JSON text
//   show_portfolio_chart — open-position allocation by notional → widget (portfolio.html)
//
// CREDENTIAL GATE:
//   If accountAddress is missing from both tool args and session config,
//   these tools return a credentialRequest() widget instead of throwing.
//   The widget prompts the user to add the header to .cursor/mcp.json.
//
// SDK CALLS:
//   ctx.info.accountSummary({ user }) — equity, available balance, collateral, margin
//   ctx.info.positions({ user })      — list of open positions (IPosition[])
//   ctx.info.openOrders({ user })     — paginated open orders
// ═══════════════════════════════════════════════════════════════════════════

import { z }                    from "zod";
import type { McpServer }       from "@modelcontextprotocol/sdk/server/mcp.js";
import type { HotstuffContext } from "../context.ts";
import {
  buildWidget,
  ok,
  toolError,
  credentialRequest,
} from "../helpers/results.ts";
import {
  formatAllocation,
  formatPortfolioSummary,
} from "../helpers/markdown.ts";
import { resolveUser }          from "../helpers/resolvers.ts";
import { WIDGET_ANNOTATION, READ_ANNOTATION, NETWORK } from "../constants.ts";

/**
 * Register all 3 account tools.
 * getCtx returns the current session context (set once in index.ts per session).
 */
export function registerAccountTools(server: McpServer, getCtx: () => HotstuffContext) {

  // ══ get_portfolio ═════════════════════════════════════════════════════════
  server.tool(
    "get_portfolio",

    "Fetch account equity, collateral, and margin breakdown (accountSummary). " +
    "Does NOT list every open position — that table can be huge and isn't needed " +
    "to read account health; use view_open_orders or show_portfolio_chart for " +
    "position detail. Returns a widget card in ChatGPT Apps. Requires accountAddress.",

    {
      // accountAddress can come from tool arg (ad-hoc) or session header (persistent)
      accountAddress: z.string().optional().describe(
        "Override account address. Falls back to x-hotstuff-account-address header."
      ),
      // 'user' is an alias — some users type 'user' instead of 'accountAddress'
      user: z.string().optional().describe("Alias for accountAddress."),
      user_intent: z.string().optional(),
    },

    WIDGET_ANNOTATION,  // Widget — not destructive, not read-only

    async ({ accountAddress, user }) => {
      try {
        const ctx = getCtx();

        // Resolve address: arg wins, then header, then env. Fail → credential request.
        let userAddr: string;
        try {
          // resolveUser prioritises: (user ?? accountAddress) arg → ctx.config.accountAddress
          userAddr = resolveUser(ctx, user ?? accountAddress);
        } catch {
          // Missing address → show credential widget instead of a hard error
          return credentialRequest(["accountAddress"]);
        }

        // Single SDK call. accountSummary already carries equity, available
        // balance, collateral and margin — no separate positions() fetch needed.
        const summary = await ctx.info.accountSummary({ user: userAddr });

        // Pass the raw SDK response straight through (field names match the SDK).
        // buildWidget returns structuredContent for ChatGPT Apps +
        // JSON text fallback for Cursor/Claude Desktop.
        const data = {
          network: NETWORK,
          address: userAddr,
          summary,
        };

        return buildWidget("portfolio", data, formatPortfolioSummary({
          network: NETWORK,
          address: userAddr,
          summary,
        }));

      } catch (e) {
        return toolError(`get_portfolio failed: ${String(e)}`);
      }
    }
  );

  // ══ view_open_orders ══════════════════════════════════════════════════════
  server.tool(
    "view_open_orders",

    "List open orders for an account. Supports pagination. Requires accountAddress.",

    {
      accountAddress: z.string().optional(),
      user:           z.string().optional(),
      // Pagination: page 1-based, limit capped at 100
      page:  z.number().int().min(1).default(1).describe("Page number (1-based). Default: 1."),
      limit: z.number().int().min(1).max(100).default(20).describe(
        "Orders per page (1–100). Default: 20."
      ),
      user_intent: z.string().optional(),
    },

    READ_ANNOTATION,   // Read-only — just lists orders

    async ({ accountAddress, user, page, limit }) => {
      try {
        const ctx = getCtx();

        let userAddr: string;
        try {
          userAddr = resolveUser(ctx, user ?? accountAddress);
        } catch {
          return credentialRequest(["accountAddress"]);
        }

        // Single SDK call — SDK handles pagination internally
        const orders = await ctx.info.openOrders({ user: userAddr, page, limit });

        return ok({
          network: NETWORK,
          page,
          limit,
          orders,    // Raw orders — we don't normalise these (too many fields)
        });

      } catch (e) {
        return toolError(`view_open_orders failed: ${String(e)}`);
      }
    }
  );

  // ══ show_portfolio_chart ══════════════════════════════════════════════════
  server.tool(
    "show_portfolio_chart",

    "Allocation breakdown of the latest open positions by notional USD value " +
    "(like a pie chart). Shows at most the 5 most recently updated positions. " +
    "Returns a widget in ChatGPT Apps. Requires accountAddress.",

    {
      accountAddress: z.string().optional(),
      user:           z.string().optional(),
      user_intent:    z.string().optional(),
    },

    WIDGET_ANNOTATION,

    async ({ accountAddress, user }) => {
      try {
        const ctx = getCtx();

        let userAddr: string;
        try {
          userAddr = resolveUser(ctx, user ?? accountAddress);
        } catch {
          return credentialRequest(["accountAddress"]);
        }

        // positions() returns IPosition[] (not paginated). Field names match the
        // SDK: instrument, position_side, position_value, updated_at.
        const positions = await ctx.info.positions({ user: userAddr }) as Record<string, unknown>[];

        // Keep only the 5 most recently updated positions — that's all the widget
        // needs and avoids shipping a huge table for accounts with many legs.
        const latest = [...positions]
          .sort((a, b) => Number(b.updated_at ?? 0) - Number(a.updated_at ?? 0))
          .slice(0, 5);

        const allocations = latest.map((p) => ({
          symbol:   String(p.instrument ?? p.instrument_id ?? "UNKNOWN"),
          notional: Number(p.position_value ?? 0),   // USD value of the position
          side:     String(p.position_side ?? "LONG").toUpperCase() === "SHORT"
            ? "short"
            : "long",
        }));

        // Largest positions first in the chart
        allocations.sort((a, b) => b.notional - a.notional);

        const data = {
          network: NETWORK,
          type: "allocation_chart",
          allocations,
        };

        return buildWidget("portfolio", data, formatAllocation({
          network: NETWORK,
          type: "allocation_chart",
          allocations,
        }));

      } catch (e) {
        return toolError(`show_portfolio_chart failed: ${String(e)}`);
      }
    }
  );
}
