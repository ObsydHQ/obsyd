// Obsyd — passkey identity layer (client-only, original).
// Registers a real WebAuthn credential, extracts its P-256 public key, and derives
// a deterministic wallet identity from that key. The credential this produces is
// exactly what contracts/obsyd_account verifies on-chain (secp256r1 over the host
// auth payload). Note: AuthenticatorAttestationResponse.getPublicKey() returns
// SubjectPublicKeyInfo (SPKI) DER — NOT a COSE key. The COSE form only lives
// inside the attestation object's authData, which we parse as a fallback.

const ID_KEY = "obsyd.identity";
const CRED_KEY = "obsyd.passkey.id";
const PUB_KEY = "obsyd.passkey.pub"; // hex 0x04||X||Y

export type RegisteredPasskey = {
  credentialId: string; // base64url of rawId
  publicKeyHex: string; // 0x04 || X || Y  (130 hex chars)
  identity: string; // deterministic obsyd_… identifier
  x: string;
  y: string;
};

const isBrowser = () => typeof window !== "undefined" && "crypto" in window;

// ── base64url ─────────────────────────────────────────────────────────────
export function toB64url(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
export function fromB64url(str: string): Uint8Array {
  const pad = str.length % 4 ? "=".repeat(4 - (str.length % 4)) : "";
  const s = atob(str.replace(/-/g, "+").replace(/_/g, "/") + pad);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

const toHex = (b: Uint8Array) => Array.from(b).map((x) => x.toString(16).padStart(2, "0")).join("");
const sha256 = async (data: Uint8Array) =>
  new Uint8Array(await crypto.subtle.digest("SHA-256", data as unknown as ArrayBuffer));

// ── minimal CBOR reader (enough to parse a COSE EC2 public key map) ────────
function cborDecode(buf: Uint8Array): any {
  return cborDecodeWithLength(buf).value;
}

function cborDecodeWithLength(buf: Uint8Array): { value: any; length: number } {
  let pos = 0;
  const read = (n: number) => {
    const v = buf.slice(pos, pos + n);
    pos += n;
    return v;
  };
  const readHeader = (): { major: number; arg: number } => {
    const first = buf[pos++];
    const major = first >> 5;
    let ai = first & 0x1f;
    let arg: number;
    if (ai < 24) arg = ai;
    else if (ai === 24) arg = buf[pos++];
    else if (ai === 25) { arg = (buf[pos] << 8) | buf[pos + 1]; pos += 2; }
    else if (ai === 26) { arg = ((buf[pos] << 24) | (buf[pos + 1] << 16) | (buf[pos + 2] << 8) | buf[pos + 3]) >>> 0; pos += 4; }
    else throw new Error("cbor: unsupported header size " + ai);
    return { major, arg };
  };
  const decode = (): any => {
    const { major, arg } = readHeader();
    switch (major) {
      case 0: return arg; // unsigned int
      case 1: return -1 - arg; // negative int
      case 2: return read(arg); // byte string
      case 3: { const b = read(arg); return new TextDecoder().decode(b); } // text
      case 4: { const arr: any[] = []; for (let i = 0; i < arg; i++) arr.push(decode()); return arr; }
      case 5: { const map = new Map<any, any>(); for (let i = 0; i < arg; i++) { const k = decode(); const v = decode(); map.set(k, v); } return map; }
      case 6: return decode(); // tag: unwrap
      default: throw new Error("cbor: bad major " + major);
    }
  };
  const value = decode();
  return { value, length: pos };
}

export type P256Key = { x: Uint8Array; y: Uint8Array; raw: Uint8Array };

function p256FromPoint(raw: Uint8Array): P256Key {
  if (raw.length !== 65 || raw[0] !== 0x04) throw new Error("not an uncompressed P-256 point");
  return { x: raw.slice(1, 33), y: raw.slice(33, 65), raw: raw.slice() };
}

/** Parse COSE EC2 (P-256) public key → { x, y, raw65 }. */
export function coseToP256(cose: Uint8Array): P256Key {
  const map = cborDecode(cose);
  if (!(map instanceof Map)) throw new Error("not a COSE key map");
  const kty = map.get(1);
  const crv = map.get(-1);
  const x = map.get(-2) as Uint8Array;
  const y = map.get(-3) as Uint8Array;
  if (kty !== 2 || crv !== 1) throw new Error("not a P-256 EC2 key");
  if (!(x instanceof Uint8Array) || !(y instanceof Uint8Array) || x.length !== 32 || y.length !== 32) {
    throw new Error("P-256 key has bad coordinates");
  }
  const raw = new Uint8Array(65);
  raw[0] = 0x04;
  raw.set(x, 1);
  raw.set(y, 33);
  return { x, y, raw };
}

// ── minimal ASN.1 DER reader (enough for SPKI) ─────────────────────────────
type DerNode = { tag: number; content: Uint8Array; children?: DerNode[] };

function derRead(buf: Uint8Array, offset: number): { node: DerNode; next: number } {
  if (offset + 2 > buf.length) throw new Error("truncated DER");
  const tag = buf[offset];
  let pos = offset + 1;
  let len = buf[pos++];
  if (len & 0x80) {
    const n = len & 0x7f;
    if (n === 0 || n > 2 || pos + n > buf.length) throw new Error("bad DER length");
    len = 0;
    for (let i = 0; i < n; i++) len = (len << 8) | buf[pos++];
  }
  if (pos + len > buf.length) throw new Error("truncated DER");
  const content = buf.slice(pos, pos + len);
  const node: DerNode = { tag, content };
  if (tag === 0x30) {
    // SEQUENCE: parse children
    node.children = [];
    let p = 0;
    while (p < content.length) {
      const r = derRead(content, p);
      node.children.push(r.node);
      p = r.next;
    }
  }
  return { node, next: pos + len };
}

function oidToString(content: Uint8Array): string {
  if (!content.length) throw new Error("empty OID");
  const parts = [Math.floor(content[0] / 40), content[0] % 40];
  let acc = 0;
  for (let i = 1; i < content.length; i++) {
    acc = (acc << 7) | (content[i] & 0x7f);
    if (!(content[i] & 0x80)) {
      parts.push(acc);
      acc = 0;
    }
  }
  return parts.join(".");
}

const OID_EC_PUBLIC_KEY = "1.2.840.10045.2.1";
const OID_PRIME256V1 = "1.2.840.10045.3.1.7";

/**
 * Parse SubjectPublicKeyInfo DER — the format
 * AuthenticatorAttestationResponse.getPublicKey() actually returns —
 * and extract the P-256 point. Rejects RSA / other curves with a clear error.
 */
export function spkiToP256(der: Uint8Array): P256Key {
  const { node, next } = derRead(der, 0);
  if (next !== der.length || node.tag !== 0x30 || !node.children || node.children.length !== 2) {
    throw new Error("not a SubjectPublicKeyInfo key");
  }
  const [alg, bits] = node.children;
  if (alg.tag !== 0x30 || !alg.children || alg.children.length < 1 || alg.children[0].tag !== 0x06) {
    throw new Error("not a SubjectPublicKeyInfo key");
  }
  const algOid = oidToString(alg.children[0].content);
  if (algOid !== OID_EC_PUBLIC_KEY) {
    throw new Error("passkey is not an EC P-256 key (algorithm " + algOid + ")");
  }
  const curveOid =
    alg.children.length > 1 && alg.children[1].tag === 0x06 ? oidToString(alg.children[1].content) : "";
  if (curveOid !== OID_PRIME256V1) {
    throw new Error("passkey is not on the P-256 curve" + (curveOid ? " (" + curveOid + ")" : ""));
  }
  if (bits.tag !== 0x03 || bits.content.length !== 66 || bits.content[0] !== 0) {
    throw new Error("P-256 public key has an unexpected form");
  }
  return p256FromPoint(bits.content.slice(1));
}

/**
 * Fallback: extract the COSE public key from an attestation object
 * (authData = rpIdHash ‖ flags ‖ signCount ‖ aaguid ‖ credIdLen ‖ credId ‖ COSE key).
 */
export function attestationToP256(attestationObject: Uint8Array): P256Key {
  const att = cborDecode(attestationObject);
  if (!(att instanceof Map)) throw new Error("bad attestation object");
  const authData = att.get("authData") as Uint8Array;
  if (!(authData instanceof Uint8Array) || authData.length < 37) throw new Error("bad attestation authData");
  const flags = authData[32];
  if (!(flags & 0x40)) throw new Error("attestation has no credential public key");
  if (authData.length < 37 + 16 + 2) throw new Error("bad attestation authData");
  const credIdLen = (authData[53] << 8) | authData[54];
  const coseStart = 55 + credIdLen;
  if (coseStart >= authData.length) throw new Error("bad attestation authData");
  return coseToP256(authData.slice(coseStart));
}

/** Deterministic identity from a passkey public key. */
export async function deriveIdentity(publicKeyRaw: Uint8Array): Promise<string> {
  const h = await sha256(publicKeyRaw);
  return "obsyd_" + toHex(h.slice(0, 20));
}

// ── WebAuthn register (genuine credential in the browser authenticator) ────
/** Plain-English message for a passkey failure. Never blames HTTPS for a parse bug. */
export function passkeyErrorMessage(e: unknown): string {
  const err = e as { name?: string; message?: string } | null;
  const name = err?.name || "";
  const message = err?.message || String(e ?? "");
  if (name === "NotAllowedError") {
    return "Passkey prompt was closed or timed out. Tap Create a wallet and confirm with your fingerprint.";
  }
  if (name === "NotSupportedError" || /not supported|no available authenticator/i.test(message)) {
    return "This device or browser does not support passkeys. Try Chrome or Edge on a device with fingerprint, face, or PIN unlock.";
  }
  if (name === "SecurityError" || /secure context|insecure|relying party/i.test(message)) {
    return "Passkeys need a secure page. Open the site over HTTPS (or localhost) in your browser, not inside another app.";
  }
  if (name === "InvalidStateError") {
    return "A passkey for this wallet already exists on this device. Try Restore, or open your dashboard.";
  }
  return "Wallet creation failed: " + message;
}

export async function registerPasskey(rpId?: string, displayName = "Obsyd user"): Promise<RegisteredPasskey> {
  if (!isBrowser() || !window.isSecureContext || !("credentials" in navigator) || typeof PublicKeyCredential === "undefined") {
    throw new Error("Passkeys need a secure page. Open the site over HTTPS (or localhost) in a browser that supports passkeys.");
  }
  const id = rpId || location.hostname;
  const challenge = crypto.getRandomValues(new Uint8Array(32));
  const userId = crypto.getRandomValues(new Uint8Array(16));
  let cred: PublicKeyCredential | null;
  try {
    cred = (await navigator.credentials.create({
      publicKey: {
        challenge,
        rp: { name: "Obsyd", id },
        user: { id: userId, name: displayName, displayName },
        // ES256 / P-256 only: the contract verifies secp256r1, so never let
        // the authenticator pick RSA (RS256), which we cannot use.
        pubKeyCredParams: [{ type: "public-key", alg: -7 }],
        authenticatorSelection: { userVerification: "required", residentKey: "required" },
        timeout: 60000,
        attestation: "none",
      },
    })) as PublicKeyCredential | null;
  } catch (e) {
    throw new Error(passkeyErrorMessage(e));
  }
  if (!cred) throw new Error("Passkey prompt was closed. Tap Create a wallet and confirm with your fingerprint.");

  const response = cred.response as AuthenticatorAttestationResponse;
  let key: P256Key;
  const spki = response.getPublicKey?.();
  if (spki) {
    // getPublicKey() returns SPKI DER, not COSE.
    key = spkiToP256(new Uint8Array(spki));
  } else if (response.attestationObject) {
    key = attestationToP256(new Uint8Array(response.attestationObject));
  } else {
    throw new Error("Your device did not share the passkey public key. Try again in Chrome or Edge.");
  }
  const { x, y, raw } = key;
  const credentialId = toB64url(cred.rawId);
  const identity = await deriveIdentity(raw);
  const rec: RegisteredPasskey = {
    credentialId,
    publicKeyHex: toHex(raw),
    identity,
    x: toHex(x),
    y: toHex(y),
  };
  if (isBrowser()) {
    localStorage.setItem(CRED_KEY, credentialId);
    localStorage.setItem(PUB_KEY, rec.publicKeyHex);
    localStorage.setItem(ID_KEY, identity);
  }
  return rec;
}

export function loadIdentity(): { identity: string; publicKeyHex?: string; credentialId?: string } | null {
  if (!isBrowser()) return null;
  const identity = localStorage.getItem(ID_KEY);
  if (!identity) return null;
  return { identity, publicKeyHex: localStorage.getItem(PUB_KEY) || undefined, credentialId: localStorage.getItem(CRED_KEY) || undefined };
}

export function clearIdentity() {
  if (!isBrowser()) return;
  [ID_KEY, CRED_KEY, PUB_KEY].forEach((k) => localStorage.removeItem(k));
}
