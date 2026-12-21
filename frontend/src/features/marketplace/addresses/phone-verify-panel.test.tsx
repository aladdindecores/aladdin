import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen } from "@testing-library/react";
import { renderWithI18n } from "@/test/render";

const actions = vi.hoisted(() => ({
  start: vi.fn(async (..._a: unknown[]) => ({ status: "sent", challengeId: "ch-1", expiresAt: "", resendAvailableAt: "" }) as unknown),
  verify: vi.fn(async (..._a: unknown[]) => ({ status: "verified" }) as unknown),
  startBusiness: vi.fn(async (..._a: unknown[]) => ({ status: "sent", challengeId: "ch-2", expiresAt: "", resendAvailableAt: "" }) as unknown),
  verifyBusiness: vi.fn(async (..._a: unknown[]) => ({ status: "verified" }) as unknown),
  startExtra: vi.fn(async (..._a: unknown[]) => ({ status: "sent", challengeId: "ch-3", expiresAt: "", resendAvailableAt: "" }) as unknown),
  verifyExtra: vi.fn(async (..._a: unknown[]) => ({ status: "verified" }) as unknown),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/server/actions/phone-verification", () => ({
  startPrimaryPhoneVerification: () => actions.start(),
  verifyPrimaryPhone: (...a: unknown[]) => actions.verify(...a),
  startBusinessPhoneVerification: (...a: unknown[]) => actions.startBusiness(...a),
  verifyBusinessPhone: (...a: unknown[]) => actions.verifyBusiness(...a),
  startExtraPhoneVerification: (...a: unknown[]) => actions.startExtra(...a),
  verifyExtraPhone: (...a: unknown[]) => actions.verifyExtra(...a),
}));

import { PhoneVerifyPanel } from "./phone-verify-panel";

beforeEach(() => vi.clearAllMocks());

async function sendAndEnter(code = "123456") {
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: /send/i })); });
  const hidden = document.querySelector('input[name="code"]') as HTMLInputElement;
  fireEvent.change(hidden, { target: { value: code } });
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: /^verify$/i })); });
}

describe("PhoneVerifyPanel", () => {
  it("is never a form, so it can sit inside another form without a native submit", async () => {
    const { container } = renderWithI18n(<form action="/x"><PhoneVerifyPanel business={{ orgId: "org-1", e164: "+201012345678" }} /></form>, "en");
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: /send/i })); });
    expect(container.querySelectorAll("form")).toHaveLength(1);
    const hidden = document.querySelector('input[name="code"]') as HTMLInputElement;
    fireEvent.change(hidden, { target: { value: "654321" } });
    await act(async () => { fireEvent.keyDown(hidden, { key: "Enter" }); });
    expect(actions.verifyBusiness).toHaveBeenCalledWith("org-1", "ch-2", "654321");
  });

  it("proves the sign-in number by default", async () => {
    renderWithI18n(<PhoneVerifyPanel />, "en");
    await sendAndEnter();
    expect(actions.start).toHaveBeenCalled();
    expect(actions.verify).toHaveBeenCalledWith("ch-1", "123456");
    expect(actions.startBusiness).not.toHaveBeenCalled();
  });

  it("proves a business number for its organization", async () => {
    renderWithI18n(<PhoneVerifyPanel business={{ orgId: "org-1", e164: "+201012345678" }} />, "en");
    await sendAndEnter();
    expect(actions.startBusiness).toHaveBeenCalledWith("org-1", "+201012345678");
    expect(actions.verifyBusiness).toHaveBeenCalledWith("org-1", "ch-2", "123456");
    expect(actions.start).not.toHaveBeenCalled();
  });

  it("proves another recipient number of a person", async () => {
    renderWithI18n(<PhoneVerifyPanel extra={{ e164: "+201099999999" }} />, "en");
    await sendAndEnter();
    expect(actions.startExtra).toHaveBeenCalledWith("+201099999999");
    expect(actions.verifyExtra).toHaveBeenCalledWith("ch-3", "123456");
  });

  it("says plainly when sending is unavailable and confirms nothing", async () => {
    actions.startBusiness.mockResolvedValueOnce({ status: "unavailable" });
    const onVerified = vi.fn();
    renderWithI18n(<PhoneVerifyPanel business={{ orgId: "org-1", e164: "+201012345678" }} onVerified={onVerified} />, "en");
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: /send/i })); });
    expect(screen.getByText(/not available right now/i)).toBeInTheDocument();
    expect(onVerified).not.toHaveBeenCalled();
    expect(document.querySelector('input[name="code"]')).toBeNull();
  });
});
