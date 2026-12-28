import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { renderWithI18n } from "@/test/render";
import { en } from "@/lib/i18n/messages/en";

const saveLegalName = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock("@/server/actions/organization-profile", () => ({
  saveLegalNameAction: (...args: unknown[]) => saveLegalName(...args),
  setBranchLocationAction: vi.fn(),
}));
vi.mock("@/server/actions/contacts", () => ({ saveOrganizationContactAction: vi.fn(async () => ({ ok: true })) }));
const startBusiness = vi.fn();
const sendLink = vi.fn();
vi.mock("@/server/actions/business-email", () => ({ sendBusinessEmailLinkAction: (...a: unknown[]) => sendLink(...a), confirmBusinessEmailAction: vi.fn() }));
vi.mock("@/server/actions/phone-verification", () => ({
  startPrimaryPhoneVerification: vi.fn(), verifyPrimaryPhone: vi.fn(), startExtraPhoneVerification: vi.fn(), verifyExtraPhone: vi.fn(),
  startBusinessPhoneVerification: (...a: unknown[]) => startBusiness(...a), verifyBusinessPhone: vi.fn(),
}));

import { OrganizationLegalNameField } from "./organization-legal-name-field";
import { OrganizationContactCard } from "./organization-contact-card";

const L = en.showroomSettings.legalName;
const C = en.showroomSettings.contact;

beforeEach(() => vi.clearAllMocks());

