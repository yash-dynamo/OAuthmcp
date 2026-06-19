import { z } from "zod";
import { CRED_FIELDS } from "../../credentials.ts";

export const cancelOrderSchema = {
  method: z.enum(["oid", "cloid", "instrument", "all"]).default("all").describe(
    "Cancellation mode. all=cancel everything. instrument=by instrument. oid/cloid=specific orders."
  ),
  cancels: z.array(z.object({
    oid:          z.number().optional().describe("Order ID (for method=oid)"),
    cloid:        z.string().optional().describe("Client order ID (for method=cloid)"),
    instrumentId: z.number().optional().describe("Instrument ID (for method=oid or cloid)"),
  })).optional().describe("Required for method=oid or method=cloid. Array of orders to cancel."),
  instrumentId: z.number().int().positive().optional().describe(
    "Required for method=instrument."
  ),
  expiresAfter: z.number().optional(),
  nonce:        z.number().optional(),
  ...CRED_FIELDS,
  user_intent:  z.string().optional(),
};
