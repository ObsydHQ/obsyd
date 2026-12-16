# GoalVault — save for a goal, locked safe, opened by your fingerprint

GoalVault is new work built inside Obsyd for **Stellar Hacks: Full Orbit**
(December 2026). This page says plainly what is old, what is new, how to run
it, and what is demo or unfinished.

## The idea, in basic English

Save for rent, school, or business. Your money goes into a locked box with a
date on it. Only your fingerprint can open the box. Family can add money to
support you, but nobody — not family, not a stranger, not even you in a weak
moment — can take money out early.

It is **personal savings only**: your own money, your own box, only you open
it. There is no group rotation (no ajo/esusu), so there is no person who can
collect early and run away. That low risk is the point: people should not
fear to use it.

## How it works

- **Obsyd is the key.** Your Obsyd passkey wallet is the owner of the box.
  When the savings contract needs the owner's permission, Obsyd checks your
  fingerprint on-chain (`obsyd_account.__check_auth`). No seed phrase.
- **GoalVault is the box.** A new Soroban contract (`contracts/goal_vault`)
  holds the money. Each goal is separate: rent box, school box, business box.
- **Family support link.** Anybody with the link can put money **in**. Putting
  money in needs only the payer's permission. Taking money out always needs
  the owner's fingerprint. A supporter cannot remove what they added.
- **Lock date.** Before the date, opening is refused by the contract, even
  for the owner.
- **Emergency unlock.** If a big problem comes, the owner can ask to open
  early — but must wait **24 hours** first, and can cancel any time during
  the wait. Asking moves no money. (A demo goal can use a short wait, like
  60 seconds; the app labels it as a demo wait. Real goals use 24 hours.)
- **Save helper.** The app tells you how much to save each week to reach
  your goal by your date, and fixes the number if you miss a week.
- **Streak.** The app counts your saving weeks in a row.
- **Auto-save.** "Save 5 XLM/USDC every Friday": your fingerprint approves
  a temporary session key with a weekly cap (see Auto-save below). The
  save runs when you open Obsyd on or after save day.
- **Certificate.** When you open a finished goal, the contract writes a proof
  record: goal, amount, date, whether it was an emergency open, whether you
  reached the target. It is proof from the chain, not a legal document.
- **Shareable certificate.** `/certificate/[id]` reads that record straight
  from the chain — anybody with the link can open it, no wallet needed.
  Copy link, download a PNG image, QR code, and a Share-on-X button (words
  ready, user taps post; nothing auto-posts). A private goal's link shows
  no name or amount on that page; on-chain data stays public.
- **Dollar estimate.** Goal and dashboard amounts show an "≈ $… estimate
  only" from the Reflector oracle on testnet (SEP-40 CEX/DEX feed
  `CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63`, verified live
  2026-12-16: XLM and USDC quoted in USD, fresh within minutes). The
  Reflector fiat feed has **no naira (NGN)** today, so the app shows
  dollars only and says so — it never invents a naira rate. Stale
  (>30 min) or missing price = no estimate shown. Nothing trades or
  cashes out at this price; it is not a cash-out rate.
- **Family support QR + fresh visitors.** The goal page shows a QR code
  of the support link (generated on-device). The support page reads the
  goal from the chain with no wallet loaded, and a new visitor can make a
  free test wallet right there. Add-only rule is unchanged. Freighter
  support is the next phase; the payer extension point is marked in code.
- **SEP-7 receive.** Receive QR/link is a `web+stellar:pay` URI with
  amount + asset (XLM or test USDC with issuer) filled in for other
  Stellar wallets. SEP-7 pays a wallet address; it cannot deposit into a
  locked box — the family support link does that.

## What is old work and what is new work

Judges: only hackathon-time work should score, so here is the honest split.

**Pre-existing Obsyd foundation (before this hackathon):**

- `contracts/obsyd_account` — passkey smart-contract wallet: WebAuthn
  fingerprint check in `__check_auth`, session keys, guardian recovery.
  Proven on testnet before GoalVault (see the main README).
- `contracts/obsyd_factory` — counterfactual wallet deployment.
- The wallet app shell, passkey registration, dashboard, send/swap screens.
- `frontend/wallet/scripts/passkey-live.mjs` — the testnet proof script that
  first signed a Soroban auth entry with a browser passkey.

**New GoalVault work (Stellar Hacks: Full Orbit, from 16 Dec 2026):**

