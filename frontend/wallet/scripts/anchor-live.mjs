// Practice cash-in/out proof against Stellar's public test anchor.
// SEP-1 discovery -> friendbot -> USDC trustline -> SEP-10 login ->
// SEP-24 interactive deposit + withdraw initiation -> status read-back.
// The interactive window itself needs a human in a browser, so this script
// honestly records initiation + status, never a faked completion.
// Writes anchor-proof.json (public data only, no secrets, no auth token).
import { writeFileSync } from "node:fs";
import {
  Asset,
  BASE_FEE,
  Horizon,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
} from "@stellar/stellar-sdk";

const HOME = "testanchor.stellar.org";
const checks = [];
const check = (name, ok, detail = "") => {
  checks.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name} ${detail}`);
  if (!ok) process.exitCode = 1;
};

const toml = await (await fetch(`https://${HOME}/.well-known/stellar.toml`)).text();
const get = (k) => toml.match(new RegExp(`^${k}\\s*=\\s*"([^"]*)"`, "m"))?.[1];
const webAuth = get("WEB_AUTH_ENDPOINT");
const sep24 = get("TRANSFER_SERVER_SEP0024");
check("SEP-1 discovery", Boolean(webAuth && sep24), `${webAuth} ${sep24}`);

const info = await (await fetch(`${sep24}/info`)).json();
check(
  "SEP-24 info USDC deposit+withdraw",
  Boolean(info.deposit?.USDC?.enabled && info.withdraw?.USDC?.enabled),
  `limits ${info.deposit.USDC.min_amount}-${info.deposit.USDC.max_amount}`,
);

const kp = Keypair.random();
await fetch(`https://friendbot.stellar.org?addr=${kp.publicKey()}`);
const horizon = new Horizon.Server("https://horizon-testnet.stellar.org");
const usdc = new Asset(
  "USDC",
  "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
);
let account = await horizon.loadAccount(kp.publicKey());
const trustTx = new TransactionBuilder(account, {
  fee: BASE_FEE,
  networkPassphrase: Networks.TESTNET,
})
  .addOperation(Operation.changeTrust({ asset: usdc }))
  .setTimeout(60)
  .build();
trustTx.sign(kp);
const trust = await horizon.submitTransaction(trustTx);
check("USDC trustline", Boolean(trust.hash), trust.hash);

const challengeRes = await fetch(`${webAuth}?account=${kp.publicKey()}`);
const { transaction } = await challengeRes.json();
const challenge = TransactionBuilder.fromXDR(transaction, Networks.TESTNET);
challenge.sign(kp);
const authRes = await fetch(webAuth, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ transaction: challenge.toXDR() }),
});
const { token } = await authRes.json();
check("SEP-10 login", authRes.ok && Boolean(token));

const flows = {};
for (const kind of ["deposit", "withdraw"]) {
  const res = await fetch(`${sep24}/transactions/${kind}/interactive`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      asset_code: "USDC",
      account: kp.publicKey(),
      amount: "5",
    }),
  });
  const j = await res.json();
  check(`SEP-24 ${kind} interactive start`, res.ok && Boolean(j.id && j.url), j.id || "");
  const statusRes = await fetch(`${sep24}/transaction?id=${j.id}`, {
    headers: { authorization: `Bearer ${token}` },
  });
  const status = (await statusRes.json()).transaction;
  check(
    `SEP-24 ${kind} status read-back`,
    statusRes.ok && status.id === j.id,
    `status=${status.status} (human finishes in anchor window)`,
  );
  flows[kind] = { id: j.id, status: status.status };
}

const proof = {
  anchor: HOME,
  account: kp.publicKey(),
  asset: "USDC (testnet practice dollars)",
  amount: "5",
  trustlineTx: trust.hash,
  deposit: flows.deposit,
  withdraw: flows.withdraw,
  note: "Initiation + status proven. Interactive completion needs a human in the anchor browser window; not faked here. No real cash, no naira.",
  checks: checks.map(({ name, ok }) => ({ name, ok })),
  passed: checks.filter((c) => c.ok).length,
  total: checks.length,
};
writeFileSync(new URL("./anchor-proof.json", import.meta.url), JSON.stringify(proof, null, 2) + "\n");
console.log(`\n${proof.passed}/${proof.total} checks passed`);
