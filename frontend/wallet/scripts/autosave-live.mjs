// Obsyd auto-save — live session-key proof on Stellar testnet.
//
// Proves the exact mechanism the app uses for weekly auto-save:
//   1. deploy a throwaway Obsyd passkey wallet through the live factory
//      (software P-256 key standing in for the authenticator — the same
//      WebAuthn assertion shape the browser produces; no browser here);
//   2. owner (passkey) creates a GoalVault goal, sets a per-token spend cap,
//      and elevates a temporary ed25519 session key (max 7-day lease);
//   3. the session key — no fingerprint prompt — authorises a GoalVault
//      deposit out of the passkey wallet, and the money lands in the box;
//   4. a second deposit that would break the cap is refused by the wallet
//      contract itself (SpendLimitExceeded);
//   5. owner revokes the session key; the same key is then refused
//      (SessionUnknown).
//
// The fee payer is a separate relayer key with no authority over the wallet.
// Testnet only, throwaway keys, no secrets written to the proof file.
//
//   node frontend/wallet/scripts/autosave-live.mjs
import { writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash, generateKeyPairSync, sign as cryptoSign } from "node:crypto";
import {
  rpc, xdr, Account, Address, Asset, Keypair, Operation, TransactionBuilder,
  authorizeInvocation, hash, StrKey, scValToNative,
} from "@stellar/stellar-sdk";
import {
  NP, server, loadAccount, addr, i128, u64, str, fund, submitOp, callOp, readCall, retry,
} from "./lib.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const FACTORY = process.env.NEXT_PUBLIC_OBSYD_FACTORY ||
  "CACLBS5BDDY5ADUJJMATCS6GUM5Z2MU6UP7MSMEQ4GDBVXAYISQSP6PV";
const VAULT = process.env.NEXT_PUBLIC_GOALVAULT_CONTRACT ||
  "CA6K3XB4DPT77LHVOSTIGW6NAATZAVLXSOZ2YPK6ZVUY3JDLHCR3HS3B";
const XLM_SAC = Asset.native().contractId(NP);
const ORIGIN = "http://localhost:5179";
const RP_ID = "localhost";
const ONE = 10_0000000n;

