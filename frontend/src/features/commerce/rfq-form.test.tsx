import { expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { renderWithI18n } from "@/test/render";

const create = vi.hoisted(() => vi.fn());
vi.mock("@/server/actions/commerce-forms", () => ({ createRfqAction: create }));

import { RfqForm } from "./rfq-form";

it("shows each error next to its field and keeps what was typed", async () => {
  create.mockResolvedValue({
    ok: false,
    fieldErrors: { quantity: "commerce.validation.quantityPositive", requiredDate: "commerce.validation.requiredDatePast" },
  });
  renderWithI18n(
    <RfqForm requesterOrgId="b" branchId={null} supplier={{ id: "s", name: "S" }} product={{ id: "p", name: "Panel" }} today="2026-12-30" />,
    "en",
  );
  const byId = (id: string) => document.getElementById(id) as HTMLInputElement;
  expect(byId("requiredDate").min).toBe("2026-12-30");
  fireEvent.change(byId("quantity"), { target: { value: "0" } });
  fireEvent.change(byId("requiredDate"), { target: { value: "2026-01-01" } });
  fireEvent.change(byId("note"), { target: { value: "Call first" } });
  fireEvent.click(screen.getByRole("button"));

  expect(await screen.findByText("Enter a quantity greater than zero.")).toBeTruthy();
  expect(screen.getByText("Choose a date that is not in the past.")).toBeTruthy();
  await waitFor(() => expect(screen.getByRole("button")).toHaveProperty("disabled", false));
  expect([byId("quantity").value, byId("requiredDate").value, byId("note").value]).toEqual(["0", "2026-01-01", "Call first"]);
  expect((create.mock.calls[0]?.[1] as FormData).get("productId")).toBe("p");
});
