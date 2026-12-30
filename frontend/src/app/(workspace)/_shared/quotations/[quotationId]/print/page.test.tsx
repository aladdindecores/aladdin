import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getPageContext: vi.fn(), getQuotation: vi.fn(), getQuotationDisplay: vi.fn(), listQuotationItems: vi.fn() }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NOT_FOUND"); } }));
vi.mock("@/server/queries/page-context", () => ({ getPageContext: mocks.getPageContext }));
vi.mock("@/server/queries/commerce", () => ({
  getQuotation: mocks.getQuotation,
  getQuotationDisplay: mocks.getQuotationDisplay,
  listQuotationItems: mocks.listQuotationItems,
}));
vi.mock("@/features/commerce/quotation-print", () => ({ QuotationPrint: () => null }));

import Page, { generateMetadata } from "./page";

const props = { params: Promise.resolve({ quotationId: "7c2bace4-3797-4921-82ee-6763e15404e3" }) };

beforeEach(() => {
  mocks.getPageContext.mockResolvedValue({ supabase: {}, locale: "ar" });
  mocks.getQuotation.mockResolvedValue({ status: "submitted" });
  mocks.getQuotationDisplay.mockResolvedValue({ supplier_name: "Nile" });
  mocks.listQuotationItems.mockResolvedValue([]);
});

it("names the PDF file after the offer and the supplier", async () => {
  expect(await generateMetadata(props)).toEqual({ title: { absolute: "عرض سعر Q-7C2BACE4 - Nile" } });
});

it("says nothing about a quotation the reader cannot see", async () => {
  mocks.getQuotationDisplay.mockResolvedValue(null);
  mocks.getQuotation.mockResolvedValue(null);
  expect(await generateMetadata(props)).toEqual({});
  await expect(Page(props)).rejects.toThrow("NOT_FOUND");
});

it("has a sheet for a sent quotation, not for a draft", async () => {
  await expect(Page(props)).resolves.toBeTruthy();
  mocks.getQuotation.mockResolvedValue({ status: "draft" });
  await expect(Page(props)).rejects.toThrow("NOT_FOUND");
});