- `contracts/goal_vault` — the savings-box contract and its tests: create
  goal, anybody-can-add deposit, owner-only withdraw after the lock date,
  emergency request + wait + cancel, certificate record and events.
- GoalVault app screens: goals list, create goal, goal detail (save,
  support link, emergency, unlock, certificate), family support page.
- `frontend/wallet/lib/goalvault.ts` — GoalVault client, save helper,
  streak, round-up demo maths.
- `frontend/wallet/lib/passkey-sign.ts` — the passkey auth-entry signing
  from `passkey-live.mjs`, moved into the app so unlock really asks for a
  fingerprint in the browser. The fee is paid by a separate device key that
  has no power over the box.

## What is demo or unfinished — stated plainly

- **Private goal:** hides the goal name and balance **in the app and on the
  support link only**. Money on Stellar is public: anybody who knows the
  contract and goal id can see the balance on an explorer. We do not claim
  on-chain privacy.
- **Round-up save:** demo button only ("you spent 9.60, save 0.40"). It
  needs a real spending source to be real, and is labelled demo in the app.
- **Cash in / cash out:** practice only, through Stellar's public test
  anchor (`testanchor.stellar.org`) using SEP-1 discovery, SEP-10 login and
  SEP-24 interactive windows (app screen `/cash`, assets USDC/XLM/SRT,
  limits 1-10). No real cash moves and there is no naira yet. Real naira
  cash-out needs a licensed partner and KYC; there is no partner yet, and
  we do not invent one. MoneyGram Ramps is roadmap only (partner approval
  required). Proof: `frontend/wallet/scripts/anchor-live.mjs` +
  `anchor-proof.json` — 8/8 checks (discovery, info, trustline, SEP-10,
  deposit + withdraw initiation, status read-back). The interactive window
  itself needs a human in a browser; completion is not faked in the script.
  Obsyd also serves its own SEP-1 file at `/.well-known/stellar.toml`
  (wallet, not an anchor or issuer).
- **Emergency demo wait:** a goal created with the demo option waits
  60 seconds instead of 24 hours, labelled in the app. The contract takes
  the wait per goal; the app default is 24 hours.
- **Device-key fallback:** if you have no Obsyd passkey wallet yet, the app
  can run goals from the device demo wallet (a normal Stellar key). That
  path is labelled in the app; the fingerprint path is the real one.
- **Reminders:** weekly calendar reminder file (.ics) + save-day banner
  in app. No push notifications (no backend) — your phone calendar reminds you.
- **Trusted-person recovery for goals:** not built yet.
  Obsyd's guardian recovery exists in the wallet contract; GoalVault does
  not add its own.
- **Testnet only.** GoalVault has not been audited and must not hold real
  money yet.

## Testnet deployment

<!-- GOALVAULT-DEPLOYMENT -->
Deployed on Stellar testnet on 2026-12-16, with the native XLM SAC as the
token. This id is the app default in `frontend/wallet/lib/config.ts`
(override with `NEXT_PUBLIC_GOALVAULT_CONTRACT`).

