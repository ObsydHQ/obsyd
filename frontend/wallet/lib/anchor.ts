// Obsyd — practice cash-in / cash-out with Stellar's public test anchor.
//
// Standards used, nothing invented:
//   SEP-1  discover the anchor from its stellar.toml (no hard-coded endpoints)
//   SEP-10 prove the device key owns the account, get a short-lived token
//   SEP-24 open the anchor's interactive deposit / withdraw window, then poll
//          the transaction status until it finishes
//
// Honest limits: this is Stellar's TEST anchor on testnet. No real cash moves,
// there is no naira yet, and Obsyd has no licensed cash partner. Real cash-out
// (for example MoneyGram Ramps) needs partner approval — roadmap only.
import {
  Asset,
  BASE_FEE,
  Horizon,
  Keypair,
  Memo,
  Operation,
  TransactionBuilder,
} from "@stellar/stellar-sdk";
import { config, networkPassphrase } from "./config";

export const TEST_ANCHOR_HOME = "testanchor.stellar.org";

export type AnchorAsset = {
  /** Code the anchor expects: "USDC", "native" (XLM) or "SRT". */
  code: string;
  label: string;
  issuer?: string;
  min: number;
  max: number;
};

export type AnchorInfo = {
  webAuthEndpoint: string;
  transferServerSep24: string;
  signingKey?: string;
  deposit: AnchorAsset[];
  withdraw: AnchorAsset[];
};

export type AnchorTx = {
  id: string;
  kind: string;
  status: string;
  amount_in?: string;
  amount_out?: string;
  withdraw_anchor_account?: string;
  withdraw_memo?: string;
  withdraw_memo_type?: string;
  more_info_url?: string;
  stellar_transaction_id?: string;
  message?: string;
};

const LABELS: Record<string, string> = {
  USDC: "USDC — practice dollars",
  native: "XLM — practice lumens",
  SRT: "SRT — anchor practice token",
};

export function assetLabel(code: string): string {
  return LABELS[code] || code;
}

/** Minimal stellar.toml reader: top-level string keys + [[CURRENCIES]] blocks. */
export function parseStellarToml(toml: string): {
  keys: Record<string, string>;
  currencies: { code: string; issuer?: string }[];
} {
  const keys: Record<string, string> = {};
  const currencies: { code: string; issuer?: string }[] = [];
  let inCurrencies = false;
  let inSection = false;
  let current: { code: string; issuer?: string } | null = null;
  for (const raw of toml.split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    if (line === "[[CURRENCIES]]") {
      inCurrencies = true;
      current = { code: "" };
      currencies.push(current);
      continue;
    }
    if (line.startsWith("[")) {
      inCurrencies = false;
      inSection = true;
      current = null;
      continue;
    }
    const m = line.match(/^([A-Za-z0-9_]+)\s*=\s*"([^"]*)"/);
    if (!m) continue;
    if (inCurrencies && current) {
      if (m[1] === "code") current.code = m[2];
      if (m[1] === "issuer") current.issuer = m[2];
    } else if (!inCurrencies && !inSection) {
      keys[m[1]] = m[2];
    }
  }
  return { keys, currencies: currencies.filter((c) => c.code) };
}

type InfoSide = Record<string, { enabled?: boolean; min_amount?: number; max_amount?: number }>;

function sideAssets(
  side: InfoSide | undefined,
  currencies: { code: string; issuer?: string }[],
): AnchorAsset[] {
  if (!side) return [];
  return Object.entries(side)
    .filter(([, v]) => v.enabled)
    .map(([code, v]) => ({
      code,
      label: assetLabel(code),
      issuer: currencies.find((c) => c.code === code)?.issuer,
      min: v.min_amount ?? 0,
      max: v.max_amount ?? Number.MAX_SAFE_INTEGER,
    }));
}

/** SEP-1 discovery + SEP-24 /info, read live from the anchor. */
export async function fetchAnchorInfo(
  homeDomain = TEST_ANCHOR_HOME,
): Promise<AnchorInfo> {
  const tomlRes = await fetch(`https://${homeDomain}/.well-known/stellar.toml`);
  if (!tomlRes.ok) throw new Error("Could not read the test anchor info.");
  const { keys, currencies } = parseStellarToml(await tomlRes.text());
  const webAuthEndpoint = keys.WEB_AUTH_ENDPOINT;
  const transferServerSep24 = keys.TRANSFER_SERVER_SEP0024;
  if (!webAuthEndpoint || !transferServerSep24) {
    throw new Error("Test anchor does not offer cash-in/out right now.");
  }
  const infoRes = await fetch(`${transferServerSep24}/info`);
  if (!infoRes.ok) throw new Error("Could not read cash-in/out limits.");
  const info = await infoRes.json();
  return {
    webAuthEndpoint,
    transferServerSep24,
    signingKey: keys.SIGNING_KEY,
    deposit: sideAssets(info.deposit, currencies),
    withdraw: sideAssets(info.withdraw, currencies),
  };
}

