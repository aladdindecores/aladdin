import { existsSync, readdirSync } from "node:fs";
import { orgTypeOfModule } from "@/lib/workspace/showroom-routes";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import { renderWithI18n } from "@/test/render";
import { CompleteProfileCard, ITEM_HREF, itemHref } from "./complete-profile-card";
vi.mock("server-only", () => ({}));
import { PROFILE_COMPLETION_ITEMS } from "@/server/queries/profile-identity";

describe("CompleteProfileCard", () => {
  it("shows the authoritative percentage and one link per missing item", () => {
    renderWithI18n(
      <CompleteProfileCard moduleRoot="/supplier" completion={{ percent: 40, missing: ["avatar", "phone", "display_name"] }} />,
      "en",
    );
    expect(screen.getByText("Complete your profile")).toBeTruthy();
    expect(screen.getByTestId("complete-profile-percent").textContent).toBe("40% complete");
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("40");
    expect(screen.getByRole("link", { name: "Add a profile photo" }).getAttribute("href")).toBe("/home/profile#identity");
    expect(screen.getByRole("link", { name: "Add your phone number" }).getAttribute("href")).toBe("/home/profile#phone");
    expect(screen.getByRole("link", { name: "Confirm your display name" })).toBeTruthy();
  });

  it("links the organization_links item to the showroom settings", () => {
    renderWithI18n(<CompleteProfileCard moduleRoot="/supplier" completion={{ percent: 80, missing: ["organization_links"] }} />, "en");
    const a = screen.getByRole("link", { name: "Add a link to your showroom's social media or website" });
    expect(a.getAttribute("href")).toBe("/supplier/settings");
  });

  it("tells a tradesperson the profile is what makes showrooms find them", () => {
    renderWithI18n(<CompleteProfileCard moduleRoot="/home" aboutVisibility completion={{ percent: 40, missing: ["bio"] }} />, "ar");
    expect(screen.getByText("أكمل ملفك الشخصي لزيادة ظهورك للمعارض.")).toBeTruthy();
  });

  it("disappears entirely at 100%", () => {
    const { container } = renderWithI18n(<CompleteProfileCard moduleRoot="/supplier" completion={{ percent: 100, missing: [] }} />, "en");
    expect(container.textContent).toBe("");
  });

  it("collapses the checklist but stays visible while incomplete", () => {
    renderWithI18n(<CompleteProfileCard moduleRoot="/supplier" completion={{ percent: 20, missing: ["avatar"] }} />, "en");
    fireEvent.click(screen.getByRole("button", { name: "Collapse" }));
    expect(screen.queryByTestId("complete-profile-missing")).toBeNull();
    expect(screen.getByTestId("complete-profile-card")).toBeTruthy();
  });

  it("renders in Arabic as أكمل حسابك with no key leak", () => {
    const { container } = renderWithI18n(
      <CompleteProfileCard moduleRoot="/supplier" completion={{ percent: 60, missing: ["organization_activities"] }} />,
      "ar",
    );
    expect(screen.getByText("أكمل حسابك")).toBeTruthy();
    expect(container.textContent).not.toMatch(/completeProfile\./);
  });

  it("links every identity item to /home/profile", () => {
    // A business-intent account with zero organizations has neither /home nor
    // /b2b settings — these must never point there.
    for (const item of ["avatar", "phone", "display_name"] as const) {
      expect(ITEM_HREF[item].startsWith("/home/profile")).toBe(true);
    }
  });

  it("points every checklist item at a route that actually exists", () => {
    const appDir = path.resolve(__dirname, "../../app");
    // A route group such as `(workspace)` or `/home`'s `(account)` adds no URL segment, so a URL can sit under any chain of groups.
    const groupsIn = (dir: string) => (existsSync(dir) ? readdirSync(dir, { withFileTypes: true }) : []).filter((e) => e.isDirectory() && /^\(.+\)$/.test(e.name)).map((e) => path.join(dir, e.name));
    const resolves = (dir: string, segments: string[]): boolean => {
      if (segments.length === 0) return existsSync(path.join(dir, "page.tsx"));
      const [head, ...rest] = segments;
      // A business module address (/supplier/...) is served by the shared `[module]` folder.
      const shared = orgTypeOfModule(head!) && resolves(path.join(dir, "[module]"), rest);
      return shared || resolves(path.join(dir, head!), rest) || groupsIn(dir).some((group) => resolves(group, segments));
    };
    for (const item of PROFILE_COMPLETION_ITEMS) {
      const route = (itemHref(item, "/supplier").split("#")[0] ?? "");
      expect(resolves(appDir, route.split("/").filter(Boolean)), `${item} -> ${route}`).toBe(true);
    }
  });
});
