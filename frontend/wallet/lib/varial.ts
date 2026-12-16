// Obsyd — Varial (formerly Freighter) family support.
//
// Freighter was renamed Varial in Oct 2026; the official client library is
// @stellar/varial-sdk (the old @stellar/freighter-api keeps working). A
// supporter connects their own Varial wallet on the support page and signs
// ONE add-only GoalVault deposit. They never get withdraw rights: the
// contract only lets the owner open the box, and this code only ever
// builds `deposit` (and an optional USDC trustline) transactions.
import {
  Account,
  Asset,
  Operation,
  TransactionBuilder,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import { config } from "./config";
import {
  goalVaultContractId,
  hasUsdcTrustline,
  plainDeviceError,
  type GoalAsset,
} from "./goalvault";
import {
  NETWORK_PASSPHRASE,
  addr,
  callOp,
  horizon,
  i128,
  soroban,
  u64,
} from "./soroban";

export const VARIAL_INSTALL_URL = "https://varialwallet.com";
export const VARIAL_LABEL = "Varial (formerly Freighter)";

type ApiError = { message?: string; code?: number } | undefined;

/** The slice of @stellar/varial-sdk we use. Injectable for unit tests. */
export type VarialApi = {
  isConnected: () => Promise<{ isConnected: boolean; error?: ApiError }>;
  requestAccess: () => Promise<{ address: string; error?: ApiError }>;
  getNetwork: () => Promise<{
    network: string;
    networkPassphrase: string;
    error?: ApiError;
  }>;
  signTransaction: (
    xdr: string,
    opts?: { networkPassphrase?: string; address?: string },
  ) => Promise<{ signedTxXdr: string; signerAddress: string; error?: ApiError }>;
  signAuthEntry?: (
    entryXdr: string,
    opts?: { networkPassphrase?: string; address?: string },
  ) => Promise<{ signedAuthEntry: string | null; signerAddress: string; error?: ApiError }>;
};

let cachedApi: VarialApi | null = null;
async function loadApi(): Promise<VarialApi> {
  if (cachedApi) return cachedApi;
  // Dynamic import: the SDK talks to the browser extension and must never
  // run during server rendering.
  const mod = await import("@stellar/varial-sdk");
  cachedApi = mod as unknown as VarialApi;
  return cachedApi;
}

// ── pure helpers (unit-tested) ──────────────────────────────────────────────

export function isTestnetPassphrase(passphrase: string): boolean {
  return passphrase === NETWORK_PASSPHRASE && config.network === "testnet"
    ? true
    : passphrase === "Test SDF Network ; September 2015";
}

/** Plain-English version of a Varial extension error. */
export function plainVarialError(err: unknown): string {
  const msg =
    err && typeof err === "object" && "message" in err
      ? String((err as { message?: unknown }).message ?? "")
      : err instanceof Error
        ? err.message
        : String(err ?? "");
  if (/reject|denied|declin|cancel/i.test(msg)) {
    return "You closed or rejected the Varial window, so nothing was sent. Tap again when you are ready.";
  }
  if (/not.*install|no.*extension|not.*found|undefined/i.test(msg)) {
    return `Varial extension was not found in this browser. Install it from varialwallet.com, or use the free test wallet below.`;
  }
  if (/lock/i.test(msg)) {
    return "Your Varial wallet is locked. Unlock it in the extension, then tap connect again.";
  }
  return msg
    ? `Varial said: ${msg.split("\n")[0].slice(0, 160)}`
    : "Varial could not finish. Nothing was sent.";
}

export type BalanceLine = {
  asset_type: string;
  asset_code?: string;
  asset_issuer?: string;
  balance: string;
};

export type SupporterCheck =
  | { ok: true }
  | { ok: false; reason: string; needsTrustline?: boolean };

/** Can this classic account pay `amountStroops` of `asset` right now? */
export function assessSupporterBalances(
  balances: BalanceLine[],
  asset: GoalAsset,
  amountStroops: bigint,
  usdcIssuer: string = config.usdcIssuer,
): SupporterCheck {
  const toStroops = (s: string) => {
    const [i, f = ""] = s.split(".");
    return BigInt(i) * 10_000_000n + BigInt((f + "0000000").slice(0, 7) || "0");
  };
  const native = balances.find((b) => b.asset_type === "native");
  const nativeStroops = native ? toStroops(native.balance) : 0n;
  if (asset === "XLM") {
    // Keep a little back for the network fee and account reserve.
    if (nativeStroops < amountStroops + 10_000_000n) {
      return {
        ok: false,
        reason:
          "Not enough test XLM in your Varial wallet for this amount plus fees. Fund it with testnet money first (Varial → testnet faucet), then try again.",
      };
    }
    return { ok: true };
  }
  const usdc = balances.find(
    (b) => b.asset_code === "USDC" && b.asset_issuer === usdcIssuer,
  );
  if (!usdc) {
    return {
      ok: false,
      needsTrustline: true,
      reason:
        "Your Varial wallet has not allowed test USDC yet. Tap “Allow USDC with Varial” first — one small signature, then you can add support.",
    };
  }
  if (toStroops(usdc.balance) < amountStroops) {
    return {
      ok: false,
      reason:
        "Not enough practice USDC in your Varial wallet for this amount. Get test USDC first, then try again.",
    };
  }
  if (nativeStroops < 10_000_000n) {
    return {
      ok: false,
      reason:
        "Your Varial wallet needs a little test XLM to pay the network fee. Fund it on testnet first.",
    };
  }
  return { ok: true };
}

// ── connect ─────────────────────────────────────────────────────────────────

export async function connectVarial(
  api?: VarialApi,
): Promise<{ address: string; network: string }> {
  const varial = api ?? (await loadApi());
  let connected: boolean;
  try {
    connected = (await varial.isConnected()).isConnected;
  } catch (err) {
    throw new Error(plainVarialError(err));
  }
  if (!connected) {
    throw new Error(
      `Varial extension was not found in this browser. Install it from varialwallet.com (it used to be called Freighter), then reload this page — or use the free test wallet below.`,
    );
  }
  const access = await varial.requestAccess();
  if (access.error || !access.address) {
    throw new Error(plainVarialError(access.error ?? "rejected"));
  }
  const net = await varial.getNetwork();
  if (net.error) throw new Error(plainVarialError(net.error));
  if (!isTestnetPassphrase(net.networkPassphrase)) {
    throw new Error(
      `Your Varial wallet is on ${net.network || "another network"}, but Obsyd goals live on Stellar testnet. Open Varial, switch network to Testnet, then connect again. No real money is used here.`,
    );
  }
  return { address: access.address, network: net.network };
}

// ── transactions ────────────────────────────────────────────────────────────

async function signWithVarial(
  varial: VarialApi,
  unsignedXdr: string,
  address: string,
): Promise<string> {
  const res = await varial.signTransaction(unsignedXdr, {
    networkPassphrase: NETWORK_PASSPHRASE,
    address,
  });
  if (res.error || !res.signedTxXdr) {
    throw new Error(plainVarialError(res.error ?? "rejected"));
  }
  if (res.signerAddress && res.signerAddress !== address) {
    throw new Error(
      "Varial signed with a different account than the one connected. Switch back in Varial and try again. Nothing was sent.",
    );
  }
  return res.signedTxXdr;
}

/** Build + simulate the add-only deposit, ready for an external signature. */
export async function buildSupportDepositXdr(input: {
  from: string;
  goalId: bigint | number | string;
  amountStroops: bigint;
  asset: GoalAsset;
}): Promise<string> {
  const contract = goalVaultContractId(input.asset);
  if (!contract) throw new Error("This goal box is not set up yet.");
  if (input.amountStroops <= 0n) throw new Error("Enter an amount above zero.");
  const account = await horizon.loadAccount(input.from);
  const seq = account.sequenceNumber();
  const op = callOp(contract, "deposit", [
    addr(input.from),
    u64(BigInt(input.goalId)),
    i128(input.amountStroops),
  ]);
  const tx = new TransactionBuilder(new Account(input.from, seq), {
    fee: "100",
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(op)
    .setTimeout(180)
    .build();
  const sim = await soroban.simulateTransaction(tx);
  if (!rpc.Api.isSimulationSuccess(sim)) {
    throw new Error(plainDeviceError(new Error(String(sim.error)), "deposit", input.asset));
  }
  // When the supporter is the transaction source, Soroban auth entries are
  // source-account credentials: the Varial transaction signature covers
  // them, no separate auth-entry signature is needed.
  const built = rpc.assembleTransaction(tx, sim).build();
  return built.toXDR();
}

async function submitSigned(signedXdr: string): Promise<{ hash: string; returnValue: unknown }> {
  const tx = TransactionBuilder.fromXDR(signedXdr, NETWORK_PASSPHRASE);
  const res = await soroban.sendTransaction(tx);
  let done: any = res;
  for (
    let i = 0;
    i < 25 && ["PENDING", "NOT_FOUND", undefined].includes(done.status);
    i++
  ) {
    await new Promise((r) => setTimeout(r, 1200));
    done = await soroban.getTransaction(res.hash);
  }
  if (!(done.status === "SUCCESS" || done.successful === true)) {
    throw new Error(
      `The network did not accept this support (${done.status ?? "unknown"}). Check your balance and try again.`,
    );
  }
  return {
    hash: res.hash,
    returnValue: done.returnValue ? scValToNative(done.returnValue) : null,
  };
}

/**
 * Add support from a connected Varial wallet. Add-only by construction:
 * the only contract call this can build is `deposit`.
 */
export async function varialSupportDeposit(
  input: {
    from: string;
    goalId: bigint | number | string;
    amountStroops: bigint;
    asset: GoalAsset;
  },
  api?: VarialApi,
): Promise<{ hash: string; newBalance: bigint; from: string }> {
  const varial = api ?? (await loadApi());
  const net = await varial.getNetwork();
  if (!net.error && !isTestnetPassphrase(net.networkPassphrase)) {
    throw new Error(
      "Your Varial wallet moved off testnet. Switch it back to Testnet, then try again. Nothing was sent.",
    );
  }
  const account = await horizon.loadAccount(input.from);
  const check = assessSupporterBalances(
    account.balances as BalanceLine[],
    input.asset,
    input.amountStroops,
  );
  if (!check.ok) throw new Error(check.reason);
  const unsigned = await buildSupportDepositXdr(input);
  const signed = await signWithVarial(varial, unsigned, input.from);
  const { hash, returnValue } = await submitSigned(signed);
  return {
    hash,
    newBalance: typeof returnValue === "bigint" ? returnValue : BigInt(String(returnValue ?? 0)),
    from: input.from,
  };
}

/** One-signature “Allow USDC” trustline through Varial. */
export async function varialAllowUsdc(address: string, api?: VarialApi): Promise<string> {
  const varial = api ?? (await loadApi());
  if (await hasUsdcTrustline(address)) return "";
  const account = await horizon.loadAccount(address);
  const tx = new TransactionBuilder(account, {
    fee: "1000",
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(
      Operation.changeTrust({ asset: new Asset("USDC", config.usdcIssuer) }),
    )
    .setTimeout(180)
    .build();
  const signed = await signWithVarial(varial, tx.toXDR(), address);
  const signedTx = TransactionBuilder.fromXDR(signed, NETWORK_PASSPHRASE);
  const res = await horizon.submitTransaction(signedTx as never);
  return res.hash;
}

export { xdr };
