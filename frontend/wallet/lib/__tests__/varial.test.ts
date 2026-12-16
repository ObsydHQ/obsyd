import { describe, expect, it } from "vitest";
import {
  assessSupporterBalances,
  connectVarial,
  isTestnetPassphrase,
  plainVarialError,
  type VarialApi,
} from "../varial";

const TESTNET = "Test SDF Network ; September 2015";
const PUBLIC = "Public Global Stellar Network ; September 2015";
const ADDR = "GDUFXTO63LVTM2T2ZXUZKQVTWQU5A7GMDTZACAAY6B625YPFHSQSK3YL";

const mockApi = (over: Partial<VarialApi> = {}): VarialApi => ({
  isConnected: async () => ({ isConnected: true }),
  requestAccess: async () => ({ address: ADDR }),
  getNetwork: async () => ({ network: "TESTNET", networkPassphrase: TESTNET }),
  signTransaction: async () => ({ signedTxXdr: "AAAA", signerAddress: ADDR }),
  ...over,
});

describe("varial connect", () => {
  it("connects on testnet and returns the address", async () => {
    await expect(connectVarial(mockApi())).resolves.toEqual({
      address: ADDR,
      network: "TESTNET",
    });
  });

  it("explains when the extension is missing, with fallback", async () => {
    const api = mockApi({ isConnected: async () => ({ isConnected: false }) });
    await expect(connectVarial(api)).rejects.toThrow(/not found.*free test wallet/s);
  });

  it("warns clearly on mainnet instead of signing", async () => {
    const api = mockApi({
      getNetwork: async () => ({ network: "PUBLIC", networkPassphrase: PUBLIC }),
    });
    await expect(connectVarial(api)).rejects.toThrow(/switch network to Testnet/);
  });

  it("turns a rejected access request into plain English", async () => {
    const api = mockApi({
      requestAccess: async () => ({
        address: "",
        error: { message: "User rejected access" },
      }),
    });
    await expect(connectVarial(api)).rejects.toThrow(/nothing was sent/);
  });
});

describe("varial helpers", () => {
  it("recognises only the testnet passphrase", () => {
    expect(isTestnetPassphrase(TESTNET)).toBe(true);
    expect(isTestnetPassphrase(PUBLIC)).toBe(false);
  });

  it("plain errors for reject / locked / missing", () => {
    expect(plainVarialError({ message: "denied by user" })).toMatch(/nothing was sent/);
    expect(plainVarialError(new Error("wallet is locked"))).toMatch(/locked/);
    expect(plainVarialError({ message: "extension not found" })).toMatch(/varialwallet\.com/);
  });

  it("balance checks: XLM fee headroom, USDC trustline, USDC amount", () => {
    const native = (balance: string) => [{ asset_type: "native", balance }];
    expect(assessSupporterBalances(native("20"), "XLM", 5_0000000n).ok).toBe(true);
    expect(assessSupporterBalances(native("5.5"), "XLM", 5_0000000n).ok).toBe(false);

    const noTrust = assessSupporterBalances(native("20"), "USDC", 5_0000000n, "GISSUER");
    expect(noTrust.ok).toBe(false);
    if (!noTrust.ok) expect(noTrust.needsTrustline).toBe(true);

    const withUsdc = [
      { asset_type: "native", balance: "20" },
      { asset_type: "credit_alphanum4", asset_code: "USDC", asset_issuer: "GISSUER", balance: "3" },
    ];
    expect(assessSupporterBalances(withUsdc, "USDC", 5_0000000n, "GISSUER").ok).toBe(false);
    expect(assessSupporterBalances(withUsdc, "USDC", 2_0000000n, "GISSUER").ok).toBe(true);
  });
});
