import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { I18nProvider } from "@/lib/i18n/provider";
import { renderWithI18n } from "@/test/render";

const confirm = vi.fn();
vi.mock("@/server/actions/business-email", () => ({ confirmBusinessEmailAction: (...a: unknown[]) => confirm(...a), sendBusinessEmailLinkAction: vi.fn() }));

import { BusinessEmailConfirm } from "./business-email-confirm";

const draw = (state: "valid" | "expired" | "invalid", email: string | null = "sales@noor.example") =>
  renderWithI18n(<BusinessEmailConfirm token="tok" state={state} email={email} settingsHref="/showroom/settings" />, "ar");

beforeEach(() => vi.clearAllMocks());

describe("BusinessEmailConfirm", () => {
  it("confirms only when the person presses, then says so and leads back to the settings", async () => {
    confirm.mockResolvedValue("confirmed");
    draw("valid");
    expect(screen.getByText("sales@noor.example")).toBeInTheDocument();
    expect(confirm).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "تأكيد" }));
    await waitFor(() => expect(screen.getByText("تم تأكيد بريد نشاطك.")).toBeInTheDocument());
    expect(confirm).toHaveBeenCalledWith("tok");
    expect(screen.getByRole("link", { name: "العودة إلى الإعدادات" })).toHaveAttribute("href", "/showroom/settings");
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("still says it worked when the page behind it is drawn again with the link already used", async () => {
    confirm.mockResolvedValue("confirmed");
    const { rerender } = draw("valid");
    fireEvent.click(screen.getByRole("button", { name: "تأكيد" }));
    await waitFor(() => expect(screen.getByText("تم تأكيد بريد نشاطك.")).toBeInTheDocument());
    rerender(<I18nProvider locale="ar" dir="rtl"><BusinessEmailConfirm token="tok" state="invalid" email={null} settingsHref="/showroom/settings" /></I18nProvider>);
    expect(screen.getByText("تم تأكيد بريد نشاطك.")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("keeps the button after a temporary failure, and drops it when the link has ended", async () => {
    confirm.mockResolvedValueOnce("unavailable").mockResolvedValueOnce("expired");
    draw("valid");
    fireEvent.click(screen.getByRole("button", { name: "تأكيد" }));
    await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "تأكيد" }));
    await waitFor(() => expect(screen.getByText(/انتهت صلاحية هذا الرابط/)).toBeInTheDocument());
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("offers no button for an ended or unknown link", () => {
    draw("expired");
    expect(screen.getByText(/انتهت صلاحية هذا الرابط/)).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });
});
