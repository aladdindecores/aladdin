import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import { renderWithI18n } from "@/test/render";

const path = { current: "/home/profile" };
vi.mock("next/navigation", () => ({ usePathname: () => path.current }));
vi.mock("@/server/actions/auth", () => ({ signOut: async () => {} }));

import { AccountMenu } from "./account-menu";

const menu = () => renderWithI18n(<AccountMenu displayName="Hamed Mohamed" email="h@example.test" avatarUrl={null} percent={80} />, "en");

describe("AccountMenu (Noon order, only pages that exist)", () => {
  it("lists the pages in Noon's order and shows the full e-mail", () => {
    path.current = "/home/profile";
    menu();
    const links = Array.from(screen.getByTestId("account-menu").querySelectorAll("a")).map((a) => a.getAttribute("href"));
    expect(links).toEqual(["/market/orders", "/market/returns", "/home/points", "/market/wishlist", "/home/profile", "/home/addresses", "/home/settings/password"]);
    expect(screen.getByText("h@example.test")).toBeTruthy();
    expect(screen.getByTestId("account-menu-signout")).toBeTruthy();
  });

  it("marks the item the URL is at", () => {
    path.current = "/home/addresses";
    menu();
    expect(screen.getByTestId("account-menu-addresses").getAttribute("aria-current")).toBe("page");
    expect(screen.getByTestId("account-menu-profile").getAttribute("aria-current")).toBeNull();
  });
});
