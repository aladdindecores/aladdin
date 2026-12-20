import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ShowroomShell } from "./shell";

vi.mock("./showroom-sectioned-sidebar", () => ({ ShowroomSectionedSidebar: () => null }));
vi.mock("./topbar", () => ({ ShowroomTopbar: ({ profileHref }: { profileHref?: string }) => <p data-testid="profile">{profileHref ?? "default"}</p> }));

const show = (accountBase?: string) =>
  render(
    <ShowroomShell theme="light" sidebarMode="expanded" displayName="Nile" location={null} capabilities={[]} workspaceSwitch={null} notifications={null} chat={null} accountBase={accountBase}>
      page
    </ShowroomShell>,
  );

describe("ShowroomShell top bar", () => {
  it.each(["/showroom", "/supplier", "/home"])("opens My profile at the account's own page under %s", (base) => {
    show(base);
    expect(screen.getByTestId("profile").textContent).toBe(`${base}/profile`);
  });
});
