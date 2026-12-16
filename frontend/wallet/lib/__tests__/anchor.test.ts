import { describe, expect, it } from "vitest";
import {
  anchorStatusText,
  assetLabel,
  isAnchorDone,
  parseStellarToml,
  validateAnchorAmount,
  type AnchorAsset,
} from "../anchor";

const TOML = `
ACCOUNTS = ["GCSGSR6KQQ5BP2FXVPWRL6SWPUSFWLVONLIBJZUKTVQB5FYJFVL6XOXE"]
SIGNING_KEY = "GCHLHDBOKG2JWMJQBTLSL5XG6NO7ESXI2TAQKZXCXWXB5WI2X6W233PR"
WEB_AUTH_ENDPOINT = "https://testanchor.stellar.org/auth"
TRANSFER_SERVER_SEP0024 = "https://testanchor.stellar.org/sep24"

[[CURRENCIES]]
code = "SRT"
issuer = "GCDNJUBQSX7AJWLJACMJ7I4BC3Z47BQUTMHEICZLE6MU4KQBRYG5JY6B"
status = "test"

[[CURRENCIES]]
code = "USDC"
issuer = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5"
status = "test"

[DOCUMENTATION]
ORG_NAME = "Stellar Development Foundation"
`;

describe("parseStellarToml", () => {
  it("reads SEP-10/SEP-24 endpoints and currencies", () => {
    const { keys, currencies } = parseStellarToml(TOML);
    expect(keys.WEB_AUTH_ENDPOINT).toBe("https://testanchor.stellar.org/auth");
    expect(keys.TRANSFER_SERVER_SEP0024).toBe(
      "https://testanchor.stellar.org/sep24",
    );
    expect(currencies).toEqual([
      {
        code: "SRT",
        issuer: "GCDNJUBQSX7AJWLJACMJ7I4BC3Z47BQUTMHEICZLE6MU4KQBRYG5JY6B",
      },
      {
        code: "USDC",
        issuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
      },
    ]);
    // Documentation keys must not leak into top-level keys.
    expect(keys.ORG_NAME).toBeUndefined();
  });
});

describe("anchor amount limits", () => {
  const usdc: AnchorAsset = { code: "USDC", label: "", min: 1, max: 10 };
  it("accepts inside limits, rejects outside", () => {
    expect(validateAnchorAmount("5", usdc)).toBeNull();
    expect(validateAnchorAmount("0.5", usdc)).toMatch(/Smallest/);
    expect(validateAnchorAmount("11", usdc)).toMatch(/Biggest/);
    expect(validateAnchorAmount("", usdc)).toMatch(/Enter/);
    expect(validateAnchorAmount("abc", usdc)).toMatch(/Enter/);
  });
});

describe("anchor status words", () => {
  it("uses plain English and knows finished states", () => {
    expect(anchorStatusText("incomplete")).toMatch(/anchor window/);
    expect(anchorStatusText("pending_user_transfer_start")).toMatch(/Send/);
    expect(anchorStatusText("completed")).toMatch(/Done/);
    expect(isAnchorDone("completed")).toBe(true);
    expect(isAnchorDone("incomplete")).toBe(false);
  });
  it("labels practice assets honestly", () => {
    expect(assetLabel("USDC")).toMatch(/practice/);
    expect(assetLabel("native")).toMatch(/XLM/);
  });
});
