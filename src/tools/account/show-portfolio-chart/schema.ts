import { z } from "zod";

export const showPortfolioChartSchema = {
  accountAddress: z.string().optional(),
  user:           z.string().optional(),
  user_intent:    z.string().optional(),
};