const sha256 = (b) => createHash("sha256").update(b).digest();
const rows = [];
const check = (name, pass, detail = "") => {
  rows.push({ name, pass, detail });
  console.log(`${pass ? "ok  " : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
};

// ── software passkey (P-256) producing WebAuthn-shaped assertions ───────────
const { publicKey: p256Pub, privateKey: p256Priv } =
  generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const jwk = p256Pub.export({ format: "jwk" });
const passkeyPublicKey = Buffer.concat([
  Buffer.from([0x04]),
  Buffer.from(jwk.x, "base64url"),
  Buffer.from(jwk.y, "base64url"),
]);
const P256_N = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;
function lowS(raw) {
  const r = raw.subarray(0, 32);
  let s = BigInt("0x" + raw.subarray(32).toString("hex"));
  if (s > P256_N / 2n) s = P256_N - s;
  return Buffer.concat([r, Buffer.from(s.toString(16).padStart(64, "0"), "hex")]);
}
function assertionScVal(payload, nonce) {
  const clientData = Buffer.from(JSON.stringify({
    type: "webauthn.get",
    challenge: Buffer.from(payload).toString("base64url"),
    origin: ORIGIN,
    crossOrigin: false,
  }));
  const authData = Buffer.concat([
    sha256(RP_ID),
    Buffer.from([0x05]), // user present + user verified
    Buffer.from([0, 0, 0, 1]),
  ]);
  const signed = Buffer.concat([authData, sha256(clientData)]);
  const signature = lowS(cryptoSign("sha256", signed, {
    key: p256Priv, dsaEncoding: "ieee-p1363",
  }));
  const e = (k, v) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(k), val: v });
  return xdr.ScVal.scvMap([
    e("auth_data", xdr.ScVal.scvBytes(authData)),
    e("client_data_json", xdr.ScVal.scvBytes(clientData)),
    e("nonce", xdr.ScVal.scvU64(BigInt(nonce))),
    e("public_key", xdr.ScVal.scvBytes(passkeyPublicKey)),
    e("signature", xdr.ScVal.scvBytes(signature)),
  ]);
}

// ── generic auth-entry signing (same shape as lib/passkey-sign.ts) ──────────
function addressCreds(entry) {
  const c = entry.credentials;
  if (c.type === "sorobanCredentialsAddress") return { creds: c.value, arm: "v1" };
  if (c.type === "sorobanCredentialsAddressV2") return { creds: c.value, arm: "v2" };
  return null;
}
function authPayload(entry, expiration) {
  const found = addressCreds(entry);
  const common = {
    networkId: hash(Buffer.from(NP)),
    nonce: found.creds.nonce,
    signatureExpirationLedger: expiration,
    invocation: entry.rootInvocation,
  };
  const preimage = found.arm === "v2"
    ? xdr.HashIdPreimage.envelopeTypeSorobanAuthorizationWithAddress(
        new xdr.HashIdPreimageSorobanAuthorizationWithAddress({ ...common, address: found.creds.address }))
    : xdr.HashIdPreimage.envelopeTypeSorobanAuthorization(
        new xdr.HashIdPreimageSorobanAuthorization(common));
  return hash(preimage.toXDR());
}
const simError = (sim) => String(sim.error || "").split("\n").find((l) => l.trim()) || "simulation failed";
// Auth failures surface as generic Error(Auth, InvalidAction); the wallet's
// own AccountError code is in the diagnostic events.
function simDiagnostics(sim) {
  const fmt = (v) => JSON.stringify(v, (k, x) =>
    typeof x === "bigint" ? String(x) : x instanceof Uint8Array ? Buffer.from(x).toString("hex") : x);
  const parts = [String(sim.error || "")];
  for (const d of sim.diagnosticEventsXdr || []) {
    try {
      const v = d.event.body.v0;
      parts.push(v.topics.map((t) => fmt(scValToNative(t))).join(","));
      parts.push(fmt(scValToNative(v.data)));
    } catch { /* keep going */ }
  }
  return parts.join(" | ");
}
const refusedWith = (sim, code) =>
  !rpc.Api.isSimulationSuccess(sim) &&
  (simDiagnostics(sim).includes(`#${code}`) ||
    simDiagnostics(sim).includes(`"code":${code}`) ||
    simDiagnostics(sim).includes(`"code": ${code}`));

/**
 * Build + enforcing-simulate one contract call whose wallet auth entry is
 * signed by `signWalletEntry(payload) -> ScVal`. Returns {tx, sim}.
 */
async function buildWalletTx({ relayer, wallet, op, signWalletEntry }) {
  const relayerPub = relayer.publicKey();
  const seq = (await loadAccount(relayerPub)).sequenceNumber();
  const build = (operation) => new TransactionBuilder(new Account(relayerPub, seq), {
    fee: "100", networkPassphrase: NP,
  }).addOperation(operation).setTimeout(120).build();

  const sim1 = await retry(() => server.simulateTransaction(build(op)));
  if (!rpc.Api.isSimulationSuccess(sim1)) throw new Error("record sim: " + simError(sim1));
  const expiration = sim1.latestLedger + 100;
  const entries = [];
  let sawWallet = false;
  for (const entry of sim1.result?.auth ?? []) {
    const found = addressCreds(entry);
    if (!found) { entries.push(entry); continue; }
    const who = Address.fromScAddress(found.creds.address).toString();
    if (who === wallet) {
      sawWallet = true;
      const signature = await signWalletEntry(authPayload(entry, expiration));
      entries.push(new xdr.SorobanAuthorizationEntry({
        credentials: found.arm === "v2"
          ? xdr.SorobanCredentials.sorobanCredentialsAddressV2(new xdr.SorobanAddressCredentials({
              address: found.creds.address, nonce: found.creds.nonce,
              signatureExpirationLedger: expiration, signature,
            }))
          : xdr.SorobanCredentials.sorobanCredentialsAddress(new xdr.SorobanAddressCredentials({
              address: found.creds.address, nonce: found.creds.nonce,
              signatureExpirationLedger: expiration, signature,
            })),
        rootInvocation: entry.rootInvocation,
      }));
    } else if (who === relayerPub) {
      entries.push(await authorizeInvocation({
        signer: relayer, validUntilLedgerSeq: expiration,
        invocation: entry.rootInvocation, networkPassphrase: NP,
      }));
    } else {
      throw new Error(`unexpected auth entry for ${who}`);
    }
  }
  if (!sawWallet) throw new Error("call did not ask for wallet authorisation");
  const op2 = Operation.invokeHostFunction({
    func: op.body.invokeHostFunctionOp.hostFunction, auth: entries,
  });
  const tx = build(op2);
  const sim = await retry(() => server.simulateTransaction(tx));
  return { tx, sim, sim1 };
}

function txDiagnostics(done) {
  const fmt = (v) => JSON.stringify(v, (k, x) =>
    typeof x === "bigint" ? String(x) : x instanceof Uint8Array ? Buffer.from(x).toString("hex") : x);
  const parts = [];
  for (const d of done.diagnosticEventsXdr || []) {
    try {
      const v = d.event.body.v0;
      parts.push(v.topics.map((t) => fmt(scValToNative(t))).join(","));
      parts.push(fmt(scValToNative(v.data)));
    } catch { /* keep going */ }
  }
  return parts.join(" | ");
}

async function submitBuilt(relayer, { tx, sim, sim1 }, { expectFail = false, footprintSim = null } = {}) {
  if (!expectFail && !rpc.Api.isSimulationSuccess(sim)) throw new Error("enforcing sim: " + simError(sim));
  const builder = rpc.assembleTransaction(tx, rpc.Api.isSimulationSuccess(sim) ? sim : (footprintSim || sim1));
  // Session auth bumps many wallet entries' TTLs; simulation underestimates
  // the refundable rent (observed live: needed 18164, sim allowed 7885, tx
  // failed scecExceededLimit). Buffer the refundable resource fee — the
  // unused part is returned to the fee payer.
  if (builder.sorobanData) builder.sorobanData.resourceFee += 300_000n;
  const built = builder.build();
  built.sign(relayer);
  const sent = await retry(() => server.sendTransaction(built));
  if (sent.status === "ERROR") throw new Error("send rejected");
  let done = await retry(() => server.getTransaction(sent.hash));
  for (let i = 0; i < 40 && done.status === "NOT_FOUND"; i++) {
    await new Promise((r) => setTimeout(r, 1200));
    done = await retry(() => server.getTransaction(sent.hash));
  }
  if (expectFail) {
    return { hash: sent.hash, status: done.status, diagnostics: txDiagnostics(done), returnValue: null };
  }
  if (done.status !== "SUCCESS") throw new Error(`tx ${sent.hash} ended ${done.status}: ${txDiagnostics(done).slice(0, 300)}`);
  const { scValToNative } = await import("@stellar/stellar-sdk");
  return {
    hash: sent.hash,
    returnValue: done.returnValue ? scValToNative(done.returnValue) : null,
  };
}

async function main() {
  const relayer = Keypair.random();
  console.log(`relayer ${relayer.publicKey()}`);
  await fund(relayer.publicKey());
  const rp = relayer.publicKey();

  // 1. Deploy passkey wallet through the live factory.
  const pkArg = xdr.ScVal.scvBytes(passkeyPublicKey);
  const preview = await readCall(rp, FACTORY, "preview_address", [pkArg]);
  const create = await submitOp(relayer, callOp(FACTORY, "create_account", [
    pkArg, xdr.ScVal.scvBytes(sha256(RP_ID)), xdr.ScVal.scvBytes(Buffer.from(ORIGIN)),
    xdr.ScVal.scvBool(true), xdr.ScVal.scvBool(true), xdr.ScVal.scvBool(false),
  ]), { returnValue: true });
  const wallet = String(create.returnValue);
  check("passkey wallet deployed at counterfactual address", wallet === String(preview), wallet);

  const passkeyNonce = async () =>
    BigInt(await readCall(rp, wallet, "passkey_nonce", [pkArg]));
  const withPasskey = async (op) => submitBuilt(relayer, await buildWalletTx({
    relayer, wallet, op,
    signWalletEntry: async (payload) => assertionScVal(payload, await passkeyNonce()),
  }));

  // 2. Fund wallet, create goal (owner = passkey wallet).
  const fundTx = await submitOp(relayer, callOp(XLM_SAC, "transfer", [
    addr(rp), addr(wallet), i128(50n * ONE),
  ]));
  check("wallet funded with 50 XLM", true, fundTx.hash);
  const unlockAt = Math.floor(Date.now() / 1000) + 30 * 24 * 3600;
  const goalTx = await withPasskey(callOp(VAULT, "create_goal", [
    addr(wallet), str("Auto-save proof"), i128(100n * ONE),
    u64(BigInt(unlockAt)), u64(86400n),
  ]));
  const goalId = BigInt(goalTx.returnValue);
  check("goal created by passkey wallet", goalId > 0n, `goal ${goalId} tx ${goalTx.hash}`);

  // 3. Owner sets cap (5 XLM per 7 days) and elevates session key.
  const capTx = await withPasskey(callOp(wallet, "set_spend_limit", [
    addr(XLM_SAC), i128(5n * ONE), u64(7n * 24n * 3600n),
  ]));
  check("spend cap set: 5 XLM per 7 days", true, capTx.hash);

  const sessionKp = Keypair.random();
  const sessionRawPub = StrKey.decodeEd25519PublicKey(sessionKp.publicKey());
  const sessionId = sha256(sessionRawPub);
  const elevateTx = await withPasskey(callOp(wallet, "elevate_session", [
    xdr.ScVal.scvBytes(sessionRawPub),
    xdr.ScVal.scvSymbol("autosave"),
    u64(7n * 24n * 3600n),
  ]));
  const returnedId = Buffer.from(elevateTx.returnValue).toString("hex");
  check("session key elevated (7-day lease)", returnedId === sessionId.toString("hex"),
    `session ${returnedId.slice(0, 16)}… tx ${elevateTx.hash}`);
  const session = await readCall(rp, wallet, "get_session", [xdr.ScVal.scvBytes(sessionId)]);
  check("session readable on-chain", !!session && String(session.label) === "autosave",
    `expires_at ${session?.expires_at}`);

  const sessionNonce = async () =>
    BigInt(await readCall(rp, wallet, "session_nonce", [xdr.ScVal.scvBytes(sessionId)]));
  const withSession = async (op) => buildWalletTx({
    relayer, wallet, op,
    signWalletEntry: async (payload) => xdr.ScVal.scvVec([
      xdr.ScVal.scvBytes(sessionId),
      xdr.ScVal.scvBytes(sessionKp.sign(payload)),
      xdr.ScVal.scvU64(await sessionNonce()),
    ]),
  });
  const depositOp = (xlm) => callOp(VAULT, "deposit", [
    addr(wallet), u64(goalId), i128(BigInt(xlm) * ONE),
  ]);

  // 4. Session key auto-saves 2 XLM — no fingerprint.
  const autoBuilt = await withSession(depositOp(2));
  const autoTx = await submitBuilt(relayer, autoBuilt);
  check("session-key auto-save deposit lands", BigInt(autoTx.returnValue) === 2n * ONE,
    `new goal balance 2 XLM tx ${autoTx.hash}`);
  const goal = await readCall(rp, VAULT, "get_goal", [u64(goalId)]);
  check("goal balance is 2 XLM on-chain", BigInt(goal.balance) === 2n * ONE);

  // 5. Over-cap: 2 spent + 4 more > 5 cap → wallet contract refuses.
  const overBuilt = await withSession(depositOp(4));
  const over = await submitBuilt(relayer, overBuilt, { expectFail: true, footprintSim: autoBuilt.sim });
  check("over-cap auto-save refused on-chain (SpendLimitExceeded #21)",
    over.status === "FAILED" && over.diagnostics.includes('"code":21'),
    `tx ${over.hash} ${over.diagnostics.slice(0, 220)}`);

  // 6. Revoke, then the same key must be refused.
  const revokeTx = await withPasskey(callOp(wallet, "revoke_session", [
    xdr.ScVal.scvBytes(sessionId),
  ]));
  check("session key revoked by owner", true, revokeTx.hash);
  const after = await buildWalletTx({
    relayer, wallet, op: depositOp(1),
    signWalletEntry: async (payload) => xdr.ScVal.scvVec([
      xdr.ScVal.scvBytes(sessionId),
      xdr.ScVal.scvBytes(sessionKp.sign(payload)),
      xdr.ScVal.scvU64(1n),
    ]),
  });
  const afterTx = await submitBuilt(relayer, after, { expectFail: true, footprintSim: autoBuilt.sim });
  check("revoked session key refused on-chain (SessionUnknown #18)",
    afterTx.status === "FAILED" && afterTx.diagnostics.includes('"code":18'),
    `tx ${afterTx.hash} ${afterTx.diagnostics.slice(0, 220)}`);

  const failed = rows.filter((r) => !r.pass);
  const proof = {
    network: "testnet",
    note: "Throwaway keys. Software P-256 key stands in for the browser authenticator; assertion shape is the real WebAuthn shape. No secrets in this file.",
    factory: FACTORY, goalVault: VAULT, xlmSac: XLM_SAC,
    wallet, relayer: rp, goalId: String(goalId),
    sessionPublicKey: sessionKp.publicKey(),
    sessionId: sessionId.toString("hex"),
    cap: "5 XLM per 7 days", lease: "7 days",
    tx: {
      createWallet: create.hash, fundWallet: fundTx.hash, createGoal: goalTx.hash,
      setSpendLimit: capTx.hash, elevateSession: elevateTx.hash,
      autoSaveDeposit: autoTx.hash, overCapRefused: over.hash, revokeSession: revokeTx.hash, revokedRefused: afterTx.hash,
    },
    checks: rows,
  };
  writeFileSync(join(HERE, "autosave-proof.json"), JSON.stringify(proof, null, 2));
  console.log(`\n${rows.length - failed.length}/${rows.length} checks passed; written to scripts/autosave-proof.json`);
  process.exit(failed.length ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
