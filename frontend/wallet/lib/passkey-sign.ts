// Obsyd — browser passkey signing for Soroban auth entries.
//
// This is the in-app version of the proven testnet flow in
// scripts/passkey-live.mjs: simulate (recording), take the auth entry that
// belongs to the passkey wallet (a C… contract account), hash the host auth
// payload, use that hash as the WebAuthn challenge, put the fingerprint
// assertion into the entry as the signature, re-simulate in enforcing mode
// (this runs the wallet's real __check_auth), assemble, let a separate
// relayer key pay the fee and sign the transaction envelope, submit, poll.
//
// The relayer has no power over the wallet. Only the passkey assertion —
// bound to this exact invocation by the challenge — authorises the call.
import {
  Account,
  Address,
  Operation,
  SorobanDataBuilder,
  TransactionBuilder,
  authorizeInvocation,
  hash,
  rpc,
  scValToNative,
  xdr,
  type Keypair,
} from "@stellar/stellar-sdk";
import { NETWORK_PASSPHRASE, horizon, readCall, soroban } from "./soroban";
import { fromB64url } from "./passkey";

// ── P-256 signature: WebAuthn DER → raw r‖s, low-s ─────────────────────────
// secp256r1_verify on-chain wants the 64-byte raw form with s in the lower
// half of the curve order; WebAuthn hands back DER, sometimes with high s.
const P256_N =
  0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;

export function derToRawLowS(der: Uint8Array): Uint8Array {
  const b = der;
  if (b.length < 8 || b[0] !== 0x30) {
    throw new Error("Fingerprint signature was not in the expected format.");
  }
  let i = 1;
  // SEQUENCE length: short form, or long form 0x81 <len> (signatures are
  // small, so longer forms never occur in practice).
  const seqLenByte = b[i++];
  if (seqLenByte === 0x81) i += 1;
  else if (seqLenByte > 0x81) {
    throw new Error("Fingerprint signature was not in the expected format.");
  }
  const readInt = (): bigint => {
    if (b[i++] !== 0x02) {
      throw new Error("Fingerprint signature was not in the expected format.");
    }
    const len = b[i++];
    if (!len || i + len > b.length) {
      throw new Error("Fingerprint signature was not in the expected format.");
    }
    let v = 0n;
    for (let j = 0; j < len; j++) v = (v << 8n) | BigInt(b[i + j]);
    i += len;
    return v;
  };
  const r = readInt();
  let s = readInt();
  if (r <= 0n || r >= P256_N || s <= 0n || s >= P256_N) {
    throw new Error("Fingerprint signature was not valid for this wallet.");
  }
  if (s > P256_N / 2n) s = P256_N - s;
  const out = new Uint8Array(64);
  const put = (v: bigint, offset: number) => {
    let x = v;
    for (let j = 31; j >= 0; j--) {
      out[offset + j] = Number(x & 0xffn);
      x >>= 8n;
    }
  };
  put(r, 0);
  put(s, 32);
  return out;
}

// ── webauthn::Assertion as the wallet contract expects it ──────────────────
// A #[contracttype] struct: an ScMap with symbol keys in lexicographic order.
export function assertionScVal(input: {
  publicKey: Uint8Array;
  authData: Uint8Array;
  clientDataJSON: Uint8Array;
  signature: Uint8Array; // raw r‖s, low-s
  nonce: bigint;
}): xdr.ScVal {
  const e = (k: string, v: xdr.ScVal) =>
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(k), val: v });
  return xdr.ScVal.scvMap([
    e("auth_data", xdr.ScVal.scvBytes(input.authData)),
    e("client_data_json", xdr.ScVal.scvBytes(input.clientDataJSON)),
    e("nonce", xdr.ScVal.scvU64(input.nonce)),
    e("public_key", xdr.ScVal.scvBytes(input.publicKey)),
    e("signature", xdr.ScVal.scvBytes(input.signature)),
  ]);
}

