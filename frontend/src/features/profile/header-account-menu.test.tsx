import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HeaderAccountMenu, shortName } from "./header-account-menu";

vi.mock("@/server/actions/auth", () => ({ signOut: vi.fn() }));

const answer = (body: unknown) => vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => body }));

afterEach(() => vi.unstubAllGlobals());

describe("shortName", () => {
  it("greets by the first name, keeping a compound Arabic first name whole", () => {
    expect(shortName("Ahmed Amin")).toBe("Ahmed");
    expect(shortName("عبد الرحمن علي")).toBe("عبد الرحمن");
    expect(shortName("  ")).toBe("");
  });
});

describe("HeaderAccountMenu", () => {
  it("greets the signed-in person and lists their pages", async () => {
    answer({ name: "Ahmed Amin", avatarUrl: null, addresses: true });
    render(<HeaderAccountMenu locale="en" ordering />);
    expect(await screen.findByText("Hi, Ahmed")).toBeTruthy();
    expect(screen.getByText("Ahmed Amin")).toBeTruthy();
    const hrefs = screen.getAllByRole("link", { hidden: true }).map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual(["/home/profile", "/market/orders", "/market/returns", "/home/addresses", "/home/points", "/market/wishlist", "/auth/support"]);
    expect(screen.getByRole("button", { name: "Sign out", hidden: true })).toBeTruthy();
  });

  it("leaves out orders and returns while ordering is off, and still works without the name", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    render(<HeaderAccountMenu locale="ar" ordering={false} />);
    expect(screen.getByText("حسابي")).toBeTruthy();
    const hrefs = screen.getAllByRole("link", { hidden: true }).map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual(["/home/profile", "/home/points", "/market/wishlist", "/auth/support"]);
  });
});
