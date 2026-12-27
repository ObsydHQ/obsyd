# Obsyd

> Your passkey is your wallet. No seed phrase. No password. Just your biometric —
> securing a smart-contract wallet on **Stellar Soroban**.

**Live app (Stellar testnet, practice money): https://obsyd-org.vercel.app/**

**Demo video (testnet, practice money; swap uses practice tokens): https://x.com/obsydonstellar/status/2137189522555244929**

## Try it in 60 seconds

1. Open https://obsyd-org.vercel.app/ on a phone.
2. Create a wallet with your fingerprint (testnet practice money), or load the
   demo wallet on the dashboard.
3. Send, receive, swap, or practice cash in/out from the dashboard.
4. Open **Goals**, create a Rent goal with the demo wait on, and save a
   small amount.
5. Copy the family support link, open it in another tab, and add a small
   amount. Family can add; only the owner fingerprint can open.
6. Try to open early — the contract refuses. Then use emergency unlock,
   wait, open with your fingerprint, and see the certificate.

## What Obsyd is

Obsyd is an everyday-money wallet on Stellar: fingerprint in, no seed
phrase, send, receive, swap, contacts, practice cash in/out, and
**GoalVault** locked savings for rent, school, or business inside the same
app. GoalVault is one feature among many, with more everyday-money
features coming.

**New hackathon work (Stellar Hacks: Full Orbit, from 16 Dec 2026):**
GoalVault contract and goal screens, family support page, passkey signing
in the app, landing page, USDC goal boxes with templates and reminders,
anchor practice cash in/out (SEP-1/10/24), Reflector dollar estimate,
shareable certificate, Varial family support, and capped session-key
auto-save. App tests passed 107/107 at feature freeze, with CI green.

**Pre-existing Obsyd foundation:** passkey smart-contract wallet
(WebAuthn fingerprint check on-chain, session keys, guardian recovery at
contract level), factory, and the wallet app shell
(dashboard/send/swap/contacts/receive).

**GoalVault testnet contracts:**

