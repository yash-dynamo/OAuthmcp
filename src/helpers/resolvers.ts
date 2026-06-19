// PURPOSE: Map human inputs to the identifiers the Hotstuff SDK needs.
//
//   resolveInstrumentId(ctx, symbol)
//     "BTC" or "BTC-PERP" → numeric instrumentId (required by chart + trade calls)
//     HOT PATH: checks the in-memory map first (O(1), no network).
//     MISS PATH: fetches the full instruments list live from the SDK, rebuilds
//     the map, and retries — so newly listed instruments are available immediately
//     with no waiting period.
//     The JSON file (src/data/instruments.json) is written after each live fetch
//     for debugging and inspection; it is NOT used as the source of truth.
//
//   resolveUser(ctx, userArg?)
//     accountAddress arg | ctx.config.accountAddress → address string
//     Pure function — no SDK calls.
// ═══════════════════════════════════════════════════════════════════════════

import { writeFileSync, mkdirSync } from "node:fs";
import { join, dirname }            from "node:path";
import type { HotstuffContext }     from "../context.ts";

// ── On-disk shape (debug only) ─────────────────────────────────────────────

interface InstrumentsFile {
  updatedAt: string;                       // ISO timestamp of last fetch
  byName:    Record<string, number>;       // UPPERCASE name/base → instrumentId
  perps:     Record<string, unknown>[];    // Raw IPerpInstrument[]
  spot:      Record<string, unknown>[];    // Raw ISpotInstrument[]
}

// Written after every live fetch so the file always reflects the latest state.
// Path: src/data/instruments.json (import.meta.dir = src/helpers → up one level).
const DEBUG_FILE = join(import.meta.dir, "..", "data", "instruments.json");

// ── In-memory state ────────────────────────────────────────────────────────

// O(1) lookup map: UPPERCASE name/base → instrumentId.
// Populated on the first cache miss; hits are free after that.
let instrumentMap = new Map<string, number>();

// Full instruments payload kept in memory for search_markets (no extra SDK call).
let instrumentsData: InstrumentsFile | null = null;

// ── Helpers ────────────────────────────────────────────────────────────────

// Build the lookup map from raw perps + spot arrays.
// Adds two keys per instrument:
//   full name  ("BTC-PERP") → id  (canonical, always added)
//   base symbol ("BTC")     → id  (only if unset, so perps win over spot)
function buildByName(
  perps: Record<string, unknown>[],
  spot:  Record<string, unknown>[]
): Record<string, number> {
  const byName: Record<string, number> = {};

  for (const list of [perps, spot]) {          // perps first → base resolves to perp
    for (const inst of list) {
      const id   = Number(inst.id);
      const name = String(inst.name ?? "").toUpperCase();
      if (!id || Number.isNaN(id) || !name) continue;

      byName[name] = id;
      const base = name.split("-")[0];
      if (base && byName[base] === undefined) byName[base] = id;
    }
  }

  return byName;
}

function hydrate(file: InstrumentsFile): void {
  instrumentsData = file;
  instrumentMap   = new Map(Object.entries(file.byName).map(([k, v]) => [k, v]));
}

// ── Live fetch from SDK ────────────────────────────────────────────────────

/**
 * Fetch the full instruments list from the Hotstuff API, rebuild the
 * in-memory map, and write the result to instruments.json for debugging.
 *
 * Called automatically on every cache miss in resolveInstrumentId, so new
 * listings are available immediately without any scheduled refresh.
 */
export async function refreshInstruments(ctx: HotstuffContext): Promise<void> {
  const result = await ctx.info.instruments({ type: "all" });

  const perps = Array.isArray(result.perps) ? (result.perps as unknown as Record<string, unknown>[]) : [];
  const spot  = Array.isArray(result.spot)  ? (result.spot  as unknown as Record<string, unknown>[]) : [];

  const file: InstrumentsFile = {
    updatedAt: new Date().toISOString(),
    byName:    buildByName(perps, spot),
    perps,
    spot,
  };

  // Persist for debugging/inspection — not used as a source of truth on startup.
  mkdirSync(dirname(DEBUG_FILE), { recursive: true });
  writeFileSync(DEBUG_FILE, JSON.stringify(file, null, 2), "utf-8");

  hydrate(file);

  console.log(
    `[resolvers] Instruments fetched: ${perps.length} perps, ${spot.length} spot ` +
    `(${Object.keys(file.byName).length} lookup keys).`
  );
}

// ── Lookups ────────────────────────────────────────────────────────────────

/**
 * Resolve a symbol string to its numeric instrumentId.
 *
 * HOT PATH  — in-memory map hit:  synchronous O(1), no network call.
 * MISS PATH — map miss:           fetches the full instruments list from the SDK,
 *             rebuilds the map (new listings instantly available), retries once.
 *
 * Accepts full name ("BTC-PERP") or base symbol ("BTC"). Case-insensitive.
 * Called by: show_chart, suggest_trade.
 */
export async function resolveInstrumentId(
  ctx:    HotstuffContext,
  symbol: string
): Promise<number> {
  const key = symbol.trim().toUpperCase();

  // Hot path — already in the map.
  const cached = instrumentMap.get(key);
  if (cached !== undefined) return cached;

  // Miss path — fetch live from the SDK and rebuild the map.
  // This handles both "never loaded" and "instrument added after last fetch".
  await refreshInstruments(ctx);

  const id = instrumentMap.get(key);
  if (id !== undefined) return id;

  // Symbol genuinely doesn't exist even after a fresh fetch.
  throw new Error(
    `Unknown symbol "${symbol}". ` +
    `Use the search_markets tool to find valid symbols (e.g. "BTC-PERP").`
  );
}

/**
 * Return the in-memory instruments payload (perps + spot + updatedAt), or null
 * before the first live fetch. Lets search_markets serve from cache.
 */
export function getInstrumentsData(): InstrumentsFile | null {
  return instrumentsData;
}

// ── User resolver ─────────────────────────────────────────────────────────

/**
 * Resolve the account address for info (read) calls.
 *
 * Priority order:
 *   1. userArg — explicit address passed as a tool argument (highest priority)
 *   2. ctx.config.accountAddress — from env or session header
 *   3. Throws a descriptive error with instructions on how to fix
 */
export function resolveUser(ctx: HotstuffContext, userArg?: string): string {
  const addr = userArg?.trim() || ctx.config.accountAddress;

  if (!addr) {
    throw new Error(
      "Account address is required. " +
      "Pass accountAddress as a tool argument, " +
      "or add x-hotstuff-account-address to .cursor/mcp.json headers."
    );
  }

  return addr;
}