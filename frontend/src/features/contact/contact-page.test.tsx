import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ContactPage } from "./contact-page";
import { supportStatus } from "./details";

afterEach(() => vi.unstubAllGlobals());

describe("supportStatus, Cairo time (UTC+2 in winter)", () => {
  it.each([
    ["Saturday 08:00", "2026-12-26T06:00:00Z", "open"],
    ["Saturday 07:59", "2026-12-26T05:59:00Z", "today"],
    ["Saturday 23:00", "2026-12-26T21:00:00Z", "tomorrow"],
    ["Thursday 22:59", "2026-12-24T20:59:00Z", "open"],
    ["Thursday 23:00", "2026-12-24T21:00:00Z", "saturday"],
    ["Friday noon", "2026-12-25T10:00:00Z", "tomorrow"],
  ])("%s", (_, iso, expected) => expect(supportStatus(new Date(iso))).toBe(expected));
});

describe("contact page", () => {
  it("prepares the WhatsApp message for the chosen topic", () => {
    render(<ContactPage locale="en" />);
    const send = () => decodeURIComponent(screen.getByRole("link", { name: "Message us on WhatsApp" }).getAttribute("href")!);
    expect(send()).toBe("https://wa.me/201037113314?text=Hello, I have a problem with an order. Order number: ");
    fireEvent.click(screen.getByRole("radio", { name: "I can't sign in to my account" }));
    expect(send()).toContain("I can't sign in");
    expect(document.querySelector('a[href="/auth/support"]')).toBeInTheDocument();
  });
  it("copies the number, and says so when the browser refuses", async () => {
    const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("denied"));
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    render(<ContactPage locale="ar" />);
    fireEvent.click(screen.getByRole("button", { name: "نسخ رقم الهاتف" }));
    await waitFor(() => expect(screen.getByText("تم النسخ")).toBeInTheDocument());
    expect(writeText).toHaveBeenCalledWith("01037113314");
    fireEvent.click(screen.getByRole("button", { name: "نسخ البريد الإلكتروني" }));
    await waitFor(() => expect(screen.getByText("انسخه يدويًا")).toBeInTheDocument());
  });
});