describe("OrganizationLegalNameField", () => {
  it("lets a manager of an unverified business correct the name and saves the trimmed value", async () => {
    saveLegalName.mockResolvedValue({ ok: true, value: "Alpha Trading Co." });
    renderWithI18n(<OrganizationLegalNameField orgId="o1" legalName="Alpha Trading" canManage locked={false} />, "en");
    const input = screen.getByLabelText(L.label) as HTMLInputElement;
    expect(input.value).toBe("Alpha Trading");
    const save = screen.getByTestId("organization-legal-name-save") as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(input, { target: { value: "  Alpha Trading Co.  " } });
    expect(save.disabled).toBe(false);
    await act(async () => { fireEvent.click(save); });
    expect(saveLegalName).toHaveBeenCalledWith("o1", "  Alpha Trading Co.  ");
    expect(screen.getByText(L.saved)).toBeTruthy();
  });

  it("refuses a one-character name in the form and shows the database's refusal", async () => {
    saveLegalName.mockResolvedValue({ ok: false, code: "forbidden" });
    renderWithI18n(<OrganizationLegalNameField orgId="o1" legalName="Alpha Trading" canManage locked={false} />, "en");
    const input = screen.getByLabelText(L.label);
    fireEvent.change(input, { target: { value: "x" } });
    expect((screen.getByTestId("organization-legal-name-save") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(input, { target: { value: "Alpha Co." } });
    await act(async () => { fireEvent.click(screen.getByTestId("organization-legal-name-save")); });
    expect(screen.getByText(L.error.forbidden)).toBeTruthy();
  });

  it("is read-only once the identity is verified, and says why", () => {
    renderWithI18n(<OrganizationLegalNameField orgId="o1" legalName="Alpha Trading" canManage locked />, "en");
    expect(screen.queryByTestId("organization-legal-name-save")).toBeNull();
    expect(screen.getByTestId("organization-legal-name-readonly").textContent).toBe("Alpha Trading");
    expect(screen.getByText(L.lockedNote)).toBeTruthy();
  });

  it("is read-only for a member without org.manage", () => {
    renderWithI18n(<OrganizationLegalNameField orgId="o1" legalName={null} canManage={false} locked={false} />, "en");
    expect(screen.queryByTestId("organization-legal-name-save")).toBeNull();
    expect(screen.getByTestId("organization-legal-name-readonly").textContent).toBe("—");
  });
});

describe("OrganizationContactCard", () => {
  const contact = { phone: "+201012345678", whatsapp: null, email: "owner@shop.example", showPhone: false, showWhatsapp: false, showEmail: false };

  it("shows the phone and e-mail as the profile's, and gives them back unchanged when a manager saves", () => {
    renderWithI18n(<OrganizationContactCard orgId="o1" contact={contact} canManage phoneRequired profileHref="/showroom/profile" />, "en");
    const form = screen.getByTestId("organization-contact-form");
    // One field, one editor: the number and e-mail are edited on the profile page only.
    expect(form.querySelector("#contact-phone, #contact-email")).toBeNull();
    for (const [name, value] of [["phone", "+201012345678"], ["email", "owner@shop.example"]]) {
      const input = form.querySelector(`input[name="${name}"]`) as HTMLInputElement;
      expect([input.type, input.value]).toEqual(["hidden", value]);
    }
    expect(screen.getByRole("link", { name: "Edit on your profile" })).toHaveAttribute("href", "/showroom/profile");
    expect((screen.getByTestId("organization-contact-save") as HTMLButtonElement).disabled).toBe(false);
  });

  it("keeps every visibility box off until the owner turns it on", () => {
    renderWithI18n(<OrganizationContactCard orgId="o1" contact={contact} canManage phoneRequired profileHref="/showroom/profile" />, "en");
    expect((screen.getByLabelText(C.showPhone) as HTMLInputElement).checked).toBe(false);
    expect((screen.getByLabelText(C.showEmail) as HTMLInputElement).checked).toBe(false);
  });

  it("says the WhatsApp number is optional and that the business number is used when it is left empty", () => {
    renderWithI18n(<OrganizationContactCard orgId="o1" contact={contact} canManage phoneRequired profileHref="/showroom/profile" />, "en");
    expect(screen.getByText("Leave empty to use the business number.")).toBeInTheDocument();
    expect(screen.queryByTestId("phone-verify-panel")).toBeNull();
  });

  it("asks to confirm a different WhatsApp number that is not confirmed yet", async () => {
    startBusiness.mockResolvedValue({ status: "unavailable" });
    renderWithI18n(<OrganizationContactCard orgId="o1" contact={{ ...contact, whatsapp: "+201099999999", whatsappConfirmed: false }} canManage phoneRequired profileHref="/showroom/profile" />, "en");
    expect(screen.getByText("Not confirmed")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Send me a code" }));
    await waitFor(() => expect(startBusiness).toHaveBeenCalledWith("o1", "+201099999999"));
  });

  it("shows a confirmed WhatsApp number without asking again", () => {
    renderWithI18n(<OrganizationContactCard orgId="o1" contact={{ ...contact, whatsapp: "+201099999999", whatsappConfirmed: true }} canManage phoneRequired profileHref="/showroom/profile" />, "en");
    expect(screen.getByText("Confirmed")).toBeInTheDocument();
    expect(screen.queryByTestId("phone-verify-panel")).toBeNull();
  });

  it("sends a confirmation link to the business e-mail, and says where it went", async () => {
    sendLink.mockResolvedValueOnce({ status: "limited" }).mockResolvedValueOnce({ status: "sent", email: "owner@shop.example" });
    renderWithI18n(<OrganizationContactCard orgId="o1" contact={{ ...contact, emailConfirmed: false }} canManage phoneRequired profileHref="/showroom/profile" />, "en");
    expect(screen.getByText("Not confirmed")).toBeInTheDocument();
    const button = screen.getByRole("button", { name: "Confirm email" });
    expect(button).toHaveAttribute("type", "button"); // it never saves the form around it
    fireEvent.click(button);
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("wait"));
    fireEvent.click(button);
    await waitFor(() => expect(screen.getByRole("status").textContent).toContain("owner@shop.example"));
    expect(sendLink).toHaveBeenCalledWith("o1");
  });

  it("shows a confirmed e-mail without a button, and says nothing when there is no e-mail", () => {
    const { unmount } = renderWithI18n(<OrganizationContactCard orgId="o1" contact={{ ...contact, emailConfirmed: true }} canManage phoneRequired profileHref="/showroom/profile" />, "en");
    expect(screen.getByText("Confirmed")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Confirm email" })).toBeNull();
    unmount();
    renderWithI18n(<OrganizationContactCard orgId="o1" contact={{ ...contact, email: null, emailConfirmed: false }} canManage phoneRequired profileHref="/showroom/profile" />, "en");
    expect(screen.queryByText("Not confirmed")).toBeNull();
  });

  it("is a read-only summary for a member without org.manage", () => {
    renderWithI18n(<OrganizationContactCard orgId="o1" contact={contact} canManage={false} phoneRequired profileHref="/showroom/profile" />, "en");
    expect(screen.queryByTestId("organization-contact-form")).toBeNull();
    expect(screen.getByTestId("organization-contact-readonly").textContent).toContain("+201012345678");
    expect(screen.getByTestId("organization-contact-readonly").textContent).toContain("owner@shop.example");
  });
});
