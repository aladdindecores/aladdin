// @vitest-environment happy-dom
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { edgeFallback } from "@/lib/storage/edge-fallback";
import { EdgeMediaFallback } from "./edge-media-fallback";

const url = (claims: object, path = "/m/product/card") =>
  `https://media.example.test${path}?t=k1.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.mac`;
const CLAIMS = { v: 1, ns: "product", k: "org/1/a.webp", ws: "w-1", exp: 1_000 };
const PROXY = "/api/media/product?key=org%2F1%2Fa.webp&workspace=w-1";

afterEach(cleanup);

describe("edge media fallback", () => {
  it("maps a ticketed URL to the application URL and leaves every other URL alone", () => {
    expect(edgeFallback(url(CLAIMS))).toEqual({ src: PROXY, expiresAt: 1_000_000 });
    expect(edgeFallback(url(CLAIMS, "/m/avatar/card"))).toBeNull();
    expect(edgeFallback("https://media.example.test/c/marketplace/id/card")).toBeNull();
    expect(edgeFallback("/api/media/product?key=a")).toBeNull();
    expect(edgeFallback("https://media.example.test/m/product/card?t=junk.junk.junk")).toBeNull();
  });

  it("retries a failed image once, and only then lets the component see the error", () => {
    const onError = vi.fn();
    // happy-dom reports an unloaded image as already broken; a browser does that only after a real failure.
    vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(false);
    // eslint-disable-next-line @next/next/no-img-element -- the element under test
    const view = render(<><EdgeMediaFallback /><img alt="p" src={url(CLAIMS)} srcSet={`${url(CLAIMS)} 320w`} onError={onError} /></>);
    const image = view.getByAltText("p");
    fireEvent.error(image);
    expect(image.getAttribute("src")).toBe(PROXY);
    expect(image.hasAttribute("srcset")).toBe(false);
    expect(onError).not.toHaveBeenCalled();
    fireEvent.error(image);
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it("points an expired file link at the application URL when it is used", () => {
    const view = render(<><EdgeMediaFallback /><a href={url(CLAIMS)} onClick={(e) => e.preventDefault()}>file</a></>);
    fireEvent.click(view.getByText("file"));
    expect(view.getByText("file").getAttribute("href")).toBe(PROXY);
  });
});
