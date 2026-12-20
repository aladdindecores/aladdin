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

  it("opens a business account's profile and addresses at its own URL", async () => {
    answer({ name: "Nile", avatarUrl: null, addresses: true, base: "/showroom" });
    render(<HeaderAccountMenu locale="en" ordering />);
    await screen.findByText("Hi, Nile");
    const hrefs = screen.getAllByRole("link", { hidden: true }).map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual(expect.arrayContaining(["/showroom/profile", "/showroom/addresses"]));
    expect(hrefs).not.toContain("/home/profile");
    expect(hrefs).not.toContain("/home/addresses");
    expect(hrefs).not.toContain("/home/points"); // the points page turns a business account away
  });

  it("greets a business by its whole name", async () => {
    answer({ name: "AH Showroom", avatarUrl: null, addresses: true, base: "/showroom", business: true });
    render(<HeaderAccountMenu locale="en" ordering />);
    expect(await screen.findByText("Hi, AH Showroom")).toBeTruthy();
  });

  it("leaves out orders and returns while ordering is off, and still works without the name", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    render(<HeaderAccountMenu locale="ar" ordering={false} />);
    expect(screen.getByText("حسابي")).toBeTruthy();
    await vi.waitFor(() => expect(screen.getAllByRole("link", { hidden: true }).map((a) => a.getAttribute("href"))).toEqual(["/home/profile", "/home/points", "/market/wishlist", "/auth/support"]));
  });

  it("links no account page before it knows which account it is", () => {
    vi.stubGlobal("fetch", vi.fn().mockReturnValue(new Promise(() => {})));
    render(<HeaderAccountMenu locale="en" ordering />);
    const hrefs = screen.getAllByRole("link", { hidden: true }).map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual(["/market/orders", "/market/returns", "/market/wishlist", "/auth/support"]);
  });
});
