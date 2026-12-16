// Live check: Reflector oracle (SEP-40) testnet feeds used for the dollar
// price estimate. Read-only simulation, no keys, nothing spends.
// Run: node scripts/reflector-live.mjs
import {
  Account,
  Contract,
  Networks,
  TransactionBuilder,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";

const CEX_DEX = "CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63";
const FIAT = "CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W";
const READER = "GDUFXTO63LVTM2T2ZXUZKQVTWQU5A7GMDTZACAAY6B625YPFHSQSK3YL";
const server = new rpc.Server("https://soroban-testnet.stellar.org");

const other = (s) =>
  xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Other"), xdr.ScVal.scvSymbol(s)]);

async function call(contract, method, args = []) {
  const tx = new TransactionBuilder(new Account(READER, "0"), {
    fee: "100",
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(new Contract(contract).call(method, ...args))
    .setTimeout(60)
    .build();
  const sim = await server.simulateTransaction(tx);
  if (!rpc.Api.isSimulationSuccess(sim)) {
    throw new Error(`${method}: ${String(sim.error).split("\n")[0]}`);
  }
  return scValToNative(sim.result.retval);
}

const now = Math.floor(Date.now() / 1000);
for (const [label, contract, symbols] of [
  ["CEX/DEX", CEX_DEX, ["XLM", "USDC"]],
  ["Fiat", FIAT, ["NGN", "EUR"]],
]) {
  const decimals = Number(await call(contract, "decimals"));
  const assets = await call(contract, "assets");
  console.log(
    `${label} ${contract}\n  decimals=${decimals} assets=${assets.map((a) => a[1]).join(",")}`,
  );
  for (const symbol of symbols) {
    const raw = await call(contract, "lastprice", [other(symbol)]);
    if (!raw) {
      console.log(`  ${symbol}: no price on feed (app shows no estimate for it)`);
      continue;
    }
    const price = Number(raw.price) / 10 ** decimals;
    const age = now - Number(raw.timestamp);
    console.log(
      `  ${symbol}: $${price} (timestamp ${raw.timestamp}, ${age}s old, fresh=${age <= 1800})`,
    );
  }
}
console.log("Done. Estimate only — nothing trades at this price.");
