// Helpers for building exchange request payloads used by write tools.

// nonce: omitted by default so the SDK NonceManager sets it during signing.
// expiresAfter: absolute timestamp in ms.
export function buildBase(overrideNonce?: number, overrideExpiry?: number) {
  return {
    ...(overrideNonce !== undefined ? { nonce: overrideNonce } : {}),
    expiresAfter: overrideExpiry ?? Date.now() + 60_000,
  };
}

// Build SDK order objects with only the fields the exchange msgpack-encodes.
// Avoid spreading tool args — extra/undefined keys can change the signed hash.
export function toSdkOrder(o: {
  instrumentId: number;
  side: "b" | "s";
  positionSide?: "LONG" | "SHORT" | "BOTH";
  price: string;
  size: string;
  tif?: "GTC" | "IOC" | "FOK";
  ro?: boolean;
  po?: boolean;
  cloid?: string;
  triggerPx?: string;
  isMarket?: boolean;
  tpsl?: "" | "tp" | "sl";
  grouping?: "" | "position" | "normal";
}) {
  return {
    instrumentId: o.instrumentId,
    side: o.side,
    positionSide: o.positionSide ?? "BOTH",
    price: o.price,
    size: o.size,
    tif: o.tif ?? "GTC",
    ro: o.ro ?? false,
    po: o.po ?? false,
    cloid: o.cloid ?? `mcp${Date.now()}`,
    triggerPx: o.triggerPx ?? "",
    isMarket: o.isMarket ?? false,
    tpsl: o.tpsl ?? "",
    grouping: o.grouping ?? "position",
  };
}
