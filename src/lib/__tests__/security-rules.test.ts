import { describe, expect, it } from "vitest";
import { assertCancellationAllowed, assertEligibleRequest, csvCell, ownsConnectAccount, isPrivateHookKey } from "../security-rules";
import { calcFee, TIME_BLOCK_FEE } from "../fees";
describe("security boundaries", () => {
  it("never lets another user bypass cancellation with force", () => expect(() => assertCancellationAllowed("customer", "worker", false, true)).toThrow());
  it("allows owner cancellation but reserves force for admins", () => {
    expect(() => assertCancellationAllowed("customer", "customer", false, false)).not.toThrow();
    expect(() => assertCancellationAllowed("customer", "customer", false, true)).toThrow();
    expect(() => assertCancellationAllowed("customer", "admin", true, true)).not.toThrow();
  });
  it("rejects someone else's payout account", () => {
    expect(ownsConnectAccount("acct_owner", "acct_other")).toBe(false);
    expect(ownsConnectAccount(null, "acct_other")).toBe(false);
    expect(ownsConnectAccount("acct_owner", "acct_owner")).toBe(true);
  });
  it("allows applications only to another customer's open request", () => {
    expect(() => assertEligibleRequest("completed", "customer", "worker")).toThrow();
    expect(() => assertEligibleRequest("open", "worker", "worker")).toThrow();
    expect(() => assertEligibleRequest("open", "customer", "worker")).not.toThrow();
  });
  it("rejects public and missing keys for private hooks", () => {
    expect(isPrivateHookKey("public-key", "private-key")).toBe(false);
    expect(isPrivateHookKey(null, undefined)).toBe(false);
    expect(isPrivateHookKey("private-key", "private-key")).toBe(true);
  });
  it("neutralizes spreadsheet formulas including leading whitespace", () => {
    expect(csvCell("=1+1")).toBe('"\'=1+1"');
    expect(csvCell("  @SUM(1)")).toBe('"\'  @SUM(1)"');
    expect(csvCell('a"b')).toBe('"a""b"');
  });
  it("keeps extensions at 100 yen per ten minutes", () => expect(TIME_BLOCK_FEE).toBe(100));
  it("keeps a thirty minute request at 700 yen and payout 560", () => {
    expect(calcFee({ waitMinutes: 30, isPeak: false }).total).toBe(700);
    expect(calcFee({ waitMinutes: 30, isPeak: false }).workerPayout).toBe(560);
  });
});