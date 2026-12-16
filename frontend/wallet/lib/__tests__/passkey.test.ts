import { describe, expect, it } from "vitest";
import { coseToP256, deriveIdentity, fromB64url, toB64url } from "../passkey";

/**
 * A COSE EC2 (P-256) public key map, by hand:
 *   a5 { 1:2, 3:-7, -1:1, -2:bytes(x), -3:bytes(y) }
 * which is the form inside an attestation object's authData. Note that
 * `getPublicKey()` returns SPKI DER instead — see the SPKI tests below.
 */
function encodeCose(x: Uint8Array, y: Uint8Array, kty = 2, crv = 1): Uint8Array {
  const head = Uint8Array.from([
    0xa5,
    0x01,
    kty,
    0x03,
    0x36, // -7 (ES256)
    0x20, // -1
    crv,
    0x21, // -2
    0x58,
    0x20,
  ]);
  const mid = Uint8Array.from([0x22 /* -3 */, 0x58, 0x20]);
  const out = new Uint8Array(head.length + x.length + mid.length + y.length);
  let p = 0;
  out.set(head, p);
  p += head.length;
  out.set(x, p);
  p += x.length;
  out.set(mid, p);
  p += mid.length;
  out.set(y, p);
  return out;
}

const X = Uint8Array.from(Array.from({ length: 32 }, (_, i) => i + 1));
const Y = Uint8Array.from(Array.from({ length: 32 }, (_, i) => 200 - i));

describe("COSE → SEC1 public key", () => {
  it("expands an EC2 key to the 0x04 || X || Y form the contract stores", () => {
    const { x, y, raw } = coseToP256(encodeCose(X, Y));
    expect(x).toEqual(X);
    expect(y).toEqual(Y);
    expect(raw).toHaveLength(65);
    expect(raw[0]).toBe(0x04);
    expect(raw.slice(1, 33)).toEqual(X);
    expect(raw.slice(33, 65)).toEqual(Y);
  });

  it("refuses a key that is not P-256 EC2", () => {
    expect(() => coseToP256(encodeCose(X, Y, 1))).toThrow(/P-256/); // kty: OKP
    expect(() => coseToP256(encodeCose(X, Y, 2, 2))).toThrow(/P-256/); // crv: P-384
  });

  it("refuses truncated garbage", () => {
    expect(() => coseToP256(Uint8Array.from([0xa5, 0x01]))).toThrow();
  });
});

describe("base64url", () => {
  it("has no padding and is URL-safe, like a WebAuthn challenge", () => {
    const s = toB64url(new Uint8Array(32)); // 32 zero bytes
    expect(s).toHaveLength(43);
    expect(s).not.toMatch(/[+/=]/);
    expect(fromB64url(s)).toEqual(new Uint8Array(32));
  });

  it("round-trips arbitrary bytes", () => {
    const bytes = Uint8Array.from(Array.from({ length: 90 }, (_, i) => (i * 7) % 256));
    expect(fromB64url(toB64url(bytes))).toEqual(bytes);
  });

  it("decodes the base64url a browser put in clientDataJSON", () => {
    const text = "obsyd.app";
    const b64 = btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    expect(new TextDecoder().decode(fromB64url(b64))).toBe(text);
  });
});

describe("derived identity", () => {
  it("is deterministic for one credential", async () => {
    const { raw } = coseToP256(encodeCose(X, Y));
    expect(await deriveIdentity(raw)).toBe(await deriveIdentity(raw));
  });

  it("is a 20-byte hex digest and changes with the key", async () => {
    const a = await deriveIdentity(coseToP256(encodeCose(X, Y)).raw);
    const b = await deriveIdentity(coseToP256(encodeCose(X, Uint8Array.from(Y).map((v) => v ^ 0x01))).raw);
    expect(a).toMatch(/^obsyd_[0-9a-f]{40}$/);
    expect(b).toMatch(/^obsyd_[0-9a-f]{40}$/);
    expect(a).not.toBe(b);
  });
});

