import { NextResponse } from "next/server";
import {
  Account,
  Address,
  Contract,
  Keypair,
  Networks,
  TransactionBuilder,
  rpc,
  scValToNative,
} from "@stellar/stellar-sdk";
import { fetchBalances, fetchActivity, isValidStellarAddress, isValidContractAddress } from "@/lib/stellar";
import { config } from "@/lib/config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const address = url.searchParams.get("address")?.trim();

  if (!address || (!isValidStellarAddress(address) && !isValidContractAddress(address))) {
    return NextResponse.json(
      { ok: false, error: "invalid address" },
      { status: 400 },
    );
  }

  try {
    if (address.startsWith("C")) {
      // Fingerprint (contract) wallet: Horizon has no account entry, so
      // read token balances from the SACs by simulation. The simulation
      // source is a throwaway unfunded account — it signs nothing.
      const balances = await contractBalances(address);
      return NextResponse.json({
        ok: true,
        network: config.network,
        horizonUrl: config.horizonUrl,
        address,
        balances,
        activity: [],
        smartWallet: true,
      });
    }
    const [balances, activity] = await Promise.all([
      fetchBalances(address),
      fetchActivity(address).catch(() => []),
    ]);
    return NextResponse.json({
      ok: true,
      network: config.network,
      horizonUrl: config.horizonUrl,
      address,
      balances,
      activity,
    });
  } catch (e: any) {
    const notFound =
      typeof e?.response?.status === "number" && e.response.status === 404;
    return NextResponse.json(
      {
        ok: false,
        error: notFound ? "account not found (fund it first)" : String(e?.message || e),
        notFound,
      },
      { status: notFound ? 404 : 502 },
    );
  }
}

async function contractBalances(address: string) {
  const server = new rpc.Server(config.sorobanRpcUrl, {
    allowHttp: config.network === "testnet",
  });
  const passphrase =
    config.network === "public" ? Networks.PUBLIC : Networks.TESTNET;
  const source = Keypair.random().publicKey();
  const tokens = [
    { code: "XLM", sac: config.xlmSac, type: "native" },
    { code: "USDC", sac: config.usdcSac, type: "credit_alphanum4", issuer: config.usdcIssuer },
  ];
  const out = [];
  for (const t of tokens) {
    try {
      const tx = new TransactionBuilder(new Account(source, "0"), {
        fee: "100",
        networkPassphrase: passphrase,
      })
        .addOperation(
          new Contract(t.sac).call("balance", new Address(address).toScVal()),
        )
        .setTimeout(60)
        .build();
      const sim = await server.simulateTransaction(tx);
      if (!rpc.Api.isSimulationSuccess(sim) || !sim.result?.retval) continue;
      const units = BigInt(scValToNative(sim.result.retval).toString());
      out.push({
        code: t.code,
        type: t.type,
        issuer: t.issuer,
        amount: (Number(units) / 10_000_000).toString(),
      });
    } catch {
      // One token failing must not blank the whole dashboard.
    }
  }
  return out;
}
