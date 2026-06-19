import { z } from "zod";

export const showMarketOverviewSchema = {
  symbols: z.array(z.string()).min(1).max(10).optional().describe(
    "Instruments to snapshot, e.g. ['BTC-PERP','ETH-PERP']. 1–10 symbols."
  ),
  user_intent: z.string().optional(),
};
