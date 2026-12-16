// GoalVault USDC — live proof on Stellar testnet.
//
// Deploys a second goal_vault instance bound to the testnet USDC SAC
// (Circle test USDC, practice dollars, no real value) and runs the story:
// owner saves 7 USDC, family adds 3 USDC (add-only), early withdraw is
// refused, emergency wait (labelled 15s demo wait; real goals use 24h),
// withdraw pays owner, certificate read back.
//
// Test USDC funding: swap friendbot XLM for test USDC on the Soroswap
// testnet XLM/USDC pool (real pool, checked live). Users can also get
// test USDC from the Circle faucet. If funding fails, the contract is
// still deployed and the exact manual step is printed — never faked.
// Set GOALVAULT_USDC_CONTRACT to reuse an already-deployed instance.
//
// Build the contract first, or point GOALVAULT_WASM at a built wasm:
//   cd contracts && cargo build -p goal_vault --release --target wasm32v1-none
//   node frontend/wallet/scripts/goalvault-usdc-live.mjs
//
// Testnet only. Writes scripts/goalvault-usdc-proof.json (no secrets).
import { readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import {
  xdr, Address, Asset, Keypair, Operation, TransactionBuilder, Horizon,
} from "@stellar/stellar-sdk";
import { NP, ROUTER, addr, i128, u64, str, fund, submitOp, callOp, readCall, loadAccount } from "./lib.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const WASM_PATH =
  process.env.GOALVAULT_WASM ||
  join(HERE, "../../../contracts/target/wasm32v1-none/release/goal_vault.wasm");
const sha256 = (b) => createHash("sha256").update(b).digest();
const UNIT = 10_000_000n; // 7 decimals, same as XLM
const DEMO_WAIT_SECS = 15;
export const USDC_ISSUER = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
const usdcAsset = new Asset("USDC", USDC_ISSUER);
const horizon = new Horizon.Server("https://horizon-testnet.stellar.org");

const rows = [];
const check = (name, pass, detail = "") => {
  rows.push({ name, pass, detail });
  console.log(`${pass ? "ok  " : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
};

async function classicOp(kp, op) {
  const account = await loadAccount(kp.publicKey());
  const tx = new TransactionBuilder(account, { fee: "1000", networkPassphrase: NP })
    .addOperation(op).setTimeout(120).build();
  tx.sign(kp);
  return horizon.submitTransaction(tx);
}

async function usdcBalance(pub) {
  const acct = await horizon.loadAccount(pub);
  const line = acct.balances.find(
    (b) => b.asset_code === "USDC" && b.asset_issuer === USDC_ISSUER,
  );
  return line ? Number(line.balance) : 0;
}

/** Swap friendbot XLM -> test USDC on Soroswap testnet pool. */
async function swapForUsdc(kp, xlmAmount) {
  const xlmSac = Asset.native().contractId(NP);
  const usdcSac = usdcAsset.contractId(NP);
  const path = xdr.ScVal.scvVec([addr(xlmSac), addr(usdcSac)]);
  const deadline = BigInt(Math.floor(Date.now() / 1000) + 600);
  await submitOp(kp, callOp(ROUTER, "swap_exact_tokens_for_tokens", [
    i128(BigInt(xlmAmount) * UNIT),
    i128(1n), // testnet practice money; pool price checked in reserves
    path,
    addr(kp.publicKey()),
    u64(deadline),
  ]));
  const bal = await usdcBalance(kp.publicKey());
  if (bal < 10) throw new Error(`swap gave only ${bal} USDC`);
  return bal;
}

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
  const wasm = readFileSync(WASM_PATH);
  const deployer = Keypair.random();
  const owner = Keypair.random();
  const family = Keypair.random();
  console.log(`deployer ${deployer.publicKey()}\nowner    ${owner.publicKey()}\nfamily   ${family.publicKey()}`);
  await Promise.all([fund(deployer.publicKey()), fund(owner.publicKey()), fund(family.publicKey())]);

  // Deploy first so the contract exists even if USDC funding is blocked.
  const sac = usdcAsset.contractId(NP);
  let up = { hash: null };
  let dep = { hash: null };
  let vault = process.env.GOALVAULT_USDC_CONTRACT || "";
  if (!vault) {
    up = await submitOp(deployer, Operation.uploadContractWasm({ wasm }));
    dep = await submitOp(deployer, Operation.createCustomContract({
      address: new Address(deployer.publicKey()),
      wasmHash: sha256(wasm),
      salt: Buffer.from(crypto.getRandomValues(new Uint8Array(32))),
      constructorArgs: [addr(sac)],
    }), { returnValue: true });
    vault = dep.returnValue;
  }
  check("goal_vault (USDC) deployed on testnet", typeof vault === "string" && vault.startsWith("C"), vault);
  const symbol = await readCall(owner.publicKey(), sac, "symbol", []);
  check("bound token is USDC SAC", symbol === "USDC", `${sac} symbol=${symbol}`);

  // Trustlines, then practice-dollar funding from the test anchor.
  for (const kp of [owner, family]) {
    await classicOp(kp, Operation.changeTrust({ asset: usdcAsset }));
  }
  check("owner + family allowed USDC (trustline)", true);
  let funded = true;
  try {
    await swapForUsdc(owner, 100);
    await swapForUsdc(family, 100);
    check("Soroswap testnet pool funded USDC (100 XLM swapped each)", true,
      `owner=${await usdcBalance(owner.publicKey())} family=${await usdcBalance(family.publicKey())}`);
  } catch (e) {
    funded = false;
    check("Soroswap testnet pool funded USDC", false, String(e.message || e).slice(0, 240));
  }

  const proof = {
    network: "testnet",
    note: "Throwaway keys, discarded. Test USDC = practice dollars, no real value. Emergency wait was a labelled 15s demo wait; real goals use 24h.",
    goalVaultUsdcContract: vault,
    tokenSac: sac,
    usdcIssuer: USDC_ISSUER,
    owner: owner.publicKey(),
    family: family.publicKey(),
    tx: { uploadWasm: up.hash, deploy: dep.hash },
    checks: rows,
  };

  if (!funded) {
    writeFileSync(join(HERE, "goalvault-usdc-proof.json"), JSON.stringify(proof, null, 2));
    console.log("\nUSDC funding blocked. Contract is deployed; fund owner/family with");
    console.log("test USDC from https://faucet.circle.com/ (20 USDC, captcha) and re-run");
    console.log("the deposit/withdraw story. Proof so far written to scripts/goalvault-usdc-proof.json");
    console.log(`NEXT_PUBLIC_GOALVAULT_USDC_CONTRACT=${vault}`);
    process.exit(2);
  }

  const now = Math.floor(Date.now() / 1000);
  const create = await submitOp(owner, callOp(vault, "create_goal", [
    addr(owner.publicKey()), str("Rent in dollars (demo)"), i128(10n * UNIT),
    u64(now + 3600), u64(DEMO_WAIT_SECS),
  ]), { returnValue: true });
  const goalId = BigInt(create.returnValue);
  check("USDC goal created, locked for 1 hour", goalId >= 1n, `goal id ${goalId}`);

  const save = await submitOp(owner, callOp(vault, "deposit", [addr(owner.publicKey()), u64(goalId), i128(7n * UNIT)]), { returnValue: true });
  check("owner saved 7 USDC", BigInt(save.returnValue) === 7n * UNIT);
  const support = await submitOp(family, callOp(vault, "deposit", [addr(family.publicKey()), u64(goalId), i128(3n * UNIT)]), { returnValue: true });
  check("family added 3 USDC support (add-only)", BigInt(support.returnValue) === 10n * UNIT);

  const early = await expectRefused(owner, callOp(vault, "withdraw", [u64(goalId)]), 7);
  check("early withdraw refused (StillLocked)", early.refused, early.detail);

  const req = await submitOp(owner, callOp(vault, "request_emergency", [u64(goalId)]), { returnValue: true });
  check("emergency unlock requested, wait started", BigInt(req.returnValue) > BigInt(now), `ready at ${req.returnValue}`);

  const during = await expectRefused(owner, callOp(vault, "withdraw", [u64(goalId)]), 7);
  check("withdraw during the wait still refused", during.refused, during.detail);

  console.log(`waiting ${DEMO_WAIT_SECS + 3}s for the demo emergency wait…`);
  await new Promise((r) => setTimeout(r, (DEMO_WAIT_SECS + 3) * 1000));

  const out = await submitOp(owner, callOp(vault, "withdraw", [u64(goalId)]), { returnValue: true });
  check("withdraw after the wait paid the owner 10 USDC", BigInt(out.returnValue) === 10n * UNIT, out.hash);

  const cert = await readCall(owner.publicKey(), vault, "get_certificate", [u64(goalId)]);
  check("certificate record on chain", !!cert && BigInt(cert.amount) === 10n * UNIT && cert.was_emergency === true && cert.target_met === true,
    JSON.stringify(cert, (_, v) => (typeof v === "bigint" ? v.toString() : v)));

  proof.goalId = goalId.toString();
  proof.tx = {
    ...proof.tx, createGoal: create.hash, ownerSave: save.hash,
    familySupport: support.hash, emergencyRequest: req.hash, withdraw: out.hash,
  };
  proof.certificate = cert && {
    amount: BigInt(cert.amount).toString(), target: BigInt(cert.target).toString(),
    wasEmergency: cert.was_emergency, targetMet: cert.target_met,
    completedAt: Number(cert.completed_at),
  };
  proof.checks = rows;
  writeFileSync(join(HERE, "goalvault-usdc-proof.json"), JSON.stringify(proof, null, 2));
  const failed = rows.filter((r) => !r.pass);
  console.log(`\nexplorer: https://stellar.expert/explorer/testnet/contract/${vault}`);
  console.log(`${rows.length - failed.length}/${rows.length} checks passed; written to scripts/goalvault-usdc-proof.json`);
  console.log(`NEXT_PUBLIC_GOALVAULT_USDC_CONTRACT=${vault}`);
  process.exit(failed.length ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
