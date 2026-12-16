// Proof for Varial (formerly Freighter) family support — honest scope:
// no browser extension exists in this environment, so this script builds
// the SAME unsigned add-only deposit transaction the support page builds
// (simulate -> assemble -> XDR), signs it with an external test key the
// way Varial would return signed XDR, and submits it on testnet.
// The real extension click-through still needs a human test.
import { writeFileSync } from "node:fs";
import {
  Account, Address, Contract, Horizon, Keypair, Networks,
  TransactionBuilder, authorizeInvocation, nativeToScVal, rpc, scValToNative,
} from "@stellar/stellar-sdk";

const RPC = "https://soroban-testnet.stellar.org";
const HORIZON = "https://horizon-testnet.stellar.org";
const VAULT = process.env.NEXT_PUBLIC_GOALVAULT_CONTRACT ||
  "CA6K3XB4DPT77LHVOSTIGW6NAATZAVLXSOZ2YPK6ZVUY3JDLHCR3HS3B";
const soroban = new rpc.Server(RPC);
const horizon = new Horizon.Server(HORIZON);
const addr = (s) => new Address(s).toScVal();
const u64 = (n) => nativeToScVal(BigInt(n), { type: "u64" });
const i128 = (n) => nativeToScVal(BigInt(n), { type: "i128" });
const str = (s) => nativeToScVal(s, { type: "string" });
const callOp = (m, args) => new Contract(VAULT).call(m, ...args);
const proof = { contract: VAULT, steps: [] };
const step = (name, ok, detail = "") => {
  proof.steps.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name} ${detail}`);
  if (!ok) process.exitCode = 1;
};

async function fund(kp) {
  const r = await fetch(`https://friendbot.stellar.org?addr=${kp.publicKey()}`);
  if (!r.ok) throw new Error("friendbot " + r.status);
}

async function submitSigned(signedXdr) {
  const tx = TransactionBuilder.fromXDR(signedXdr, Networks.TESTNET);
  const res = await soroban.sendTransaction(tx);
  let done = res;
  for (let i = 0; i < 25 && ["PENDING", "NOT_FOUND", undefined].includes(done.status); i++) {
    await new Promise((r) => setTimeout(r, 1200));
    done = await soroban.getTransaction(res.hash);
  }
  if (done.status !== "SUCCESS") throw new Error("tx " + done.status);
  return { hash: res.hash, returnValue: done.returnValue ? scValToNative(done.returnValue) : null };
}

// Owner creates a goal (device-key path, same as app submitOp).
async function submitOp(signer, op) {
  const pub = signer.publicKey();
  const account = await horizon.loadAccount(pub);
  const seq = account.sequenceNumber();
  const tx = new TransactionBuilder(new Account(pub, seq), { fee: "100", networkPassphrase: Networks.TESTNET })
    .addOperation(op).setTimeout(120).build();
  const sim = await soroban.simulateTransaction(tx);
  if (!rpc.Api.isSimulationSuccess(sim)) throw new Error("sim " + sim.error);
  const validUntil = sim.latestLedger + 60; // protocol-30 header XDR breaks getLatestLedger parsing in this SDK
  const signed = [];
  for (const e of sim.auth || []) {
    signed.push(await authorizeInvocation({
      signer, validUntilLedgerSeq: validUntil,
      invocation: e.invocation(), networkPassphrase: Networks.TESTNET,
    }));
  }
  const { Operation } = await import("@stellar/stellar-sdk");
  const op2 = Operation.invokeHostFunction({
    func: op.body.invokeHostFunctionOp.hostFunction, auth: signed,
  });
  const tx2 = new TransactionBuilder(new Account(pub, seq), { fee: "100", networkPassphrase: Networks.TESTNET })
    .addOperation(op2).setTimeout(120).build();
  const built = rpc.assembleTransaction(tx2, sim).build();
  built.sign(signer);
  return submitSigned(built.toXDR());
}

const owner = Keypair.random();
const supporter = Keypair.random(); // stands in for the Varial account
await fund(owner); await fund(supporter);
step("fund owner + supporter (friendbot)", true);

const unlock = Math.floor(Date.now() / 1000) + 7 * 24 * 3600;
const created = await submitOp(owner, callOp("create_goal", [
  addr(owner.publicKey()), str("Varial support proof"), i128(100_0000000n), u64(unlock), u64(60),
]));
const goalId = BigInt(created.returnValue);
step("owner creates goal", goalId > 0n, `goal ${goalId} tx ${created.hash}`);

// Build unsigned deposit exactly like lib/varial.ts buildSupportDepositXdr.
const from = supporter.publicKey();
const account = await horizon.loadAccount(from);
const tx = new TransactionBuilder(new Account(from, account.sequenceNumber()), {
  fee: "100", networkPassphrase: Networks.TESTNET,
}).addOperation(callOp("deposit", [addr(from), u64(goalId), i128(3_0000000n)]))
  .setTimeout(180).build();
const sim = await soroban.simulateTransaction(tx);
step("deposit simulates", rpc.Api.isSimulationSuccess(sim));
const credTypes = (sim.auth || []).map((e) => e.credentials().switch().name);
step("auth entries are source-account (tx signature covers them)",
  credTypes.every((t) => t === "sorobanCredentialsSourceAccount"), credTypes.join(",") || "none");
const unsignedXdr = rpc.assembleTransaction(tx, sim).build().toXDR();
step("unsigned deposit XDR built for external signer", unsignedXdr.length > 100);

// External signer returns signed XDR (what Varial signTransaction returns).
const external = TransactionBuilder.fromXDR(unsignedXdr, Networks.TESTNET);
external.sign(supporter);
const deposited = await submitSigned(external.toXDR());
step("externally-signed support deposit lands", deposited.returnValue === 3_0000000n,
  `tx ${deposited.hash} newBalance ${deposited.returnValue}`);

proof.goalId = goalId.toString();
proof.createTx = created.hash;
proof.supportTx = deposited.hash;
proof.supporter = from;
proof.note = "External-key signing of the exact unsigned XDR the support page builds. Real Varial extension click-through needs a human test.";
writeFileSync(new URL("./varial-support-proof.json", import.meta.url),
  JSON.stringify(proof, null, 2) + "\n");
console.log("proof written", proof.steps.filter((s) => s.ok).length + "/" + proof.steps.length);
