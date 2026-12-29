import { describe, expect, it, vi, beforeEach } from "vitest";
import { byteaHex, sha256Bytes, toBase64Url } from "./contact-email";
import { confirmBusinessEmailLink, peekBusinessEmailLink, sendBusinessEmailLink } from "./business-email";

vi.mock("server-only", () => ({}));

const ORG = "11111111-1111-4111-8111-111111111111";
const raw = new Uint8Array(32).fill(7);
const token = toBase64Url(raw);
const rpc = vi.fn();
const send = vi.fn();
const deps = { service: { rpc } as never, send, randomBytes: () => raw, sha256: sha256Bytes };
const input = { userId: "u1", orgId: ORG, origin: "https://aladdin.test", locale: "ar" as const };

beforeEach(() => {
  vi.clearAllMocks();
  send.mockResolvedValue({ ok: true, transport: "resend" });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("sendBusinessEmailLink", () => {
  it("mails the link to the address the database names, and gives the database only the token's hash", async () => {
    rpc.mockResolvedValue({ data: { status: "sent", email: "sales@noor.example" }, error: null });
    expect(await sendBusinessEmailLink(deps, input)).toEqual({ status: "sent", email: "sales@noor.example" });
    expect(rpc).toHaveBeenCalledWith("organization_email_link_start", { p_user_id: "u1", p_org_id: ORG, p_token_hash: byteaHex(await sha256Bytes(raw)) });
    const mail = send.mock.calls[0]![0];
    expect(mail.to).toBe("sales@noor.example");
    expect(mail.text).toContain(`https://aladdin.test/settings/business-email/confirm?token=${token}`);
    expect(JSON.stringify(rpc.mock.calls)).not.toContain(token);
  });

  it.each(["confirmed", "no_email", "limited"])("mails nothing when the database answers %s", async (status) => {
    rpc.mockResolvedValue({ data: { status }, error: null });
    expect(await sendBusinessEmailLink(deps, input)).toEqual({ status: status === "no_email" ? "unavailable" : status });
    expect(send).not.toHaveBeenCalled();
  });

  it("does not claim a link was sent when it was refused, failed, or has no trusted origin", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "42501" } });
    expect(await sendBusinessEmailLink(deps, input)).toEqual({ status: "forbidden" });
    rpc.mockResolvedValue({ data: { status: "sent", email: "sales@noor.example" }, error: null });
    rpc.mockClear();
    expect(await sendBusinessEmailLink(deps, { ...input, origin: null })).toEqual({ status: "unavailable" });
    expect(await sendBusinessEmailLink(deps, { ...input, orgId: "x" })).toEqual({ status: "unavailable" });
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe("a message that could not be sent", () => {
  it("cancels its link, so the attempt does not count against the limit", async () => {
    rpc.mockResolvedValueOnce({ data: { status: "sent", email: "sales@noor.example" }, error: null }).mockResolvedValueOnce({ data: true, error: null });
    send.mockResolvedValue({ ok: false });
    expect(await sendBusinessEmailLink(deps, input)).toEqual({ status: "unavailable" });
    expect(rpc).toHaveBeenLastCalledWith("organization_email_link_cancel", { p_user_id: "u1", p_token_hash: byteaHex(await sha256Bytes(raw)) });
  });

  it("cancels nothing when the message was sent", async () => {
    rpc.mockResolvedValue({ data: { status: "sent", email: "sales@noor.example" }, error: null });
    await sendBusinessEmailLink(deps, input);
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it("carries the writing direction inside the message, because mail apps drop it from the page", async () => {
    rpc.mockResolvedValue({ data: { status: "sent", email: "sales@noor.example" }, error: null });
    await sendBusinessEmailLink(deps, input);
    expect(send.mock.calls[0]![0].html).toContain('<div dir="rtl" style="text-align:right;');
    await sendBusinessEmailLink(deps, { ...input, locale: "en" });
    expect(send.mock.calls[1]![0].html).toContain('<div dir="ltr" style="text-align:left;');
  });
});

describe("the page behind the link", () => {
  it("only reads when opened", async () => {
    rpc.mockResolvedValue({ data: { state: "valid", email: "sales@noor.example" }, error: null });
    expect(await peekBusinessEmailLink(deps, "u1", token)).toEqual({ state: "valid", email: "sales@noor.example" });
    expect(rpc.mock.calls.map((c) => c[0])).toEqual(["organization_email_link_peek"]);
  });

  it("asks the database nothing about a malformed token", async () => {
    expect(await peekBusinessEmailLink(deps, "u1", "short")).toEqual({ state: "invalid", email: null });
    expect(await confirmBusinessEmailLink(deps, "u1", null)).toBe("invalid");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("confirms on the press, and reports a failure as a failure", async () => {
    rpc.mockResolvedValue({ data: "confirmed", error: null });
    expect(await confirmBusinessEmailLink(deps, "u1", token)).toBe("confirmed");
    rpc.mockResolvedValue({ data: "expired", error: null });
    expect(await confirmBusinessEmailLink(deps, "u1", token)).toBe("expired");
    rpc.mockResolvedValue({ data: null, error: { code: "XX000" } });
    expect(await confirmBusinessEmailLink(deps, "u1", token)).toBe("unavailable");
  });
});
