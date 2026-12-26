import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Facets } from "../live/public-contract";
import { CategoryPage } from "./category-page";
import type { HomeCategory } from "./home-types";

vi.mock("../live/product-card", () => ({ ProductCard: () => null }));

const category = (key: string): HomeCategory => ({ key, label: { ar: key, en: key }, href: `/market/${key}`, image: null });
const facets: Facets = { categories: [], brands: [], price: { min: null, max: null }, filters: [] };

describe("category page", () => {
  it("keeps its banner and tiles when the type has nothing published, without an empty list", () => {
    render(
      <CategoryPage locale="en" category={category("poster")} categories={["poster", "paint"].map(category)} facets={facets} items={[]} others={[]} imageSrc={(id) => id}>
        <p>catalog list</p>
      </CategoryPage>,
    );
    expect(screen.getByRole("heading", { level: 1, name: "poster" })).toBeTruthy();
    expect(screen.getByRole("link", { name: /paint/ }).getAttribute("href")).toBe("/market/paint");
    expect(screen.getByText("No products in this category yet.")).toBeTruthy();
    expect(screen.queryByText("catalog list")).toBeNull();
  });
});
