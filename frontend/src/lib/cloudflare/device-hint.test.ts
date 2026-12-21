import { describe, expect, it } from "vitest";
import { DEVICE_HEADER, deviceClass, parseDeviceHeader, withDeviceHint } from "./device-hint";

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
const ANDROID_PHONE = "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36";
const ANDROID_TABLET = "Mozilla/5.0 (Linux; Android 13; SM-X700) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36";
const IPAD = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15";
const WINDOWS = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36";

const headers = (init: Record<string, string>) => new Headers(init);

describe("deviceClass", () => {
  it("trusts the client hint when the browser sends it", () => {
    expect(deviceClass(headers({ "sec-ch-ua-mobile": "?1", "user-agent": WINDOWS }))).toBe("mobile");
    expect(deviceClass(headers({ "sec-ch-ua-mobile": "?0", "user-agent": ANDROID_PHONE }))).toBe("desktop");
  });

  it("falls back to the User-Agent: phones are mobile, tablets and computers are desktop", () => {
    expect(deviceClass(headers({ "user-agent": IPHONE }))).toBe("mobile");
    expect(deviceClass(headers({ "user-agent": ANDROID_PHONE }))).toBe("mobile");
    for (const agent of [ANDROID_TABLET, IPAD, WINDOWS]) expect(deviceClass(headers({ "user-agent": agent }))).toBe("desktop");
  });

  it("treats a request with no User-Agent as desktop", () => {
    expect(deviceClass(headers({}))).toBe("desktop");
  });
});

describe("parseDeviceHeader", () => {
  it("accepts only the two known classes", () => {
    expect(parseDeviceHeader("mobile")).toBe("mobile");
    expect(parseDeviceHeader("desktop")).toBe("desktop");
    for (const value of ["", "Mobile", "tablet", "mobile,desktop", null, undefined]) expect(parseDeviceHeader(value)).toBeUndefined();
  });
});

describe("withDeviceHint", () => {
  const at = (path: string, init: Record<string, string> = {}, method = "GET") => new Request(`https://aladdindecore.com${path}`, { method, headers: init });

  it("sets the visitor's class on GET /", () => {
    expect(withDeviceHint(at("/", { "user-agent": IPHONE })).headers.get(DEVICE_HEADER)).toBe("mobile");
    expect(withDeviceHint(at("/", { "user-agent": WINDOWS })).headers.get(DEVICE_HEADER)).toBe("desktop");
  });

  it("replaces a value the visitor sent themselves", () => {
    expect(withDeviceHint(at("/", { "user-agent": WINDOWS, [DEVICE_HEADER]: "mobile" })).headers.get(DEVICE_HEADER)).toBe("desktop");
  });

  it("removes the header from every other request, and leaves a clean one untouched", () => {
    expect(withDeviceHint(at("/market", { [DEVICE_HEADER]: "mobile" })).headers.has(DEVICE_HEADER)).toBe(false);
    expect(withDeviceHint(at("/", { [DEVICE_HEADER]: "mobile" }, "HEAD")).headers.has(DEVICE_HEADER)).toBe(false);
    const clean = at("/market");
    expect(withDeviceHint(clean)).toBe(clean);
  });

  it("keeps the rest of the request", () => {
    const hinted = withDeviceHint(at("/?draft=1", { cookie: "a=b", "user-agent": IPHONE }));
    expect(hinted.url).toBe("https://aladdindecore.com/?draft=1");
    expect(hinted.headers.get("cookie")).toBe("a=b");
  });
});
