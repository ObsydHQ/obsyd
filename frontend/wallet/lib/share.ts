// Obsyd — shareable proof links: public certificate, X share, SEP-7.
//
// Honest limits:
// - A certificate is a proof record read from the chain, not a legal
//   document. The public page shows only what the contract recorded.
// - A private goal's share link carries private=1 and the page then shows
//   no name, amount, or owner. On-chain data stays public either way —
//   private means "not shown here", never "hidden on chain".
// - SEP-7 (web+stellar:pay) pays a wallet address. It cannot put money
//   inside a locked GoalVault box; that needs the support link, which
//   calls the contract deposit. SEP-7 is used for Receive only.
import type { GoalAsset } from "./goalvault";

/** Path to the public certificate page for a goal. */
export function certificateHref(
  goalId: bigint | number | string,
  asset: GoalAsset = "XLM",
  privateGoal = false,
): string {
  const params = new URLSearchParams();
  if (asset === "USDC") params.set("asset", "usdc");
  if (privateGoal) params.set("private", "1");
  const qs = params.toString();
  return `/certificate/${encodeURIComponent(String(goalId))}${qs ? `?${qs}` : ""}`;
}

/** Full public certificate link, safe to share anywhere. */
export function certificateLink(
  origin: string,
  goalId: bigint | number | string,
  asset: GoalAsset = "XLM",
  privateGoal = false,
): string {
  return `${origin.replace(/\/+$/, "")}${certificateHref(goalId, asset, privateGoal)}`;
}

/**
 * Ready-to-post X text in basic English. Handles follow the X plan:
 * @BuildOnStellar + @Stellar_Nigeria on proof posts, nobody spammed.
 * This only fills the share box — the user taps post themselves.
 */
export function certificateShareText(input: {
  goalName?: string;
  amountLabel?: string;
  targetMet?: boolean;
  privateGoal?: boolean;
}): string {
  if (input.privateGoal || !input.goalName || !input.amountLabel) {
    return [
      "I finished a savings goal in Obsyd 🎉",
      "",
      "My money was locked in my own box. Only my fingerprint could open it. Family could add, nobody could remove.",
      "",
      "Proof on Stellar 👇",
      "@BuildOnStellar @Stellar_Nigeria",
    ].join("\n");
  }
  return [
    `I saved ${input.amountLabel} for ${input.goalName} in Obsyd 🎉`,
    "",
    input.targetMet
      ? "Target reached. The box stayed locked until my date, and only my fingerprint opened it."
      : "The box stayed locked until I opened it with my fingerprint.",
    "Family could add money. Nobody could remove it. No ajo, no rotation, no running away.",
    "",
    "Proof on Stellar 👇",
    "@BuildOnStellar @Stellar_Nigeria",
  ].join("\n");
}

/** X share intent link. Opens X with the text ready; never auto-posts. */
export function xShareUrl(text: string, url: string): string {
  const params = new URLSearchParams({ text, url });
  return `https://x.com/intent/post?${params.toString()}`;
}

/**
 * SEP-7 payment URI for Receive: other Stellar wallets can tap or scan it
 * and the amount + asset are already filled. Pays the wallet address —
 * it does not deposit into a locked goal box.
 */
export function sep7PayUri(input: {
  destination: string;
  amount?: string;
  assetCode?: string;
  assetIssuer?: string;
  msg?: string;
}): string {
  const destination = input.destination.trim();
  if (!destination) throw new Error("A destination address is needed.");
  const params = new URLSearchParams({ destination });
  const amount = input.amount?.trim();
  if (amount) {
    if (!/^\d+(\.\d+)?$/.test(amount) || Number(amount) <= 0) {
      throw new Error("Enter an amount above zero, like 5 or 2.50.");
    }
    params.set("amount", amount);
  }
  const code = (input.assetCode || "XLM").trim().toUpperCase();
  if (code !== "XLM") {
    if (!input.assetIssuer?.trim()) {
      throw new Error(`${code} needs its issuer address in a SEP-7 link.`);
    }
    params.set("asset_code", code);
    params.set("asset_issuer", input.assetIssuer.trim());
  }
  if (input.msg?.trim()) params.set("msg", input.msg.trim().slice(0, 300));
  return `web+stellar:pay?${params.toString()}`;
}
