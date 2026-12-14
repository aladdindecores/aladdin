import { fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithI18n } from "@/test/render";
import { ProductLinkField } from "./product-link-field";

describe("product link field", () => {
  it("shows the full link ending with the code and copies it", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    renderWithI18n(<ProductLinkField code="AL-7K3Q9" />, "en");
    const field = screen.getByLabelText("Product link") as HTMLAnchorElement;
    const url = `${window.location.origin}/market/AL-7K3Q9/p`;
    await waitFor(() => expect(field.getAttribute("href")).toBe(url));
    expect(field.getAttribute("target")).toBe("_blank");
    fireEvent.click(screen.getByRole("button", { name: "Copy link" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(url));
    expect(await screen.findByRole("button", { name: "Link copied" })).toBeInTheDocument();
  });
});
