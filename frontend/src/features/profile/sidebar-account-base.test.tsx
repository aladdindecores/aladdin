import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { B2BSectionedSidebar } from "@/components/layout/b2b-sectioned-sidebar";
import { ShowroomSectionedSidebar } from "@/features/showroom-shell/showroom-sectioned-sidebar";

vi.mock("next/navigation", () => ({ usePathname: () => "/home/points" }));
vi.mock("@/lib/i18n/context", () => ({ useI18n: () => ({ locale: "en", t: (k: string) => k }) }));
vi.mock("@/features/showroom-shell/sectioned-sidebar", () => ({
  SectionedSidebar: ({ sections }: { sections: { items: { href: string }[] }[] }) => <p>{sections.flatMap((s) => s.items.map((i) => i.href)).join(" ")}</p>,
}));

// A business account's own pages are its module's even on a /home page, where the address bar says nothing about the type.
describe.each([
  ["B2B sidebar", (base?: string) => <B2BSectionedSidebar initialMode="expanded" allowed={[]} accountBase={base} />],
  ["showroom sidebar", (base?: string) => <ShowroomSectionedSidebar initialMode="expanded" capabilities={[]} accountBase={base} />],
])("%s account links", (_name, sidebar) => {
  it("follow the account base it is given", () => {
    const text = render(sidebar("/supplier")).container.textContent ?? "";
    expect(text).toContain("/supplier/profile");
    expect(text).not.toContain("/home/profile");
  });
  it("default to /home", () => {
    expect(render(sidebar()).container.textContent).toContain("/home/profile");
  });
});