/** SEP-10: sign the anchor challenge with the device key, get a token. */
export async function anchorAuth(
  info: AnchorInfo,
  signer: Keypair,
): Promise<string> {
  const account = signer.publicKey();
  const chRes = await fetch(
    `${info.webAuthEndpoint}?account=${encodeURIComponent(account)}`,
  );
  if (!chRes.ok) throw new Error("Anchor login failed. Try again.");
  const { transaction } = await chRes.json();
  const challenge = TransactionBuilder.fromXDR(transaction, networkPassphrase);
  challenge.sign(signer);
  const res = await fetch(info.webAuthEndpoint, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ transaction: challenge.toXDR() }),
  });
  if (!res.ok) throw new Error("Anchor login was refused. Try again.");
  const { token } = await res.json();
  if (!token) throw new Error("Anchor login gave no token. Try again.");
  return token as string;
}

export function validateAnchorAmount(
  amount: string,
  asset: AnchorAsset,
): string | null {
  const n = Number(amount);
  if (!amount || Number.isNaN(n) || n <= 0) return "Enter an amount.";
  if (n < asset.min) return `Smallest practice amount is ${asset.min}.`;
  if (n > asset.max) return `Biggest practice amount is ${asset.max}.`;
  return null;
}

/** SEP-24: start an interactive deposit (cash in) or withdraw (cash out). */
export async function startAnchorFlow(
  info: AnchorInfo,
  token: string,
  kind: "deposit" | "withdraw",
  assetCode: string,
  account: string,
  amount: string,
): Promise<{ id: string; url: string }> {
  const res = await fetch(
    `${info.transferServerSep24}/transactions/${kind}/interactive`,
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ asset_code: assetCode, account, amount }),
    },
  );
  const j = await res.json().catch(() => ({}));
  if (!res.ok || !j.id || !j.url) {
    throw new Error(j.error || "Anchor could not start. Try again.");
  }
  return { id: j.id, url: j.url };
}

export async function anchorTxStatus(
  info: AnchorInfo,
  token: string,
  id: string,
): Promise<AnchorTx> {
  const res = await fetch(
    `${info.transferServerSep24}/transaction?id=${encodeURIComponent(id)}`,
    { headers: { authorization: `Bearer ${token}` } },
  );
  if (!res.ok) throw new Error("Could not check anchor status.");
  const j = await res.json();
  return j.transaction as AnchorTx;
}

const STATUS_TEXT: Record<string, string> = {
  incomplete: "Waiting for you in the anchor window…",
  pending_user_transfer_start: "Anchor is ready. Send the practice money to finish cash-out.",
  pending_anchor: "Anchor is working…",
  pending_external: "Waiting for the outside payment…",
  pending_stellar: "Waiting for Stellar…",
  pending_trust: "Allow the asset in your wallet first, then the anchor can pay you.",
  pending_user: "Anchor needs one more step from you in its window.",
  completed: "Done. Practice cash finished.",
  refunded: "Refunded by the anchor.",
  error: "Anchor reported an error.",
  expired: "This anchor request expired. Start again.",
  no_market: "Anchor has no market for this right now.",
  too_small: "Amount is too small for the anchor.",
  too_large: "Amount is too large for the anchor.",
};

export function anchorStatusText(status: string): string {
  return STATUS_TEXT[status] || `Anchor status: ${status}`;
}

export function isAnchorDone(status: string): boolean {
  return ["completed", "refunded", "error", "expired"].includes(status);
}

/** Classic wallets must allow a non-native asset before the anchor can pay it. */
export async function ensureTrustline(
  signer: Keypair,
  asset: AnchorAsset,
): Promise<string | null> {
  if (asset.code === "native" || !asset.issuer) return null;
  const horizon = new Horizon.Server(config.horizonUrl);
  const account = await horizon.loadAccount(signer.publicKey());
  const balances: any[] = (account as any).balances || [];
  const has = balances.some(
    (b) => b.asset_code === asset.code && b.asset_issuer === asset.issuer,
  );
  if (has) return null;
  const tx = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase,
  })
    .addOperation(
      Operation.changeTrust({ asset: new Asset(asset.code, asset.issuer) }),
    )
    .setTimeout(60)
    .build();
  tx.sign(signer);
  const res = await horizon.submitTransaction(tx);
  return res.hash;
}

/**
 * Cash-out step 2: after the anchor window, SEP-24 asks the wallet to send
 * the asset to the anchor account with the given memo.
 */
export async function sendToAnchor(
  signer: Keypair,
  asset: AnchorAsset,
  amount: string,
  tx: AnchorTx,
): Promise<string> {
  if (!tx.withdraw_anchor_account) {
    throw new Error("Anchor has not given a payment address yet.");
  }
  const horizon = new Horizon.Server(config.horizonUrl);
  const account = await horizon.loadAccount(signer.publicKey());
  const stellarAsset =
    asset.code === "native"
      ? Asset.native()
      : new Asset(asset.code, asset.issuer!);
  const builder = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase,
  }).addOperation(
    Operation.payment({
      destination: tx.withdraw_anchor_account,
      asset: stellarAsset,
      amount,
    }),
  );
  if (tx.withdraw_memo) {
    builder.addMemo(
      tx.withdraw_memo_type === "id"
        ? Memo.id(tx.withdraw_memo)
        : tx.withdraw_memo_type === "hash"
          ? Memo.hash(tx.withdraw_memo)
          : Memo.text(tx.withdraw_memo),
    );
  }
  const built = builder.setTimeout(60).build();
  built.sign(signer);
  const res = await horizon.submitTransaction(built);
  return res.hash;
}
