import { vi } from "vitest";
vi.mock("server-only", () => ({}));
import { describe, it, expect, afterEach } from "vitest";
import { render, cleanup, screen } from "@testing-library/react";
import { NetworkFilters } from "./network-filters";
import { NETWORK_KINDS, isNetworkKind } from "@/server/queries/directory";
import { NETWORK_TITLES } from "./network-titles";

afterEach(cleanup);

describe("Network pages", () => {
  it("every kind is an organization type with a title in both languages; engineers and contractors are organizations", () => {
    expect(Object.keys(NETWORK_KINDS).sort()).toEqual(Object.keys(NETWORK_TITLES).sort());
    expect(NETWORK_KINDS.engineers).toBe("engineer");
    expect(NETWORK_KINDS.contractors).toBe("contractor");
    for (const t of Object.values(NETWORK_TITLES)) expect(t.ar && t.en).toBeTruthy();
  });

  it("only known kinds are routes (nothing else can be browsed)", () => {
    expect(isNetworkKind("suppliers")).toBe(true);
    expect(isNetworkKind("technicians")).toBe(false);
    expect(isNetworkKind("constructor")).toBe(false);
  });

  it("the filter bar is a GET form with search, region and verified-only", () => {
    render(<NetworkFilters ar={false} defaults={{ q: "nile", verified: true, region: "" }} regions={[["cairo", "Cairo"]]} />);
    const form = screen.getByTestId("network-filters") as HTMLFormElement;
    expect(form.method).toBe("get");
    expect((screen.getByRole("textbox") as HTMLInputElement).value).toBe("nile");
    expect((screen.getByRole("checkbox", { name: "Verified only" }) as HTMLInputElement).checked).toBe(true);
    expect(document.querySelector('[name="region"]')).not.toBeNull();
  });
});

describe("NetworkFilters without regions", () => {
  it("offers no region filter when no organization has a recorded region", () => {
    render(<NetworkFilters ar={false} defaults={{ q: "", verified: false, region: "" }} regions={[]} />);
    expect(document.querySelector('[name="region"]')).toBeNull();
  });
});
