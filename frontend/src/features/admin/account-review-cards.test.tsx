import { describe, it, expect, vi, afterEach } from "vitest";
vi.mock("server-only", () => ({}));
import { render, cleanup, screen, fireEvent } from "@testing-library/react";
import { I18nProvider } from "@/lib/i18n/provider";

vi.mock("@/server/actions/admin-account-review", () => ({ setAccountApprovalAction: vi.fn(), revokeVerificationAction: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const { AccountReviewCards } = await import("./account-review-cards");

const show = (state: { approved: boolean; verified: boolean }, subjectType: "user" | "organization" = "user") =>
  render(
    <I18nProvider locale="en" dir="ltr">
      <AccountReviewCards subjectType={subjectType} subjectId="u1" state={state} />
    </I18nProvider>,
  );
afterEach(cleanup);

describe("AccountReviewCards", () => {
  it("offers Approve for an account that is not approved, and no verification action", () => {
    show({ approved: false, verified: false });
    expect(screen.getByText("Not approved")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Approve account" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Revoke verification" })).toBeNull();
  });

  it("an approved but unverified account can have its approval revoked", () => {
    show({ approved: true, verified: false });
    expect(screen.getByText("Approved")).toBeTruthy();
    expect(screen.getByText("Not verified")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Revoke approval" })).toBeTruthy();
  });

  it("approval and verification are separate: a verified account offers both revocations", () => {
    show({ approved: true, verified: true }, "organization");
    expect(screen.getByRole("button", { name: "Revoke approval" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Revoke verification" }));
    const hiddenType = document.querySelector('input[name="subjectType"]') as HTMLInputElement;
    expect(hiddenType.value).toBe("organization");
    expect((document.querySelector('textarea[name="reason"]') as HTMLTextAreaElement).required).toBe(false);
  });
});
