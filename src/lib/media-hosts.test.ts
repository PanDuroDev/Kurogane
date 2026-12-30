import { describe, expect, it } from "vitest";
import { isAllowedMediaHost, MEDIA_HOST_ALLOWLIST } from "./media-hosts";

describe("media host allowlist", () => {
  it("allows each configured provider host and its subdomains", () => {
    for (const host of MEDIA_HOST_ALLOWLIST) {
      expect(isAllowedMediaHost(host)).toBe(true);
      expect(isAllowedMediaHost(`cdn.${host}`)).toBe(true);
    }
    expect(isAllowedMediaHost("vid3rb.com")).toBe(true);
  });

  it("rejects lookalike and unlisted hosts", () => {
    expect(isAllowedMediaHost("vid3rb.com.evil.example")).toBe(false);
    expect(isAllowedMediaHost("evilvid3rb.com")).toBe(false);
    // CNo's hosts went with it.
    expect(isAllowedMediaHost("cno.to")).toBe(false);
    expect(isAllowedMediaHost("v.lumenbox.top")).toBe(false);
  });
});
