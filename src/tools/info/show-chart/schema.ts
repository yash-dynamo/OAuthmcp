import { z } from "zod";

export const showChartSchema = {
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
};
