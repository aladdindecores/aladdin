import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderWithI18n } from "@/test/render";
import { LegalDocumentView } from "./legal-document";
import { PRIVACY_CONTACT_EMAIL, legalDocument } from "./content";

describe("published legal documents", () => {
  it.each(["en", "ar"] as const)("renders the full %s Privacy Policy with the contact email and a link to deletion", (locale) => {
    const doc = legalDocument("privacy", locale);
    renderWithI18n(<LegalDocumentView documentKey="privacy" />, locale);
    expect(screen.getByRole("heading", { level: 1, name: doc.title })).toBeInTheDocument();
    for (const section of doc.sections) expect(screen.getByRole("heading", { level: 2, name: section.heading })).toBeInTheDocument();
    expect(screen.getAllByText(new RegExp(PRIVACY_CONTACT_EMAIL)).length).toBeGreaterThan(0);
    expect(document.querySelector('a[href="/legal/data-deletion"]')).toBeInTheDocument();
    expect(screen.queryByText(/placeholder|مؤقت/)).not.toBeInTheDocument();
  });

  it.each(["en", "ar"] as const)("renders the %s Data Deletion Instructions with numbered steps and a link back to privacy", (locale) => {
    const doc = legalDocument("dataDeletion", locale);
    renderWithI18n(<LegalDocumentView documentKey="dataDeletion" />, locale);
    expect(screen.getByRole("heading", { level: 1, name: doc.title })).toBeInTheDocument();
    expect(document.querySelectorAll("section ol li").length).toBeGreaterThan(0);
    expect(screen.getAllByText(new RegExp(PRIVACY_CONTACT_EMAIL)).length).toBeGreaterThan(0);
    expect(document.querySelector('a[href="/legal/privacy"]')).toBeInTheDocument();
  });

  it.each(["en", "ar"] as const)("renders the full %s Terms of Service with the contact email and a link to privacy", (locale) => {
    const doc = legalDocument("terms", locale);
    renderWithI18n(<LegalDocumentView documentKey="terms" />, locale);
    expect(screen.getByRole("heading", { level: 1, name: doc.title })).toBeInTheDocument();
    for (const section of doc.sections) expect(screen.getByRole("heading", { level: 2, name: section.heading })).toBeInTheDocument();
    expect(screen.getAllByText(new RegExp(PRIVACY_CONTACT_EMAIL)).length).toBeGreaterThan(0);
    expect(document.querySelector('time[datetime="2026-11-10"]')).toBeInTheDocument();
    expect(document.querySelector('a[href="/legal/privacy"]')).toBeInTheDocument();
  });

  it.each(["en", "ar"] as const)("the %s Privacy Policy discloses Google Analytics and no longer denies analytics cookies", (locale) => {
    const text = JSON.stringify(legalDocument("privacy", locale));
    expect(text).toContain("Google Analytics");
    expect(text).toContain(locale === "en" ? "only if you accept" : "بعد موافقتك فقط");
    expect(text).not.toContain("third-party analytics cookies");
    expect(text).not.toContain("كوكيز تحليلات من جهات أخرى");
  });

  it.each(["en", "ar"] as const)("renders the %s Refund Policy: tables, stages, and phone and email links", (locale) => {
    const doc = legalDocument("refund", locale);
    renderWithI18n(<LegalDocumentView documentKey="refund" />, locale);
    for (const section of doc.sections) expect(screen.getByRole("heading", { level: 2, name: section.heading })).toBeInTheDocument();
    expect(screen.getAllByRole("table")).toHaveLength(2);
    expect(document.querySelector('a[href="mailto:info@aladdindecore.com"]')).toBeInTheDocument();
    expect(document.querySelector('section a[href="tel:+201037113314"]')).toBeInTheDocument();
    expect(document.body.textContent).not.toContain("**");
  });

  it("says the same thing in both languages: same sections and same blocks", () => {
    const shape = (locale: "en" | "ar") => legalDocument("refund", locale).sections.map((s) => [s.id, s.blocks.map((b) => [b.kind, "items" in b ? b.items.length : 1])]);
    expect(shape("en")).toEqual(shape("ar"));
  });

  it("indexes every section, without its number, and marks where the reader is", () => {
    const doc = legalDocument("refund", "en");
    renderWithI18n(<LegalDocumentView documentKey="refund" />, "en");
    const links = within(screen.getByRole("navigation", { name: doc.contentsLabel })).getAllByRole("link");
    expect(links.map((a) => a.getAttribute("href"))).toEqual(doc.sections.map((s) => `#${s.id}`));
    expect(links[0]).toHaveTextContent(/^Aladdin's role$/);
    expect(links.filter((a) => a.hasAttribute("aria-current"))).toHaveLength(1);
  });

  it("answers from the tape as the day moves", () => {
    renderWithI18n(<LegalDocumentView documentKey="refund" />, "en");
    const slider = screen.getByRole("slider", { name: "When did your order arrive?" });
    expect(screen.getByText("Open, 9 days left")).toBeInTheDocument();
    fireEvent.change(slider, { target: { value: "30" } });
    expect(slider).toHaveAttribute("aria-valuetext", "Delivered 30 days ago");
    expect(screen.getByText("Open, today is the last day")).toBeInTheDocument();
    expect(screen.getAllByText("Ended")).toHaveLength(2);
  });

  it("uses the monitored info inbox", () => {
    expect(PRIVACY_CONTACT_EMAIL).toBe("info@aladdindecore.com");
  });
});