- XLM: [`CA6K3XB4DPT77LHVOSTIGW6NAATZAVLXSOZ2YPK6ZVUY3JDLHCR3HS3B`](https://stellar.expert/explorer/testnet/contract/CA6K3XB4DPT77LHVOSTIGW6NAATZAVLXSOZ2YPK6ZVUY3JDLHCR3HS3B)
- USDC: [`CADZO66HU7MSB4DWXIH5F2LAYWBFND47OHV6BLU5P47TGUOEV4KNOJAQ`](https://stellar.expert/explorer/testnet/contract/CADZO66HU7MSB4DWXIH5F2LAYWBFND47OHV6BLU5P47TGUOEV4KNOJAQ)

**Honest limits:** testnet only and unaudited — do not hold real money
yet; mainnet comes after a security audit. Cash in/out is practice via a
test anchor, and swap uses practice tokens. Naira cash-out needs a
licensed partner and KYC and is roadmap only. Guardian recovery is
preview/contract-level in the app today. A private goal hides the balance
in the app only; on-chain money is public.

**Obsyd** is an open-source (MIT) passkey smart-contract wallet for the Stellar
[Soroban](https://stellar.org/soroban) network, with a **blue-black obsidian +
electric-cobalt** neumorphic UI and a focused core-wallet scope.

The heart of it is on-chain: `contracts/obsyd_account` is a Soroban **custom
account** whose `__check_auth` verifies a real WebAuthn assertion — the
host's `signature_payload` is the challenge, the credential is a P-256 key
checked with `secp256r1_verify`, and every credential carries its own replay
nonce. `contracts/obsyd_factory` deploys one per credential
counterfactually, so a wallet address is knowable before the wallet exists.
Alongside it: session keys with per-token spend caps, timelocked guardian
recovery, and atomic `approve` + `swap` batching.

What is finished and what is not, stated plainly: the contracts are written,
tested and **proven on testnet** — a passkey created in a real browser
authorised a payment out of a deployed `obsyd_account` with no other key
involved (see [Proven on testnet](#proven-on-testnet)). The **app is wired
to them**: create a wallet with your fingerprint on the landing page,
then use the dashboard, send/receive, swap, contacts, settings and
GoalVault savings (XLM and USDC dollar boxes) on phone or desktop web
view. A labelled device-key fallback remains for trying the app without a
passkey. Every screen that is still mock or demo says so on screen.

## Proven on testnet

`node frontend/wallet/scripts/passkey-live.mjs` deploys the factory and account
contracts, creates a passkey in Microsoft Edge (headless, WebAuthn virtual
authenticator — the browser's own WebAuthn stack builds the assertion), deploys
a wallet for it at its counterfactual address, funds it, and sends XLM out of it
signed by the passkey alone. The fee is paid by a separate relayer key that has
no authority over the wallet. It then checks that the wallet refuses a replayed
assertion (`NonceMismatch`) and an assertion re-pointed at a different amount
(`ChallengeMismatch`). Results are written to `scripts/passkey-proof.json`.

Reference run (2026-11-02, 12/12 checks):

| | |
| --- | --- |
| Passkey-signed transfer (25 XLM) | [`61a1d195…0070`](https://stellar.expert/explorer/testnet/tx/61a1d195ff8978967d1a567d9a84cb1fe09730848e14f217d3605671877b0070) |
| Wallet contract | [`CC2EP7VL…67OR`](https://stellar.expert/explorer/testnet/contract/CC2EP7VLMPGDPOMEPXD3JVV247LKITMLICZZ6T3NMO2OXRTBHBOR67OR) |
| Factory contract | `CACLBS5BDDY5ADUJJMATCS6GUM5Z2MU6UP7MSMEQ4GDBVXAYISQSP6PV` |

What this does **not** cover: the authenticator is virtual, not Windows Hello
or Touch ID (the contract sees the same bytes either way, but no human biometric
was in the loop); the DER→raw low-s signature conversion and `Assertion`
encoding live in the script, not yet in `lib/passkey.ts`; and testnet resets
periodically, so the links above will eventually go dead — rerun the script.

---

## What's inside

- **Contracts (Rust / Soroban)** — passkey account + factory, 50 unit tests
  built on genuine P-256 / ed25519 signatures, plus a live testnet proof. See
  [`docs/PASSKEY_CONTRACT.md`](./docs/PASSKEY_CONTRACT.md).
- **Passkey wallet** — create a wallet with Face ID / fingerprint / Windows
  Hello from the landing page or Settings → Passkeys. The credential's P-256
  key is the wallet; GoalVault goals owned by it open only with that
  fingerprint. Dashboard balances for the contract wallet are read from the
  XLM/USDC SACs.
- **Dashboard** — live testnet balances and activity from Horizon.
- **Send** — passkey step-up, transaction built **unsigned** by the API, signed on
  the device, relayed to the network.
- **Swap** — real **Soroswap** AMM on testnet: quote off live pool reserves,
  slippage-protected `swap_exact_tokens_for_tokens`, signed and submitted from the
  browser.
- **Recovery** — guardian-based and timelocked **in the contract**
  (`begin_recovery` → quorum of `require_auth`ed guardians → session revocation).
  The restore screen is still a mock and does not reach the chain yet.
- **Receive / Contacts / Settings** — receive address with QR code,
  copy-to-clipboard, saved recipients, network and passkey management.
- **GoalVault savings** — locked goal boxes in XLM or USDC (test USDC =
  practice dollars), templates, weekly save helper and calendar reminder,
  family support link (add-only), 24-hour emergency wait, certificate.
  See the GoalVault section below and `docs/GOALVAULT.md`.

> Not in this build: the AI agent, shielded sends, vault, multisig, NFTs, pool
> management, bills, dApp/WalletConnect bridges.

## Custody model, in one table

No private key crosses the HTTP boundary. Ever.

| Endpoint | Does | Sees a key? |
| --- | --- | --- |
| `POST /api/send` | builds **unsigned** XDR | no |
| `POST /api/tx/submit` | relays a **signed** envelope | no (refuses unsigned) |
| `GET /api/swap/quote` | read-only simulation + public pool | no |
| `POST /api/swap/faucet` | testnet demo tokens (testnet-gated) | server-side treasury only |
| `POST /api/fund` | friendbot (testnet-gated) | no |
| `GET /api/balance` | balances + activity | no |

Every one of them takes only `from, to, amount, address, xdr` and nothing else:
`lib/custody.ts` answers 400 to any other field, and `npm test` checks that each
route actually calls the guard.

Full policy and threat model: [`SECURITY.md`](./SECURITY.md). Structure and data
flow: [`ARCHITECTURE.md`](./ARCHITECTURE.md).

## Monorepo layout

```
obsyd/
├─ contracts/            # Soroban contracts (Rust)
│  ├─ obsyd_account/     #   passkey custom account: __check_auth, sessions,
│  │                     #   spend caps, guardian recovery, batched execute
│  └─ obsyd_factory/     #   counterfactual deployment + credential registry
├─ frontend/
│  └─ wallet/            # Next.js 14 App Router wallet UI (Obsyd design system)
│     ├─ app/            #   routes + API (build/relay, quote, faucet, balances)
│     ├─ lib/            #   passkey identity, device custody, Soroban layer
│     └─ scripts/        #   Soroswap demo-pool provisioning + probes
├─ docs/                 # PASSKEY_CONTRACT.md — the assertion wire format
└─ .reference/           # gitignored third-party study checkout — NOT shipped code
```

## Getting started

```bash
npm install                      # workspaces from the repo root
cp frontend/wallet/.env.example frontend/wallet/.env.local
npm run dev                      # http://localhost:3000
```

```bash
npm run typecheck                # tsc --noEmit
npm test                         # vitest: math, COSE/base64url, addresses, custody
npm run lint                     # eslint
```

## Contracts

```bash
cd contracts
rustup target add wasm32v1-none
cargo build --workspace --release --target wasm32v1-none   # the deployable wasm
cargo test --workspace                                     # the unit tests
```

`cargo build` and `cargo test` are separate concerns here: the wasm target is the
artifact, the host target runs the tests. On Windows host linking of a
`cdylib`+`rlib` crate is unreliable, so `cargo check --workspace --tests` is the
local gate and CI runs the tests — see [`contracts/README.md`](./contracts/README.md)
for that and for the `ed25519-dalek` pin the SDK's testutils require.

To put a wallet on testnet: build the two WASMs, `soroban contract deploy` the
account and the factory — the factory takes its admin as a constructor argument,
so there is no `initialize` call to win — then `set_wasm_hash(accountBuild)`,
`preview_address(credential)` → `create_account(...)`. The walkthrough, with the
exact `soroban contract invoke` calls, is in
[`contracts/README.md`](./contracts/README.md).

## Swap demo (Soroswap on testnet)

The swap screen talks to the live **Soroswap** router/factory on Stellar testnet.
The testnet factory ships with no liquidity, so the demo provisions its own pool
of two admin-controlled test tokens (OBA / OBB):

```bash
cd frontend/wallet
node scripts/provision-pool.mjs   # deploys tokens, creates a pair, adds 100k/100k liquidity
```

This writes `scripts/pool.json` (gitignored — it contains a throwaway testnet
treasury secret key, which stays on the server and signs only faucet transfers).
UI flow: load a demo wallet → **Get test tokens** (treasury faucet) → enter an
amount (live quote from pool reserves) → **Swap on Soroswap**.

The quote is `router.get_amount_out(amount_in, reserve_in, reserve_out)`; the
execution is `router.swap_exact_tokens_for_tokens(amount_in, amount_out_min, path,
to, deadline)`, assembled and signed in the browser with
`@stellar/stellar-sdk` v17 (`rpc` namespace, `authorizeInvocation`,
`assembleTransaction`).

## GoalVault — goal savings on Obsyd (Stellar Hacks: Full Orbit)

**GoalVault** is new work built inside Obsyd for Stellar Hacks: Full Orbit
(Dec 2026): personal goal savings where your money sits in a locked box and
only your fingerprint opens it. Save for rent, school, or business; family
can add support through a link but can never remove money; opening before
the lock date is refused by the contract, and an emergency open must wait
24 hours (cancellable). No group rotation, no other person who can move
your money — low risk by design.

Obsyd's passkey account and factory are the pre-existing foundation;
GoalVault's savings contract (`contracts/goal_vault`, XLM + USDC instances),
goal screens, templates/reminders, and in-app fingerprint signing are the
new hackathon work. What is demo or
unfinished (round-up, naira cash-out, private-goal limits) is stated
plainly in [`docs/GOALVAULT.md`](./docs/GOALVAULT.md), with run
instructions and the demo flow. Open `/goals` in the app to try it.

## Roadmap

The open issues are the roadmap: deploying the account contract and making the
passkey the actual signer everywhere, SAC balances in the dashboard, an on-chain session
management screen, and hardware-key assertion support. See
[`SECURITY.md`](./SECURITY.md#open-items) for what is honestly not finished yet.

## Contributing

Start with [`CONTRIBUTING.md`](./CONTRIBUTING.md) — dev environment, the exact
commands CI runs, and the review notes for contract code. Issues are filed by
maintainers only: pick an open one rather than opening your own. Good first steps:
a contract test for a path you think is under-specified, or a UI screen for the
session/limit surface the contract already exposes.

## License

Obsyd is released under the **MIT License**. See [LICENSE](./LICENSE).

Copyright (c) 2026 Obsyd contributors.
