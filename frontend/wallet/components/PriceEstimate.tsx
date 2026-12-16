"use client";

// Dollar estimate under an XLM/USDC amount, from the Reflector oracle.
// Estimate only: price can change, and this is not a cash-out rate.
// If the price is missing or stale, this shows nothing at all.
import { useEffect, useState } from "react";
import {
  estimateUsd,
  fetchPrices,
  fmtNgn,
  fmtUsd,
  type Prices,
} from "@/lib/price";
import type { GoalAsset } from "@/lib/goalvault";

export function usePrices(): Prices | null {
  const [prices, setPrices] = useState<Prices | null>(null);
  useEffect(() => {
    let alive = true;
    void fetchPrices().then((p) => {
      if (alive) setPrices(p);
    });
    return () => {
      alive = false;
    };
  }, []);
  return prices;
}

export function PriceEstimate({
  stroops,
  asset,
  variant = "compact",
  hide = false,
}: {
  stroops: bigint;
  asset: GoalAsset;
  variant?: "compact" | "full";
  hide?: boolean;
}) {
  const prices = usePrices();
  if (hide) return null;
  const usd = estimateUsd(stroops, asset, prices);
  if (usd === null || !prices) return null;
  const ngn =
    prices.ngnPerUsd !== null ? fmtNgn(usd * prices.ngnPerUsd) : null;

  if (variant === "compact") {
    return (
      <span className="o-muted" style={{ fontSize: "0.8rem" }}>
        ≈ {ngn ? `${ngn} · ` : ""}
        {fmtUsd(usd)} estimate only
      </span>
    );
  }

  const time = new Date(prices.timestamp * 1000).toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });
  return (
    <p className="o-muted" style={{ margin: 0, fontSize: "0.82rem", lineHeight: 1.55 }}>
      ≈ <strong style={{ color: "var(--text)" }}>{fmtUsd(usd)}</strong>
      {ngn ? (
        <>
          {" "}· ≈ <strong style={{ color: "var(--text)" }}>{ngn}</strong>
        </>
      ) : null}{" "}
      estimate. Price from {prices.source} at {time}. Estimate only — price
      can change, and this is not a cash-out rate.
      {ngn
        ? ""
        : " Naira is not on the testnet price feed yet, so we show dollars only and do not invent a naira rate."}
    </p>
  );
}
