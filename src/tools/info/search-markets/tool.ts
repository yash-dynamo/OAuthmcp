import type { McpServer }       from "@modelcontextprotocol/sdk/server/mcp.js";
import type { HotstuffContext } from "../../../context.ts";
import { ok, toolError }        from "../../../helpers/results.ts";
import { getInstrumentsData }   from "../../../helpers/resolvers.ts";
import { READ_ANNOTATION }      from "../../../constants.ts";
import { searchMarketsSchema }  from "./schema.ts";

export function registerSearchMarkets(server: McpServer, getCtx: () => HotstuffContext) {
  server.tool(
    "search_markets",

    "Find tradeable instruments on Hotstuff. Returns full list or filters by query. " +
    "type='perps' for perpetuals, 'spot' for spot, 'all' for both.",

    searchMarketsSchema,

    READ_ANNOTATION,

    async ({ query, type }) => {
      try {
        let perps: Record<string, unknown>[];
        let spot:  Record<string, unknown>[];

        const cached = getInstrumentsData();
        if (cached) {
          perps = cached.perps;
          spot  = cached.spot;
        } else {
          const result = await getCtx().info.instruments({ type: "all" });
          perps = Array.isArray(result.perps) ? (result.perps as unknown as Record<string, unknown>[]) : [];
          spot  = Array.isArray(result.spot)  ? (result.spot  as unknown as Record<string, unknown>[]) : [];
        }

        if (type === "perps") spot  = [];
        if (type === "spot")  perps = [];

        if (query) {
          const q = query.toLowerCase();
          const filter = (arr: Record<string, unknown>[]) =>
            arr.filter((i) => JSON.stringify(i).toLowerCase().includes(q));
          perps = filter(perps);
          spot  = filter(spot);
        }

        return ok({ type, query, perps, spot });

      } catch (e) {
        return toolError(`search_markets failed: ${String(e)}`);
      }
    }
  );
}
