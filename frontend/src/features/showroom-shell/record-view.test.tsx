import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import { renderWithI18n } from "@/test/render";
import { RecordViewMarker } from "./record-view";
import { ShowroomSectionedSidebar } from "./showroom-sectioned-sidebar";

vi.mock("server-only", () => ({}));
const nav = vi.hoisted(() => ({ pathname: "/showroom/orders/abc", search: "" }));
vi.mock("next/navigation", () => ({
  usePathname: () => nav.pathname,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(nav.search),
}));

const currentHrefs = () =>
  screen.getAllByRole("link").filter((a) => a.getAttribute("aria-current") === "page").map((a) => a.getAttribute("href"));

function open(pathname: string, view?: string) {
  nav.pathname = pathname;
  return renderWithI18n(
    <>
      <ShowroomSectionedSidebar initialMode="expanded" capabilities={["org.manage"]} accountBase="/showroom" />
      {view ? <RecordViewMarker view={view} /> : null}
    </>,
    "en",
  );
}

describe("a record page tells the sidebar which side it is on", () => {
  it.each([
    ["/showroom/rfqs/abc", "received", "/showroom/rfqs?view=received"],
    ["/showroom/rfqs/abc", "sent", "/showroom/rfqs"],
    ["/showroom/quotations/abc", "sent", "/showroom/quotations?view=sent"],
    ["/showroom/quotations/abc", "received", "/showroom/quotations"],
    ["/showroom/orders/abc", "received", "/showroom/orders?view=received"],
    ["/showroom/orders/abc", "placed", "/showroom/orders"],
  ])("%s seen as %s highlights %s", (pathname, view, href) => {
    open(pathname, view);
    expect(new Set(currentHrefs())).toEqual(new Set([href]));
  });

  it("forgets the answer when the record page is left", () => {
    open("/showroom/orders/abc", "received").unmount();
    open("/showroom/orders/abc");
    expect(new Set(currentHrefs())).toEqual(new Set(["/showroom/orders"]));
  });
});
