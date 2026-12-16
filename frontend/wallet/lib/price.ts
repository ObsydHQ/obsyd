// Obsyd — dollar price estimate from the Reflector oracle (SEP-40).
//
// Read-only and display-only: nothing trades or cashes out at this price.
// Verified live on testnet 2026-12-16: the Reflector CEX/DEX feed
// (CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63) quotes XLM
// and USDC in USD, fresh within minutes. The Reflector fiat feed
// (CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W) has EUR, GBP,
// MXN and others but NO naira (NGN) — so the app shows a dollar estimate
// only and says so plainly. It never invents a naira rate. If NGN appears
// on the feed later, this module picks it up with no UI change.
//
// Stale or missing price = no estimate shown at all. A wrong number is
// worse than no number.
import { xdr } from "@stellar/stellar-sdk";
import { config } from "./config";
import { readCallPublic } from "./soroban";
import type { GoalAsset } from "./goalvault";

export type Prices = {
  /** USD price of 1 XLM, or null if the feed has none. */
  xlmUsd: number | null;
  /** USD price of 1 USDC, or null if the feed has none. */
  usdcUsd: number | null;
  /** Naira per 1 USD if the fiat feed ever quotes NGN, else null. */
  ngnPerUsd: number | null;
  /** Unix seconds of the newest price used. */
  timestamp: number;
  source: string;
};

/** Hide estimates older than this. Reflector testnet updates every ~5 min. */
export const PRICE_MAX_AGE_SECS = 30 * 60;

export function isPriceFresh(
  timestampSecs: number,
  nowSecs: number,
  maxAgeSecs: number = PRICE_MAX_AGE_SECS,
): boolean {
  return (
    Number.isFinite(timestampSecs) &&
    timestampSecs > 0 &&
    timestampSecs <= nowSecs + 300 &&
    nowSecs - timestampSecs <= maxAgeSecs
  );
}

/** Parse a SEP-40 lastprice result ({ price, timestamp } or null). */
export function parseReflectorPrice(
  raw: unknown,
  decimals: number,
): { price: number; timestamp: number } | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const priceRaw = r.price;
  const tsRaw = r.timestamp;
  let priceBig: bigint | null = null;
  try {
    if (typeof priceRaw === "bigint") priceBig = priceRaw;
    else if (typeof priceRaw === "number" && Number.isFinite(priceRaw))
      priceBig = BigInt(Math.trunc(priceRaw));
    else if (typeof priceRaw === "string" && /^-?\d+$/.test(priceRaw))
      priceBig = BigInt(priceRaw);
  } catch {
    priceBig = null;
  }
  const ts =
    typeof tsRaw === "bigint"
      ? Number(tsRaw)
      : typeof tsRaw === "number"
        ? tsRaw
        : typeof tsRaw === "string"
          ? Number(tsRaw)
          : NaN;
  if (priceBig === null || priceBig <= 0n || !Number.isFinite(ts) || ts <= 0) {
    return null;
  }
  const price = Number(priceBig) / 10 ** decimals;
  if (!Number.isFinite(price) || price <= 0) return null;
  return { price, timestamp: ts };
}

/** Dollar estimate for an amount in stroops (7 decimals), or null. */
export function estimateUsd(
  stroops: bigint,
  asset: GoalAsset,
  prices: Prices | null,
  nowSecs: number = Math.floor(Date.now() / 1000),
): number | null {
  if (!prices || !isPriceFresh(prices.timestamp, nowSecs)) return null;
  const unit = asset === "USDC" ? prices.usdcUsd : prices.xlmUsd;
  if (unit === null) return null;
  const value = (Number(stroops) / 1e7) * unit;
  return Number.isFinite(value) ? value : null;
}

export function fmtUsd(value: number): string {
  const digits = value !== 0 && Math.abs(value) < 0.01 ? 4 : 2;
  return `$${value.toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })}`;
}

export function fmtNgn(value: number): string {
  return `₦${value.toLocaleString("en-NG", { maximumFractionDigits: 0 })}`;
}

// ── live read (cached for a minute; one shared request per page) ───────────

const otherAsset = (symbol: string) =>
  xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Other"), xdr.ScVal.scvSymbol(symbol)]);

let cache: { at: number; promise: Promise<Prices | null> } | null = null;

export function fetchPrices(): Promise<Prices | null> {
  const now = Date.now();
  if (cache && now - cache.at < 60_000) return cache.promise;
  const promise = (async (): Promise<Prices | null> => {
    try {
      const [cexDecimalsRaw, fiatDecimalsRaw] = await Promise.all([
        readCallPublic(config.reflectorCexDex, "decimals"),
        readCallPublic(config.reflectorFiat, "decimals"),
      ]);
      const cexDecimals = Number(cexDecimalsRaw);
      const fiatDecimals = Number(fiatDecimalsRaw);
      const [xlmRaw, usdcRaw, ngnRaw] = await Promise.all([
        readCallPublic(config.reflectorCexDex, "lastprice", [otherAsset("XLM")]),
        readCallPublic(config.reflectorCexDex, "lastprice", [otherAsset("USDC")]),
        readCallPublic(config.reflectorFiat, "lastprice", [otherAsset("NGN")]),
      ]);
      const xlm = parseReflectorPrice(xlmRaw, cexDecimals);
      const usdc = parseReflectorPrice(usdcRaw, cexDecimals);
      // The fiat feed quotes currency per 1 USD base as USD value of 1 unit
      // (e.g. EUR ≈ 1.07). NGN would come back as USD per 1 naira, so
      // naira-per-dollar is its inverse. Null today: no NGN on the feed.
      const ngn = parseReflectorPrice(ngnRaw, fiatDecimals);
      if (!xlm && !usdc) return null;
      return {
        xlmUsd: xlm?.price ?? null,
        usdcUsd: usdc?.price ?? null,
        ngnPerUsd: ngn && ngn.price > 0 ? 1 / ngn.price : null,
        timestamp: Math.max(xlm?.timestamp ?? 0, usdc?.timestamp ?? 0),
        source: "Reflector oracle (Stellar testnet)",
      };
    } catch {
      return null; // no estimate is better than a wrong estimate
    }
  })();
  cache = { at: now, promise };
  return promise;
}
