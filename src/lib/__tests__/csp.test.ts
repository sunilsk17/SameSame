import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CONTENT_SECURITY_POLICY } from "../csp";

const root = join(import.meta.dirname, "..", "..", "..");
const withFrames = `${CONTENT_SECURITY_POLICY}; frame-ancestors 'none'`;

describe("Content-Security-Policy", () => {
  it("only allows connections to the site itself", () => {
    expect(CONTENT_SECURITY_POLICY).toContain("connect-src 'self'");
    expect(CONTENT_SECURITY_POLICY).toContain("form-action 'none'");
    expect(CONTENT_SECURITY_POLICY).not.toMatch(/https?:|\*/);
  });
  it("is the same in the page, in _headers and in vercel.json", () => {
    expect(readFileSync(join(root, "public", "_headers"), "utf8")).toContain(`Content-Security-Policy: ${withFrames}\n`);
    const vercel = JSON.parse(readFileSync(join(root, "vercel.json"), "utf8")) as { headers: { headers: { key: string; value: string }[] }[] };
    const header = vercel.headers.flatMap((h) => h.headers).find((h) => h.key === "Content-Security-Policy");
    expect(header?.value).toBe(withFrames);
  });
});
