import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { rememberCartLimit, useLiveCart } from "./live-cart-store";

describe("the cart never holds more than the showroom can supply", () => {
  beforeEach(() => window.localStorage.clear());

  it("stops + at the available count and reports it", () => {
    const { result } = renderHook(() => useLiveCart());
    act(() => { result.current.add("panel", "SKU-1", 38); });
    act(() => rememberCartLimit("panel", "SKU-1", 40));
    expect(result.current.limitOf("panel", "SKU-1")).toBe(40);
    for (let i = 0; i < 5; i++) act(() => { result.current.add("panel", "SKU-1"); });
    expect(result.current.lines.find((l) => l.sku === "SKU-1")?.qty).toBe(40);
  });

  it("trims a line that is already above the available count (the 41 of 40 case)", () => {
    const { result } = renderHook(() => useLiveCart());
    act(() => { result.current.add("panel", "SKU-2", 41); });
    act(() => rememberCartLimit("panel", "SKU-2", 40));
    expect(result.current.lines.find((l) => l.sku === "SKU-2")?.qty).toBe(40);
    act(() => result.current.setQty("panel", "SKU-2", 99));
    expect(result.current.lines.find((l) => l.sku === "SKU-2")?.qty).toBe(40);
  });
});