import { attestationToP256, passkeyErrorMessage, spkiToP256 } from "../passkey";

const fromHex = (h: string) => Uint8Array.from(h.match(/../g)!.map((b) => parseInt(b, 16)));

// Real P-256 SubjectPublicKeyInfo DER (generated with Node crypto), which is
// what AuthenticatorAttestationResponse.getPublicKey() returns in browsers.
const SPKI_HEX =
  "3059301306072a8648ce3d020106082a8648ce3d03010703420004" +
  "fa818d129699bf48b778d55821095e153c841effd822eb8af7494bc6ec7b5f7c" +
  "eb5736aff689b59289d2c89178553e1eac9833bf06700e509639a441c5c8a6d0";
const SPKI_X = "fa818d129699bf48b778d55821095e153c841effd822eb8af7494bc6ec7b5f7c";
const SPKI_Y = "eb5736aff689b59289d2c89178553e1eac9833bf06700e509639a441c5c8a6d0";
const toHexT = (b: Uint8Array) => Array.from(b).map((v) => v.toString(16).padStart(2, "0")).join("");

describe("SPKI DER → P-256 (getPublicKey format)", () => {
  it("extracts x/y/raw from a real P-256 SPKI key", () => {
    const { x, y, raw } = spkiToP256(fromHex(SPKI_HEX));
    expect(toHexT(x)).toBe(SPKI_X);
    expect(toHexT(y)).toBe(SPKI_Y);
    expect(raw).toHaveLength(65);
    expect(raw[0]).toBe(0x04);
    expect(toHexT(raw.slice(1))).toBe(SPKI_X + SPKI_Y);
  });

  it("rejects an RSA SPKI key with a clear error", () => {
    // SEQUENCE { SEQUENCE { OID rsaEncryption, NULL }, BIT STRING 0x00 0x01 }
    const rsa = fromHex("3017300d06092a864886f70d01010105000306000201010100");
    expect(() => spkiToP256(rsa)).toThrow(/not an EC P-256/);
  });

  it("rejects garbage and truncated keys", () => {
    expect(() => spkiToP256(Uint8Array.from([0x30, 0x03, 0x02, 0x01, 0x05]))).toThrow();
    expect(() => spkiToP256(fromHex(SPKI_HEX).slice(0, 40))).toThrow();
    expect(() => spkiToP256(new Uint8Array(0))).toThrow();
  });

  it("does not accept a COSE key as SPKI (the original bug)", () => {
    expect(() => spkiToP256(encodeCose(X, Y))).toThrow();
  });
});

describe("attestation object fallback", () => {
  it("extracts the COSE key from authData", () => {
    const cose = encodeCose(X, Y);
    const credId = Uint8Array.from([9, 8, 7, 6]);
    const authData = new Uint8Array(55 + credId.length + cose.length);
    authData[32] = 0x45; // UP | UV | AT
    authData[53] = 0;
    authData[54] = credId.length;
    authData.set(credId, 55);
    authData.set(cose, 55 + credId.length);
    // CBOR map { "authData": bytes } — a1 68 "authData" 58 <len> <bytes>
    const head = Uint8Array.from([0xa1, 0x68, ...new TextEncoder().encode("authData"), 0x58, authData.length]);
    const att = new Uint8Array(head.length + authData.length);
    att.set(head, 0);
    att.set(authData, head.length);
    const { x, y, raw } = attestationToP256(att);
    expect(x).toEqual(X);
    expect(y).toEqual(Y);
    expect(raw[0]).toBe(0x04);
  });
});

describe("passkey error messages", () => {
  it("explains a dismissed prompt in plain English", () => {
    const e = Object.assign(new Error("The operation either timed out or was not allowed"), {
      name: "NotAllowedError",
    });
    expect(passkeyErrorMessage(e)).toMatch(/closed or timed out/);
  });

  it("does not blame HTTPS for an unexpected parse error", () => {
    expect(passkeyErrorMessage(new Error("t.get is not a function"))).not.toMatch(/HTTPS/);
  });
});
