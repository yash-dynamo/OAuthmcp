import { z } from "zod";

export const viewOpenOrdersSchema = {
  accountAddress: z.string().optional(),
  user:           z.string().optional(),
  page:  z.number().int().min(1).default(1).describe("Page number (1-based). Default: 1."),
  limit: z.number().int().min(1).max(100).default(20).describe(
    "Orders per page (1–100). Default: 20."
  ),
  user_intent: z.string().optional(),
};
