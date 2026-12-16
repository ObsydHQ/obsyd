import { describe, expect, it } from "vitest";
import { ONE } from "../soroban";
import {
  estimateUsd,
  fmtUsd,
  isPriceFresh,
  parseReflectorPrice,
  type Prices,
} from "../price";
import {
  certificateHref,
  certificateLink,
  certificateShareText,
  sep7PayUri,
  xShareUrl,
} from "../share";

const NOW = 1_797_448_802; // 2026-12-16, matching the live feed check

describe("Reflector price parsing (SEP-40)", () => {
  it("parses the live-shaped XLM price at 14 decimals", () => {
    // Real testnet read 2026-12-16: XLM lastprice 11307109421236 @ 14dp.
    const p = parseReflectorPrice(
      { price: 11307109421236n, timestamp: 1797448500n },
      14,
    );
    expect(p?.price).toBeCloseTo(0.11307109421236, 12);
    expect(p?.timestamp).toBe(1797448500);
  });

  it("returns null for missing, zero, or broken prices (NGN today)", () => {
    expect(parseReflectorPrice(null, 14)).toBeNull();
    expect(parseReflectorPrice({ price: 0n, timestamp: 1n }, 14)).toBeNull();
    expect(parseReflectorPrice({ price: "x", timestamp: 1 }, 14)).toBeNull();
    expect(parseReflectorPrice({}, 14)).toBeNull();
  });

  it("hides stale prices", () => {
    expect(isPriceFresh(NOW - 300, NOW)).toBe(true);
    expect(isPriceFresh(NOW - 31 * 60, NOW)).toBe(false);
    expect(isPriceFresh(NOW + 3600, NOW)).toBe(false);
    expect(isPriceFresh(0, NOW)).toBe(false);
  });

  it("estimates dollars and refuses when stale or missing", () => {
    const prices: Prices = {
      xlmUsd: 0.11307109421236,
      usdcUsd: 0.9997337276689,
      ngnPerUsd: null,
      timestamp: NOW - 300,
      source: "Reflector oracle (Stellar testnet)",
    };
    expect(estimateUsd(100n * ONE, "XLM", prices, NOW)).toBeCloseTo(11.307, 3);
    expect(estimateUsd(10n * ONE, "USDC", prices, NOW)).toBeCloseTo(9.997, 3);
    expect(estimateUsd(100n * ONE, "XLM", { ...prices, timestamp: NOW - 3600 }, NOW)).toBeNull();
    expect(estimateUsd(100n * ONE, "XLM", null, NOW)).toBeNull();
    expect(fmtUsd(11.307)).toBe("$11.31");
  });
});

describe("certificate share links", () => {
  it("builds public and private certificate links", () => {
    expect(certificateHref(1, "XLM")).toBe("/certificate/1");
    expect(certificateHref(2, "USDC")).toBe("/certificate/2?asset=usdc");
    expect(certificateHref(2, "USDC", true)).toBe("/certificate/2?asset=usdc&private=1");
    expect(certificateLink("https://obsyd.example/", 1)).toBe(
      "https://obsyd.example/certificate/1",
    );
  });

  it("writes basic-English X text with plan handles, private-safe", () => {
    const open = certificateShareText({
      goalName: "Rent",
      amountLabel: "10 XLM",
      targetMet: true,
    });
    expect(open).toContain("I saved 10 XLM for Rent");
    expect(open).toContain("@BuildOnStellar @Stellar_Nigeria");
    const priv = certificateShareText({ privateGoal: true });
    expect(priv).not.toContain("Rent");
    expect(priv).not.toContain("10 XLM");
    expect(xShareUrl("hi there", "https://obsyd.example/certificate/1")).toBe(
      "https://x.com/intent/post?text=hi+there&url=https%3A%2F%2Fobsyd.example%2Fcertificate%2F1",
    );
  });
});

describe("SEP-7 payment URI", () => {
  const dest = "GDUFXTO63LVTM2T2ZXUZKQVTWQU5A7GMDTZACAAY6B625YPFHSQSK3YL";
  it("fills amount for XLM with no issuer", () => {
    const uri = sep7PayUri({ destination: dest, amount: "5.00", assetCode: "XLM" });
    expect(uri).toContain("web+stellar:pay?");
    expect(uri).toContain(`destination=${dest}`);
    expect(uri).toContain("amount=5.00");
    expect(uri).not.toContain("asset_code");
  });

  it("requires and includes the USDC issuer", () => {
    expect(() => sep7PayUri({ destination: dest, assetCode: "USDC" })).toThrow(/issuer/);
    const uri = sep7PayUri({
      destination: dest,
      amount: "10",
      assetCode: "USDC",
      assetIssuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
    });
    expect(uri).toContain("asset_code=USDC");
    expect(uri).toContain("asset_issuer=GBBD47IF");
  });

  it("rejects bad amounts and missing destination", () => {
    expect(() => sep7PayUri({ destination: dest, amount: "0" })).toThrow();
    expect(() => sep7PayUri({ destination: dest, amount: "abc" })).toThrow();
    expect(() => sep7PayUri({ destination: " " })).toThrow();
  });
});
