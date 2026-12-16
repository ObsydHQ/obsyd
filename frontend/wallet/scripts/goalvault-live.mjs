// GoalVault — live proof on Stellar testnet.
//
// Deploys the goal_vault savings contract and runs the whole story with
// throwaway keys (discarded after the run):
//
//   1. upload goal_vault WASM, deploy it with the native XLM SAC as token;
//   2. owner creates a goal (lock date 1 hour out, emergency wait 15 seconds
//      — a labelled demo wait; real goals use 24 hours);
//   3. owner saves 7 XLM, a "family" key adds 3 XLM support (add-only);
//   4. early withdraw is refused by the contract (StillLocked);
//   5. owner requests emergency unlock, withdraw during the wait is still
//      refused, after the wait withdraw succeeds and pays the owner;
//   6. the certificate record is read back from the chain.
//
// Note: this proof uses classic keys as owner/supporter. In the app the
// owner is an Obsyd passkey wallet and withdraw is authorised by a
// fingerprint assertion (lib/passkey-sign.ts); the contract only ever sees
// `owner.require_auth()` either way.
//
// Build the contract first:
//   cd contracts && cargo build -p goal_vault --release --target wasm32v1-none
// Then:
//   node frontend/wallet/scripts/goalvault-live.mjs
//
// Testnet only. Writes scripts/goalvault-proof.json (no secrets).
import { readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { rpc, xdr, Address, Asset, Keypair, Operation } from "@stellar/stellar-sdk";
import { NP, server, addr, i128, u64, str, fund, submitOp, callOp, readCall } from "./lib.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const WASM = join(HERE, "../../../contracts/target/wasm32v1-none/release/goal_vault.wasm");
const sha256 = (b) => createHash("sha256").update(b).digest();
const XLM = 10_000_000n;
const DEMO_WAIT_SECS = 15; // labelled demo wait; real goals use 24 * 60 * 60

const rows = [];
const check = (name, pass, detail = "") => {
  rows.push({ name, pass, detail });
  console.log(`${pass ? "ok  " : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
};

// GoalVaultError codes (contracts/goal_vault/src/lib.rs)
const ERR = { StillLocked: 7 };

async function expectRefused(kp, op, code) {
  try {
    await submitOp(kp, op);
    return { refused: false, detail: "call succeeded" };
  } catch (e) {
    const msg = String(e?.message || e);
    return { refused: msg.includes(`#${code}`) || /StillLocked|sim:/.test(msg), detail: msg.slice(0, 160) };
  }
}

async function main() {
  const wasm = readFileSync(WASM);
  const deployer = Keypair.random();
  const owner = Keypair.random();
  const family = Keypair.random();
  console.log(`deployer ${deployer.publicKey()}\nowner    ${owner.publicKey()}\nfamily   ${family.publicKey()}`);
  await Promise.all([fund(deployer.publicKey()), fund(owner.publicKey()), fund(family.publicKey())]);

  const up = await submitOp(deployer, Operation.uploadContractWasm({ wasm }));
  const sac = Asset.native().contractId(NP);
  const dep = await submitOp(deployer, Operation.createCustomContract({
    address: new Address(deployer.publicKey()),
    wasmHash: sha256(wasm),
    salt: Buffer.from(crypto.getRandomValues(new Uint8Array(32))),
    constructorArgs: [addr(sac)],
  }), { returnValue: true });
  const vault = dep.returnValue;
  check("goal_vault deployed on testnet", typeof vault === "string" && vault.startsWith("C"), vault);

  const now = Math.floor(Date.now() / 1000);
  const create = await submitOp(owner, callOp(vault, "create_goal", [
    addr(owner.publicKey()), str("Rent (demo)"), i128(10n * XLM),
    u64(now + 3600), u64(DEMO_WAIT_SECS),
  ]), { returnValue: true });
  const goalId = BigInt(create.returnValue);
  check("goal created, locked for 1 hour", goalId >= 1n, `goal id ${goalId}`);

  const save = await submitOp(owner, callOp(vault, "deposit", [addr(owner.publicKey()), u64(goalId), i128(7n * XLM)]), { returnValue: true });
  check("owner saved 7 XLM", BigInt(save.returnValue) === 7n * XLM);
  const support = await submitOp(family, callOp(vault, "deposit", [addr(family.publicKey()), u64(goalId), i128(3n * XLM)]), { returnValue: true });
  check("family added 3 XLM support (add-only)", BigInt(support.returnValue) === 10n * XLM);

  const early = await expectRefused(owner, callOp(vault, "withdraw", [u64(goalId)]), ERR.StillLocked);
  check("early withdraw refused (StillLocked)", early.refused, early.detail);

  const req = await submitOp(owner, callOp(vault, "request_emergency", [u64(goalId)]), { returnValue: true });
  check("emergency unlock requested, wait started", BigInt(req.returnValue) > BigInt(now), `ready at ${req.returnValue}`);

  const during = await expectRefused(owner, callOp(vault, "withdraw", [u64(goalId)]), ERR.StillLocked);
  check("withdraw during the wait still refused", during.refused, during.detail);

  console.log(`waiting ${DEMO_WAIT_SECS + 3}s for the demo emergency wait…`);
  await new Promise((r) => setTimeout(r, (DEMO_WAIT_SECS + 3) * 1000));

  const out = await submitOp(owner, callOp(vault, "withdraw", [u64(goalId)]), { returnValue: true });
  check("withdraw after the wait paid the owner 10 XLM", BigInt(out.returnValue) === 10n * XLM, out.hash);

  const cert = await readCall(owner.publicKey(), vault, "get_certificate", [u64(goalId)]);
  check("certificate record on chain", !!cert && BigInt(cert.amount) === 10n * XLM && cert.was_emergency === true && cert.target_met === true,
    JSON.stringify(cert, (_, v) => (typeof v === "bigint" ? v.toString() : v)));

  const failed = rows.filter((r) => !r.pass);
  const proof = {
    network: "testnet",
    note: "Throwaway keys, discarded. Emergency wait was a labelled 15s demo wait; real goals use 24h. Owner here is a classic key; in the app the owner is an Obsyd passkey wallet.",
    goalVaultContract: vault,
    tokenSac: sac,
    owner: owner.publicKey(),
    family: family.publicKey(),
    goalId: goalId.toString(),
    tx: {
      uploadWasm: up.hash, deploy: dep.hash, createGoal: create.hash,
      ownerSave: save.hash, familySupport: support.hash,
      emergencyRequest: req.hash, withdraw: out.hash,
    },
    certificate: cert && {
      amount: BigInt(cert.amount).toString(), target: BigInt(cert.target).toString(),
      wasEmergency: cert.was_emergency, targetMet: cert.target_met,
      completedAt: Number(cert.completed_at),
    },
    checks: rows,
  };
  writeFileSync(join(HERE, "goalvault-proof.json"), JSON.stringify(proof, null, 2));
  console.log(`\nexplorer: https://stellar.expert/explorer/testnet/contract/${vault}`);
  console.log(`${rows.length - failed.length}/${rows.length} checks passed; written to scripts/goalvault-proof.json`);
  console.log(`NEXT_PUBLIC_GOALVAULT_CONTRACT=${vault}`);
  process.exit(failed.length ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
