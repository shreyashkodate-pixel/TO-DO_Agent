import { describe, expect, it } from "vitest";
import {
  buildClearSessionCookieHeader,
  buildSessionCookieHeader,
  generateSessionToken,
  hashPassword,
  hashSessionToken,
  readCookieFromHeader,
  verifyPassword,
} from "@/infrastructure/auth-crypto";

describe("auth-crypto", () => {
  it("hashes and verifies passwords using salted scrypt", () => {
    const hashA = hashPassword("CorrectHorseBatteryStaple!");
    const hashB = hashPassword("CorrectHorseBatteryStaple!");

    expect(hashA).not.toBe(hashB);
    expect(hashA.startsWith("scrypt:")).toBe(true);
    expect(verifyPassword("CorrectHorseBatteryStaple!", hashA)).toBe(true);
    expect(verifyPassword("WrongPassword", hashA)).toBe(false);
    expect(verifyPassword("CorrectHorseBatteryStaple!", "invalid-hash")).toBe(false);
  });

  it("generates opaque tokens and deterministic SHA-256 hashes", () => {
    const t1 = generateSessionToken();
    const t2 = generateSessionToken();

    expect(t1).not.toBe(t2);
    expect(t1.length).toBeGreaterThanOrEqual(40);
    expect(hashSessionToken(t1)).toHaveLength(64);
    expect(hashSessionToken(t1)).toBe(hashSessionToken(t1));
    expect(hashSessionToken(t1)).not.toBe(hashSessionToken(t2));
  });

  it("parses and formats HTTP-only session cookies", () => {
    const setCookie = buildSessionCookieHeader({
      cookieName: "karya_session",
      token: "abc+def/123=",
      maxAgeSeconds: 3600,
      secure: true,
    });
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("SameSite=Lax");
    expect(setCookie).toContain("Secure");
    expect(setCookie).toContain("Max-Age=3600");

    const cookiePair = setCookie.split(";")[0]!;
    expect(readCookieFromHeader(`other=1; ${cookiePair}; third=2`, "karya_session")).toBe(
      "abc+def/123=",
    );
    expect(readCookieFromHeader("other=1", "karya_session")).toBeUndefined();
    expect(readCookieFromHeader(undefined, "karya_session")).toBeUndefined();

    const cleared = buildClearSessionCookieHeader({
      cookieName: "karya_session",
      secure: true,
    });
    expect(cleared).toContain("karya_session=");
    expect(cleared).toContain("Max-Age=0");
    expect(cleared).toContain("Secure");
  });
});