export function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim().replace(/^0x/, "");
  if (!clean || clean.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(clean)) {
    throw new Error("Saved passkey key is damaged. Register the passkey again in Settings → Passkeys.");
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

type AddressCreds = InstanceType<typeof xdr.SorobanAddressCredentials>;

function addressCreds(
  entry: xdr.SorobanAuthorizationEntry,
): { creds: AddressCreds; arm: "v1" | "v2" } | null {
  const c = entry.credentials;
  if (c.type === "sorobanCredentialsAddress") return { creds: c.value, arm: "v1" };
  if (c.type === "sorobanCredentialsAddressV2") return { creds: c.value, arm: "v2" };
  return null;
}

/**
 * The hash the host will check the assertion against. V1 entries sign
 * HashIdPreimageSorobanAuthorization; V2 additionally binds the address.
 * This hash, byte for byte, is the WebAuthn challenge.
 */
export function authPayload(
  entry: xdr.SorobanAuthorizationEntry,
  expirationLedger: number,
): Uint8Array {
  const found = addressCreds(entry);
  if (!found) throw new Error("This action did not ask for your fingerprint.");
  const common = {
    networkId: hash(new TextEncoder().encode(NETWORK_PASSPHRASE)),
    nonce: found.creds.nonce,
    signatureExpirationLedger: expirationLedger,
    invocation: entry.rootInvocation,
  };
  const preimage =
    found.arm === "v2"
      ? xdr.HashIdPreimage.envelopeTypeSorobanAuthorizationWithAddress(
          new xdr.HashIdPreimageSorobanAuthorizationWithAddress({
            ...common,
            address: found.creds.address,
          }),
        )
      : xdr.HashIdPreimage.envelopeTypeSorobanAuthorization(
          new xdr.HashIdPreimageSorobanAuthorization(common),
        );
  return hash(preimage.toXDR());
}

function plainSimError(sim: unknown): string {
  const s = String((sim as { error?: unknown })?.error ?? "");
  const contractErr = s.match(/Error\(Contract, #(\d+)\)/);
  if (contractErr) {
    return `The contract said no (error #${contractErr[1]}). Check the amount, the date, and that the goal is still open.`;
  }
  const first = s.split("\n").find((l) => l.trim()) || "simulation failed";
  return `This action cannot go through: ${first.slice(0, 180)}`;
}

export type PasskeySubmitResult = {
  hash: string;
  ledger: number | undefined;
  returnValue: unknown;
};

/**
 * Submit one contract call authorised by the Obsyd wallet contract.
 *
 * `signWalletEntry` receives the exact host auth payload hash and returns
 * the signature ScVal the wallet's `__check_auth` expects: a WebAuthn
 * assertion for the owner passkey, or `Vec[session_id, ed25519_sig, nonce]`
 * for a capped session key (auto-save). The relayer device key only pays
 * the fee and signs the envelope; it has no power over the wallet.
 */
export async function submitWithWalletAuth(input: {
  relayer: Keypair;
  walletAddress: string; // C… Obsyd wallet
  op: xdr.Operation;
  signWalletEntry: (payload: Uint8Array) => Promise<xdr.ScVal>;
  authFailureMessage?: string;
}): Promise<PasskeySubmitResult> {
  const { relayer, walletAddress, op, signWalletEntry } = input;
  if (!walletAddress.startsWith("C")) {
    throw new Error("Your saved wallet is not a passkey wallet. Open Settings → Passkeys to set one up.");
  }
  const relayerPub = relayer.publicKey();
  const account = await horizon.loadAccount(relayerPub);
  const seq = account.sequenceNumber();
  const buildTx = (operation: xdr.Operation) =>
    new TransactionBuilder(new Account(relayerPub, seq), {
      fee: "100",
      networkPassphrase: NETWORK_PASSPHRASE,
    })
      .addOperation(operation)
      .setTimeout(120)
      .build();

  // 1. Recording simulation: learn which auth entries the call needs.
  const sim1 = await soroban.simulateTransaction(buildTx(op));
  if (!rpc.Api.isSimulationSuccess(sim1)) throw new Error(plainSimError(sim1));
  const entries = sim1.result?.auth ?? [];

  // sim1.latestLedger, not getLatestLedger(): this SDK version cannot parse
  // the protocol-30 ledger header XDR getLatestLedger returns on testnet.
  const expiration = sim1.latestLedger + 100;
  const signedEntries: xdr.SorobanAuthorizationEntry[] = [];
  let walletEntry: xdr.SorobanAuthorizationEntry | null = null;

  for (const entry of entries) {
    const found = addressCreds(entry);
    if (!found) {
      signedEntries.push(entry);
      continue;
    }
    const who = Address.fromScAddress(found.creds.address).toString();
    if (who === walletAddress) {
      if (walletEntry) {
        throw new Error("This action asked for wallet approval twice. Nothing was sent.");
      }
      walletEntry = entry;
      signedEntries.push(entry); // placeholder, replaced after signing
    } else if (who === relayerPub) {
      signedEntries.push(
        await authorizeInvocation({
          signer: relayer,
          validUntilLedgerSeq: expiration,
          invocation: entry.rootInvocation,
          networkPassphrase: NETWORK_PASSPHRASE,
        }),
      );
    } else {
      throw new Error(
        "This action needs a signature from another wallet, so it cannot be sent from here. Nothing was sent.",
      );
    }
  }
  if (!walletEntry) {
    throw new Error("This action did not ask for wallet approval, so nothing was sent.");
  }

  // 2. Sign the exact auth payload (fingerprint assertion or session key).
  const signature = await signWalletEntry(authPayload(walletEntry, expiration));
  const found = addressCreds(walletEntry)!;
  const creds = new xdr.SorobanAddressCredentials({
    address: found.creds.address,
    nonce: found.creds.nonce,
    signatureExpirationLedger: expiration,
    signature,
  });
  const signedWalletEntry = new xdr.SorobanAuthorizationEntry({
    credentials:
      found.arm === "v2"
        ? xdr.SorobanCredentials.sorobanCredentialsAddressV2(creds)
        : xdr.SorobanCredentials.sorobanCredentialsAddress(creds),
    rootInvocation: walletEntry.rootInvocation,
  });
  const finalEntries = signedEntries.map((e) =>
    e === walletEntry ? signedWalletEntry : e,
  );

  const body = op.body;
  if (body.type !== "invokeHostFunction") {
    throw new Error("Only contract calls can be signed here.");
  }
  const op2 = Operation.invokeHostFunction({
    func: body.invokeHostFunctionOp.hostFunction,
    auth: finalEntries,
  });
  const tx2 = buildTx(op2);

  // 3. Enforcing simulation: runs the wallet's real __check_auth before we
  //    spend a fee on a transaction the network would refuse.
  const sim2 = await soroban.simulateTransaction(tx2);
  if (!rpc.Api.isSimulationSuccess(sim2)) {
    throw new Error(
      `${input.authFailureMessage || "Wallet approval was not accepted for this action. Nothing was sent."} (${plainSimError(sim2)})`,
    );
  }

  // 4. Assemble, relayer signs, submit. Wallet auth bumps many entries'
  //    TTLs and simulation underestimates the refundable rent (observed
  //    live on testnet), so buffer the refundable resource fee — the unused
  //    part is returned to the fee payer.
  const builder = rpc.assembleTransaction(tx2, sim2);
  if (builder.sorobanData) {
    builder.setSorobanData(
      new SorobanDataBuilder(builder.sorobanData)
        .setResourceFee(builder.sorobanData.resourceFee + 300_000n)
        .build(),
    );
  }
  const built = builder.build();
  built.sign(relayer);
  const sent = await soroban.sendTransaction(built);
  if (sent.status === "ERROR") {
    throw new Error("The network refused this transaction. Nothing was saved. Try again.");
  }
  let done = await soroban.getTransaction(sent.hash);
  for (let i = 0; i < 30 && done.status === rpc.Api.GetTransactionStatus.NOT_FOUND; i++) {
    await new Promise((r) => setTimeout(r, 1200));
    done = await soroban.getTransaction(sent.hash);
  }
  if (done.status !== rpc.Api.GetTransactionStatus.SUCCESS) {
    throw new Error(
      done.status === rpc.Api.GetTransactionStatus.NOT_FOUND
        ? "Sent, but the network has not confirmed it yet. Check again in a minute before retrying."
        : "This transaction failed on-chain. Your money did not move.",
    );
  }
  return {
    hash: sent.hash,
    ledger: done.ledger,
    returnValue: done.returnValue ? scValToNative(done.returnValue) : null,
  };
}

/**
 * Submit one contract call authorised by the passkey wallet.
 *
 * `op` is the unsigned invoke operation (see callOp in lib/soroban.ts).
 * `relayer` is the device key: it pays the fee and signs the envelope, and
 * also signs any auth entry that belongs to itself. It cannot sign for the
 * wallet — that entry only gets the fingerprint assertion.
 */
export async function submitWithPasskey(input: {
  relayer: Keypair;
  walletAddress: string; // C… passkey wallet
  credentialId: string; // base64url, from lib/passkey.ts
  publicKeyHex: string; // 04‖X‖Y, 130 hex chars
  op: xdr.Operation;
}): Promise<PasskeySubmitResult> {
  const { relayer, walletAddress, credentialId, publicKeyHex, op } = input;
  if (typeof window === "undefined" || !("credentials" in navigator)) {
    throw new Error("Fingerprint sign-in is not available in this browser.");
  }
  if (!credentialId || !publicKeyHex) {
    throw new Error("No passkey is saved on this device. Open Settings → Passkeys first.");
  }
  const publicKey = hexToBytes(publicKeyHex);
  if (publicKey.length !== 65 || publicKey[0] !== 0x04) {
    throw new Error("Saved passkey key is damaged. Register the passkey again in Settings → Passkeys.");
  }

  // The wallet tracks a per-passkey nonce; the assertion must carry the
  // current one or __check_auth refuses it (replay protection).
  let nonce: bigint;
  try {
    const raw = await readCall(relayer.publicKey(), walletAddress, "passkey_nonce", [
      xdr.ScVal.scvBytes(publicKey),
    ]);
    nonce = BigInt(String(raw ?? "0"));
  } catch {
    throw new Error(
      "Could not read your passkey wallet on-chain. Check your connection, and that the wallet was deployed in Settings → Passkeys.",
    );
  }

  return submitWithWalletAuth({
    relayer,
    walletAddress,
    op,
    authFailureMessage: "Your fingerprint was not accepted for this action. Nothing was sent.",
    signWalletEntry: async (payload) => {
      let assertion: PublicKeyCredential | null;
      try {
        assertion = (await navigator.credentials.get({
          publicKey: {
            challenge: payload as BufferSource,
            rpId: window.location.hostname,
            userVerification: "required",
            timeout: 60000,
            allowCredentials: [
              { type: "public-key", id: fromB64url(credentialId) as BufferSource },
            ],
          },
        })) as PublicKeyCredential | null;
      } catch (err) {
        const name = (err as { name?: string })?.name;
        if (name === "NotAllowedError") {
          throw new Error("Fingerprint check was cancelled or timed out. Nothing was sent. Try again.");
        }
        throw new Error("Fingerprint check failed on this device. Nothing was sent.");
      }
      if (!assertion) {
        throw new Error("Fingerprint check was cancelled. Nothing was sent.");
      }
      const response = assertion.response as AuthenticatorAssertionResponse;
      return assertionScVal({
        publicKey,
        authData: new Uint8Array(response.authenticatorData),
        clientDataJSON: new Uint8Array(response.clientDataJSON),
        signature: derToRawLowS(new Uint8Array(response.signature)),
        nonce,
      });
    },
  });
}
