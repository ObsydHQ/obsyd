// Obsyd — Stellar network configuration (original implementation).
// Defaults to testnet. All values overridable via NEXT_PUBLIC_* env.

export type NetworkName = "testnet" | "public";

export const config = {
  network: (process.env.NEXT_PUBLIC_NETWORK || "testnet") as NetworkName,
  horizonUrl:
    process.env.NEXT_PUBLIC_HORIZON_URL || "https://horizon-testnet.stellar.org",
  sorobanRpcUrl:
    process.env.NEXT_PUBLIC_SOROBAN_RPC_URL || "https://soroban-testnet.stellar.org",
  friendbotUrl:
    process.env.NEXT_PUBLIC_FRIENDBOT_URL ||
    "https://friendbot.stellar.org",
  obsydFactory:
    process.env.NEXT_PUBLIC_OBSYD_FACTORY ||
    "CACLBS5BDDY5ADUJJMATCS6GUM5Z2MU6UP7MSMEQ4GDBVXAYISQSP6PV",
  obsydAccountWasmHash:
    process.env.NEXT_PUBLIC_OBSYD_ACCOUNT_WASM ||
    "61ab2ce34d0d85c0b64f8064647116f8b30f67062096adde06a219a6f24d0494",
  // GoalVault savings contract (contracts/goal_vault), deployed on testnet
  // 2026-12-16 (see docs/GOALVAULT.md). Override via env for a fresh deploy.
  goalVaultContract:
    process.env.NEXT_PUBLIC_GOALVAULT_CONTRACT ||
    "CA6K3XB4DPT77LHVOSTIGW6NAATZAVLXSOZ2YPK6ZVUY3JDLHCR3HS3B",
  // Second GoalVault instance bound to testnet USDC (practice dollars),
  // deployed 2026-12-16, proof 12/12 (docs/GOALVAULT.md). Override via env.
  goalVaultUsdcContract:
    process.env.NEXT_PUBLIC_GOALVAULT_USDC_CONTRACT ||
    "CADZO66HU7MSB4DWXIH5F2LAYWBFND47OHV6BLU5P47TGUOEV4KNOJAQ",
  // Circle testnet USDC. Practice dollars only — no real value.
  usdcIssuer:
    process.env.NEXT_PUBLIC_USDC_ISSUER ||
    "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
  usdcSac:
    process.env.NEXT_PUBLIC_USDC_SAC ||
    "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
  xlmSac:
    process.env.NEXT_PUBLIC_XLM_SAC ||
    "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
  // Reflector oracle (SEP-40) on testnet, read-only price estimates.
  // Verified live 2026-12-16: CEX/DEX feed has XLM + USDC in USD;
  // the fiat feed has no NGN, so the app shows dollars only and never
  // invents a naira rate. Override via env if the feeds move.
  reflectorCexDex:
    process.env.NEXT_PUBLIC_REFLECTOR_CEX_DEX ||
    "CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63",
  reflectorFiat:
    process.env.NEXT_PUBLIC_REFLECTOR_FIAT ||
    "CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W",
};

export const networkPassphrase =
  config.network === "public"
    ? "Public Global Stellar Network ; September 2015"
    : "Test SDF Network ; September 2015";

/** Validate a Stellar account address (G… for accounts, M… for muxed). */
export function looksLikeStellarAddress(addr: string): boolean {
  return /^G[A-Z2-7]{55}$/.test(addr.trim());
}
