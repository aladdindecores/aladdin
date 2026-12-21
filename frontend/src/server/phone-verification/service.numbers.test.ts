import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { computeMac, parseKeyring } from "./otp";
import { createPhoneVerificationService, type PhoneVerificationDb } from "./service";
import { createFakeTransport } from "./transport";

const USER = "22222222-2222-4222-8222-222222222222";
const ORG = "33333333-3333-4333-8333-333333333333";
const CH = "11111111-1111-4111-8111-111111111111";
const PHONE = "+201000000009";
const keyring = parseKeyring(JSON.stringify({ current: "k1", keys: { k1: randomBytes(32).toString("base64") } }));

function harness(response: unknown, opts: { enabled?: boolean; failTransport?: boolean } = {}) {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const db: PhoneVerificationDb = {
    async rpc(fn, args) {
      calls.push({ fn, args });
      return { data: typeof response === "function" ? (response as (a: Record<string, unknown>) => unknown)(args) : response, error: null };
    },
  };
  const fake = createFakeTransport(opts.failTransport ? { failWith: new Error("rejected") } : {});
  const service = createPhoneVerificationService({ db, transport: fake.transport, keyring, enabled: opts.enabled ?? true });
  return { service, calls, fake };
}
const created = (args: Record<string, unknown>) => ({
  status: "challenge_created", challenge_id: args.p_challenge_id, expires_at: "2026-12-21T10:05:00Z", resend_available_at: "2026-12-21T10:01:00Z", phone_e164: PHONE,
});

describe("numbers of a business and extra recipient numbers", () => {
  it("disabled: nothing is generated, called or sent", async () => {
    const { service, calls, fake } = harness({}, { enabled: false });
    expect(await service.startBusiness(USER, ORG, PHONE, null)).toEqual({ status: "unavailable" });
    expect(await service.verifyBusiness(USER, ORG, CH, "123456", null)).toEqual({ status: "unavailable" });
    expect(await service.startExtra(USER, PHONE, null)).toEqual({ status: "unavailable" });
    expect(await service.verifyExtra(USER, CH, "123456", null)).toEqual({ status: "unavailable" });
    expect(calls).toHaveLength(0);
    expect(fake.sent).toHaveLength(0);
  });

  it("a business code is sent as primary_proof but MACed as business_proof for the organization's request", async () => {
    const { service, calls, fake } = harness(created);
    const out = await service.startBusiness(USER, ORG, PHONE, "203.0.113.9");
    expect(out.status).toBe("sent");
    expect(calls[0]!.fn).toBe("phone_verification_start_org");
    expect(calls[0]!.args).toMatchObject({ p_user_id: USER, p_org_id: ORG, p_phone: PHONE });
    expect(fake.sent[0]!.purpose).toBe("primary_proof");
    const { code } = fake.sent[0]!;
    const challengeId = String(calls[0]!.args.p_challenge_id);
    expect(calls[0]!.args.p_code_mac).toBe(computeMac(keyring.keys.get("k1")!, { challengeId, purpose: "business_proof", userId: USER }, code));
    expect(calls[0]!.args.p_code_mac).not.toBe(computeMac(keyring.keys.get("k1")!, { challengeId, purpose: "primary_proof", userId: USER }, code));
    expect(JSON.stringify(out)).not.toContain(code);
  });

  it("verify offers the business_proof MAC and the organization", async () => {
    const { service, calls } = harness({ status: "verified" });
    expect(await service.verifyBusiness(USER, ORG, CH, "123456", null)).toEqual({ status: "verified" });
    expect(calls[0]!.fn).toBe("phone_verification_verify_org");
    expect(calls[0]!.args.p_org_id).toBe(ORG);
    expect(calls[0]!.args.p_candidates).toEqual({ k1: computeMac(keyring.keys.get("k1")!, { challengeId: CH, purpose: "business_proof", userId: USER }, "123456") });
  });

  it("a delivery failure closes the challenge and answers unavailable", async () => {
    const { service, calls } = harness(created, { failTransport: true });
    expect(await service.startBusiness(USER, ORG, PHONE, null)).toEqual({ status: "unavailable" });
    expect(calls.map((c) => c.fn)).toEqual(["phone_verification_start_org", "phone_verification_invalidate"]);
  });

  it("an extra number uses its own function and MAC purpose", async () => {
    const { service, calls, fake } = harness(created);
    expect((await service.startExtra(USER, PHONE, null)).status).toBe("sent");
    expect(calls[0]!.fn).toBe("phone_verification_start_extra");
    const challengeId = String(calls[0]!.args.p_challenge_id);
    expect(calls[0]!.args.p_code_mac).toBe(computeMac(keyring.keys.get("k1")!, { challengeId, purpose: "extra_proof", userId: USER }, fake.sent[0]!.code));
    const verify = harness({ status: "invalid" });
    expect(await verify.service.verifyExtra(USER, CH, "123456", null)).toEqual({ status: "invalid" });
    expect(verify.calls[0]!.fn).toBe("phone_verification_verify_extra");
  });

  it("a malformed code is invalid without a database call", async () => {
    const { service, calls } = harness({});
    expect(await service.verifyBusiness(USER, ORG, CH, "12", null)).toEqual({ status: "invalid" });
    expect(await service.verifyExtra(USER, "nope", "123456", null)).toEqual({ status: "invalid" });
    expect(calls).toHaveLength(0);
  });
});