- Contract: `CA6K3XB4DPT77LHVOSTIGW6NAATZAVLXSOZ2YPK6ZVUY3JDLHCR3HS3B`
  ([explorer](https://stellar.expert/explorer/testnet/contract/CA6K3XB4DPT77LHVOSTIGW6NAATZAVLXSOZ2YPK6ZVUY3JDLHCR3HS3B))
- Token (native XLM SAC): `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`

Proof run (`frontend/wallet/scripts/goalvault-live.mjs`, full record in
`frontend/wallet/scripts/goalvault-proof.json`): throwaway keys, goal locked
1 hour, emergency wait a labelled 15-second demo wait (real goals use
24 hours). Owner saved 7 XLM, family added 3 XLM, early withdraw refused
(`StillLocked`), withdraw during the wait refused, withdraw after the wait
paid the owner 10 XLM, certificate read back on chain. 9/9 checks passed.
Note: the proof owner is a classic key; in the app the owner is an Obsyd
passkey wallet and withdraw is authorised by fingerprint — the contract only
ever sees `owner.require_auth()` either way.

| Step | Transaction |
| --- | --- |
| Upload WASM | `7935bd42c947a3c209447a61d26333a21d60f1840804b186de2529bc73b8038b` |
| Deploy | `482e75e257a43e678944b3f03c9961c2161e8b5d5aad39042f5f59ec2ce28a3d` |
| Create goal | `16bb97f1abffc786ba47c1d07f49bb343f0fd59344776987f1a2b6f9b4cbf535` |
| Owner saves 7 XLM | `e8ef20d8ef52868f4e3d667feedc61c90e035157ef7b38dfe586a55ee8038b2d` |
| Family adds 3 XLM | `963a2c44f611f3b78be911d3e921757de78893f32d1857bca138bc578e5fb1bc` |
| Emergency request | `deaff27eec163bd2bcdf04ad1ba96b3193e1827d74fb435af768c67bbd3d54ca` |
| Withdraw after wait | `719e8463d16514b25ef67e25c6bdf9e7ef5457273f3a02970ca5d733d108fab0` |

### USDC dollar box (second instance, same contract code)

Deployed 2026-12-16 bound to the testnet USDC SAC. Test USDC is
**practice dollars — no real value**. App default in `lib/config.ts`
(override with `NEXT_PUBLIC_GOALVAULT_USDC_CONTRACT`). Classic (G…)
wallets tap **Allow USDC** (trustline) first; fingerprint (C…) wallets
need no trustline. Get test USDC from the
[Circle faucet](https://faucet.circle.com/) or swap testnet XLM on Soroswap.

- Contract: `CADZO66HU7MSB4DWXIH5F2LAYWBFND47OHV6BLU5P47TGUOEV4KNOJAQ`
  ([explorer](https://stellar.expert/explorer/testnet/contract/CADZO66HU7MSB4DWXIH5F2LAYWBFND47OHV6BLU5P47TGUOEV4KNOJAQ))
- Token (testnet USDC SAC): `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`
- USDC issuer: `GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5`

Proof run (`frontend/wallet/scripts/goalvault-usdc-live.mjs`, record in
`frontend/wallet/scripts/goalvault-usdc-proof.json`): trustlines set,
test USDC obtained by swapping friendbot XLM on the Soroswap testnet
XLM/USDC pool, owner saved 7 USDC, family added 3 USDC, early withdraw
refused, withdraw during the labelled 15-second demo wait refused,
withdraw after the wait paid 10 USDC, certificate read back. 12/12 checks.

| Step | Transaction |
| --- | --- |
| Create USDC goal | `ceceb8b390eb92214a4bf92d3414d26a871936f5002b3181be29bac2f1ff0cc5` |
| Owner saves 7 USDC | `b1fbdf0fc16f182071f1b644493abf36d8d6b7acdf9ced3e370c29aeef1d324f` |
| Family adds 3 USDC | `a133e1c5c212ffc8d9bc88c8599a99b70686657eb58e3e9f3b4532a339424bdc` |
| Emergency request | `0d419ccbb56e895cf56260086723635ea74588398c0df6a08703d0578837a77d` |
| Withdraw after wait | `3812ca19edab3df191e8d5c1858e0034796e0d8f053b2e99a0909e7fcdb0edfa` |

Note (2026-12-16): the scheduled testnet reset did not wipe these
contracts — goal 1 and its certificate were read back live after 18:00 WAT.
<!-- /GOALVAULT-DEPLOYMENT -->

## How to run

```bash
npm install                 # from the repo root
cp frontend/wallet/.env.example frontend/wallet/.env.local
npm run dev                 # http://localhost:3000 — open /goals
```

For the fingerprint path, use HTTPS or localhost (WebAuthn needs a secure
context): register a passkey in Settings → Passkeys first, which deploys
your Obsyd wallet on testnet, then create a goal.

Contract tests:

```bash
cd contracts
cargo test -p goal_vault    # safety tests: early/stranger withdraw refused,
                            # support deposit, emergency wait + cancel
cargo test --workspace      # everything
```

Deploy the savings contract to testnet (native XLM SAC as the token):

```bash
cd contracts
cargo build -p goal_vault --release --target wasm32v1-none
cd ..
# Deploys a fresh contract (native XLM SAC as token) and runs the full
# proof story with throwaway keys; writes scripts/goalvault-proof.json
# and prints NEXT_PUBLIC_GOALVAULT_CONTRACT=<contract id> to set in
# frontend/wallet/.env.local
node frontend/wallet/scripts/goalvault-live.mjs
```

## Demo flow

1. Create a goal from a template (Rent / School / Business / Emergency),
   in USDC dollars or XLM, with an unlock date. Add the weekly calendar
   reminder if you want your phone to nudge you every Friday.
2. Save money into it. The save helper shows the weekly amount.
3. Open the support link as family: add money. Try to remove money — there
   is no way; the page can only add.
4. Try to open early: the contract refuses (`StillLocked`).
5. Request emergency unlock: wait starts (60s on a demo goal, labelled;
   24h real). Cancel works during the wait. Or wait for the date.
6. Open with fingerprint. Money goes to the owner wallet. Certificate shows.
7. Cash out practice: `/cash` -> Cash out -> anchor window -> send practice
   money to the anchor when it asks. Status updates in the app.


## Family support with Varial (formerly Freighter)

Freighter was renamed **Varial** in Oct 2026; Obsyd uses the official
`@stellar/varial-sdk`. On a support link, family can connect their own
Varial wallet (testnet), or make a free test wallet. Either way the only
transaction Obsyd builds for a supporter is the add-only `deposit` (plus an
optional one-signature USDC trustline). Supporters never get withdraw
rights. Wrong-network, missing-extension, rejected-signature, balance and
trustline states are explained in plain English on the page.

Proof: `frontend/wallet/scripts/varial-support-live.mjs` builds the same
unsigned deposit transaction the page builds and signs it with an external
test key (no extension exists in CI), then submits it on testnet. The real
extension click-through still needs a human test: install Varial, switch
to testnet, fund with test money, open a support link, connect, add support.


## Auto-save (session-key weekly saving)

Auto-save uses the Obsyd wallet contract's session keys, wired into the
app for GoalVault:

1. Owner approves with fingerprint: set a per-token spend cap for the
   goal asset, cap the other asset (XLM/USDC) at zero, and elevate a
   temporary ed25519 session key. The contract allows at most a **7-day
   lease**, so the plan is renewed with a fingerprint each week.
2. On or after save day, opening Obsyd (goals list or goal page) runs
   the due save once: the session key authorises the GoalVault deposit
   out of the passkey wallet, no fingerprint prompt. **There is no
   server and no cron** — nothing runs while the app is closed.
3. The wallet contract enforces the cap: a deposit that would break the
   weekly cap is refused on-chain (`SpendLimitExceeded`). Low balance
   skips with a plain message and retries on a later open.
4. Pause and cancel **revoke the session key on-chain** (fingerprint);
   they do not just hide the plan. History and streak update on the
   goal page. Templates pre-fill amount and save day.
5. One active auto-save plan per wallet in the app, because the cap is
   wallet-wide per token, not per goal.

Honest limits: the session secret lives in this device's local storage
(only use auto-save on your own device). Session keys are general
ordinary-call leases: they cannot change wallet security settings, and
auto-save caps both XLM and USDC, but a leaked key could still
authorise other ordinary calls until expiry or revocation. Scoping
leases to GoalVault deposits only is roadmap work. Device-wallet goals
cannot auto-save; they keep one-tap manual saving.

Proof (`frontend/wallet/scripts/autosave-live.mjs`, record in
`autosave-proof.json`): throwaway passkey wallet
`CCEAGAJ4UBZ4DUCML3DV26TB5LJTRMNFUMYEEAQMVDKWZONP4J676J3Y`, goal 7, cap 5 XLM per 7 days,
7-day lease. Session-key deposit of 2 XLM landed with no fingerprint,
an over-cap deposit was refused on-chain, and after revocation the
same key was refused. 11/11 checks. A software P-256 key stands in
for the browser authenticator in the script; the assertion shape is
the real WebAuthn shape, and the human fingerprint device test is
still owed.

| Step | Transaction |
| --- | --- |
| Create goal | `4eecd5de894e7393cab790f95b8208c7bbc11d0a60eeca88bcca3f628cba2ec1` |
| Set spend cap | `4076b316590fd205d8dfd548918bba79c6f9bd28e6806e20034b3075f7e8b760` |
| Elevate session key | `44149f35b5ec3fa86b2436ac539cce85288dccca2ff27119d5de9ba0ffb4b48c` |
| Auto-save deposit (session key) | `cc079254c176f57e97bf9e34d5ab93ae62edec3c84d4e3f8a93a9790fb837fef` |
| Over-cap refused | `d6fbfdb9c8d564751e1108dd7b2a9f927cb08efcd9f7415988f2e0f719ce4933` |
| Revoke session key | `5e6941b9b7ba64579655e5e0a50e5f6865a836cc761409bf3744fea1e246c133` |
| Revoked key refused | `91b20d8f3299a4b6e153a47b82d4487fcace4a08b98a74ee4f91cd3f05672bf1` |
