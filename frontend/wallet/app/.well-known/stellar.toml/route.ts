// SEP-1: Obsyd's stellar.toml — tells Stellar apps and anchors what Obsyd is.
//
// Honest scope: Obsyd is a wallet, not an anchor and not an asset issuer.
// Practice cash-in/out runs through Stellar's public test anchor (SEP-10 +
// SEP-24). Real cash-out needs a licensed partner and is roadmap only, so no
// transfer server is declared here.
const TOML = `# Obsyd — fingerprint wallet with GoalVault savings boxes (Stellar testnet)
VERSION = "0.1.0"
NETWORK_PASSPHRASE = "Test SDF Network ; September 2015"

[DOCUMENTATION]
ORG_NAME = "Obsyd"
ORG_URL = "https://github.com/ObsydHQ/obsyd"
ORG_DESCRIPTION = "Passkey fingerprint wallet on Stellar Soroban. Inside Obsyd, GoalVault helps you save for rent, school and business in a locked box only your fingerprint can open. Testnet only, practice money, not audited."
ORG_GITHUB = "ObsydHQ"

[[CURRENCIES]]
code = "USDC"
issuer = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5"
status = "test"
is_asset_anchored = false
anchor_asset_type = "crypto"
desc = "Circle testnet USDC used for GoalVault practice-dollar goal boxes. Obsyd does not issue USDC."

[[CURRENCIES]]
code = "native"
status = "test"
is_asset_anchored = false
anchor_asset_type = "crypto"
desc = "XLM, the native asset of the Stellar network. Used for GoalVault XLM goal boxes on testnet."
`;

export function GET() {
  return new Response(TOML, {
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "access-control-allow-origin": "*",
      "cache-control": "public, max-age=3600",
    },
  });
}
