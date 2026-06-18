export function formatPortfolioSummary({
  network,
  address,
  summary,
}: {
  network: string;
  address: string;
  summary: Record<string, unknown>;
}) {
  return [
    "# Portfolio",
    "",
    `- Network: ${network}`,
    `- Address: ${address}`,
    "",
    "```json",
    JSON.stringify(summary, null, 2),
    "```",
  ].join("\n");
}

export function formatAllocation({
  network,
  type,
  allocations,
}: {
  network: string;
  type: string;
  allocations: Array<{ symbol: string; notional: number; side: string }>;
}) {
  const rows = allocations
    .map((row) => `| ${row.symbol} | ${row.notional} | ${row.side} |`)
    .join("\n");

  return [
    "# Portfolio Allocation",
    "",
    `- Network: ${network}`,
    `- Type: ${type}`,
    "",
    "| Asset | Notional | Side |",
    "|--------|----------|------|",
    rows,
  ].join("\n");
}

export function formatTradeSignal({
  network,
  accountAddress,
  symbol,
  side,
  leverage,
  orderType,
  sizeUsd,
  sizeAsset,
  markPrice,
  takeProfit,
  stopLoss,
  reasoning,
}: {
  network: string;
  accountAddress: string;
  symbol: string;
  side: string;
  leverage: number;
  orderType: string;
  sizeUsd: number;
  sizeAsset: number;
  markPrice: number;
  takeProfit?: number;
  stopLoss?: number;
  reasoning: string;
}) {
  return [
    "# Trade Signal",
    "",
    `- Network: ${network}`,
    `- Account: ${accountAddress}`,
    "",
    "| Metric | Value |",
    "|--------|-------|",
    `| Symbol | ${symbol} |`,
    `| Side | ${side} |`,
    `| Leverage | ${leverage}x |`,
    `| Order Type | ${orderType} |`,
    `| Size USD | ${sizeUsd} |`,
    `| Size Asset | ${sizeAsset} |`,
    `| Mark Price | ${markPrice} |`,
    `| Take Profit | ${takeProfit ?? ""} |`,
    `| Stop Loss | ${stopLoss ?? ""} |`,
    "",
    "## Reasoning",
    reasoning,
  ].join("\n");
}

export function formatMarketPicks({
  network,
  type,
  picks,
}: {
  network: string;
  type: string;
  picks: Array<{ symbol: string; side: string; catalyst: string; reasoning: string }>;
}) {
  const rows = picks
    .map((pick) => `| ${pick.symbol} | ${pick.side} | ${pick.catalyst} | ${pick.reasoning} |`)
    .join("\n");

  return [
    "# Market Picks",
    "",
    `- Network: ${network}`,
    `- Type: ${type}`,
    "",
    "| Symbol | Side | Catalyst | Reasoning |",
    "|--------|------|----------|-----------|",
    rows,
  ].join("\n");
}
