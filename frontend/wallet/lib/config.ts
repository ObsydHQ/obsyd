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
};

export const networkPassphrase =
  config.network === "public"
    ? "Public Global Stellar Network ; September 2015"
    : "Test SDF Network ; September 2015";

/** Validate a Stellar account address (G… for accounts, M… for muxed). */
export function looksLikeStellarAddress(addr: string): boolean {
  return /^G[A-Z2-7]{55}$/.test(addr.trim());
}
